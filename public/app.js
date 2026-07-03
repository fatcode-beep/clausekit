// public/app.js — ClauseKit frontend (production: real USDT/TRC20 checkout)
(function () {
  const $ = (s) => document.querySelector(s);
  const empty = $('#empty'), loading = $('#loading'), result = $('#result');
  const tabsEl = $('#tabs'), docView = $('#doc-view'), upsell = $('#upsell'), hostedLine = $('#hosted-line');

  let docs = {}, order = [], active = null, pro = false, lastEmail = '', lastData = null;
  let PRICE_LABEL = '15 USDT';

  /* ---------- config (dynamic price + live flag) ---------- */
  function loadConfig() {
    fetch('/api/config').then(r => r.json()).then(c => {
      if (c.ok) {
        PRICE_LABEL = c.price_label;
        document.querySelectorAll('[data-price]').forEach(el => el.textContent = c.price_label);
        const note = $('#cta-sub');
        if (note) note.textContent = `One-time payment · lifetime access · no subscription`;
      }
    }).catch(() => {});
  }

  /* ---------- generation (server-side) ---------- */
  function doGenerate(data) {
    lastData = data;
    loading.hidden = false; result.hidden = true; empty.hidden = true;
    fetch('/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({}, data, { email: lastEmail, pro })),
    })
      .then((r) => r.json())
      .then((json) => {
        docs = json.documents; order = json.available;
        $('#embed-code').textContent = json.widget.embed;
        if (json.widget.hostedPage) { hostedLine.dataset.url = json.widget.hostedPage; if (pro) showHosted(json.widget.hostedPage); else hostedLine.hidden = true; }
        setTabs(); renderActive();
        loading.hidden = true; result.hidden = false;
        if (!pro) showCta();      // surface the upgrade CTA once docs are ready
      })
      .catch((err) => {
        loading.hidden = true; empty.hidden = false;
        empty.textContent = 'Something went wrong: ' + err.message;
      });
  }

  $('#gen-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData($('#gen-form')).entries());
    lastEmail = data.email || ''; pro = isPro();
    doGenerate(data);
  });

  function setTabs() {
    tabsEl.innerHTML = '';
    order.forEach((id, i) => {
      const b = document.createElement('button');
      b.textContent = { privacy: 'Privacy', terms: 'Terms', cookies: 'Cookies', refund: 'Refund' }[id] || id;
      b.className = i === 0 ? 'active' : '';
      b.onclick = () => renderActive(id);
      tabsEl.appendChild(b);
    });
  }
  function renderActive(id) {
    active = id || order[0];
    [...tabsEl.children].forEach((b, i) => b.classList.toggle('active', order[i] === active));
    docView.innerHTML = docs[active] || '';
  }

  /* ---------- pro state ---------- */
  function isPro() { try { return localStorage.getItem('ck_pro') === '1'; } catch (e) { return pro; } }
  function applyPro() {
    pro = true;
    try { localStorage.setItem('ck_pro', '1'); localStorage.setItem('ck_email', lastEmail || ''); } catch (e) {}
    document.querySelectorAll('.locked').forEach((b) => (b.disabled = false));
    if (upsell) upsell.hidden = true;
    hideCta();
    $('#unlock-banner').hidden = false;
    if (lastData) doGenerate(lastData);
  }
  function showHosted(url) { hostedLine.hidden = false; hostedLine.innerHTML = '🌐 Hosted page: <a href="' + url + '" target="_blank">' + url + '</a>'; }

  /* ---------- copy / download ---------- */
  async function copy(text, btn, label) {
    try { await navigator.clipboard.writeText(text); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (_) {} document.body.removeChild(ta); }
    btn.textContent = '✓ Copied'; setTimeout(() => (btn.textContent = label), 1500);
  }
  $('#copy-btn').onclick = () => copy(docs[active] || '', $('#copy-btn'), '📋 Copy HTML');
  $('#copy-embed').onclick = () => copy($('#embed-code').textContent, $('#copy-embed'), 'Copy snippet');
  $('#copy-wallet').onclick = () => copy($('#pay-wallet').textContent, $('#copy-wallet'), '📋 Copied!');
  function download(name, content, type) {
    const b = new Blob([content], { type }); const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name; a.click(); URL.revokeObjectURL(a.href);
  }
  function wrapHtml(body) {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Legal</title><style>body{font:16px/1.7 system-ui,Arial,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#1f2937}.legal-doc h1{font-size:28px}.legal-doc h2{font-size:20px;margin-top:28px}.disclaimer{color:#92400e;background:#fffbeb;border:1px solid #fde68a;padding:12px;border-radius:8px}</style></head><body>' + body + '</body></html>';
  }
  function htmlToMd(html) {
    return html.replace(/<h1>([\s\S]*?)<\/h1>/g, '# $1\n').replace(/<h2>([\s\S]*?)<\/h2>/g, '\n## $1\n')
      .replace(/<h3>([\s\S]*?)<\/h3>/g, '\n### $1\n').replace(/<li>([\s\S]*?)<\/li>/g, '- $1\n')
      .replace(/<\/?ul>/g, '').replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g, '[$2]($1)')
      .replace(/<strong>([\s\S]*?)<\/strong>/g, '**$1**').replace(/<p class="disclaimer">([\s\S]*?)<\/p>/g, '\n> ⚠️ $1\n')
      .replace(/<p class="effective">([\s\S]*?)<\/p>/g, '_$1_\n').replace(/<p>([\s\S]*?)<\/p>/g, '$1\n\n')
      .replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim();
  }
  $('#download-html').onclick = () => download('legal-' + active + '.html', wrapHtml(docs[active] || ''), 'text/html');
  $('#download-md').onclick = () => download('legal-' + active + '.md', htmlToMd(docs[active] || ''), 'text/markdown');

  /* ---------- crypto checkout (USDT / TRC20) — REAL payments only ---------- */
  let curOrder = null, pollTimer = null;
  const fmtAmt = (a) => Number(a).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');

  function showCta() { const c = $('#pro-cta'); if (c) c.style.display = 'flex'; }
  function hideCta() { const c = $('#pro-cta'); if (c) c.style.display = 'none'; }

  function openPay() {
    if (!lastEmail) { alert('Enter your email in the form first so we can save your Pro access.'); $('#gen-form [name=email]').focus(); return; }
    $('#pay-back').style.display = 'grid';
    setStatus('Creating invoice…', '');
    fetch('/api/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: lastEmail }),
    })
      .then((r) => r.json())
      .then((inv) => {
        if (!inv.ok) { setStatus(inv.error || 'Checkout failed.', 'expired'); return; }
        curOrder = inv;
        $('#pay-amount').textContent = fmtAmt(inv.amount) + ' ' + inv.currency;
        $('#pay-wallet').textContent = inv.wallet;
        $('#pay-network').textContent = inv.network;
        $('#pay-price').textContent = inv.price_label;
        $('#pay-expire').textContent = inv.expiry_minutes;
        // Render as a plain <img> from the base64 data-URI — paints instantly
        // and avoids any inline-SVG parsing quirks across browsers.
        const src = inv.qr_data_uri || 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(inv.qr_svg || '')));
        $('#pay-qr').innerHTML = '<img alt="Scan to pay USDT (TRC20)" src="' + src + '">';
        $('#pay-sub').textContent = 'Scan this with TronLink / Trust Wallet, or copy the address below and send exactly this amount of ' + inv.currency + ' on ' + inv.network + '. We detect the transfer automatically.';
        // QR is clickable -> copies the wallet address (without destroying the SVG).
        const qrEl = $('#pay-qr'), qrCap = document.querySelector('.pay-qr-cap');
        const onQr = (e) => { if (e) e.stopPropagation(); copy(inv.wallet, qrCap, qrCap ? qrCap.textContent : ''); };
        qrEl.onclick = onQr;
        qrEl.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onQr(); } };
        startPolling();
      })
      .catch((e) => setStatus(e.message, 'expired'));
  }
  function closePay() { $('#pay-back').style.display = 'none'; stopPolling(); }
  function setStatus(text, cls) { const el = $('#pay-status'); el.textContent = text; el.className = 'pay-status ' + (cls || ''); }

  // Always queries the real backend; Pro unlocks ONLY when a real on-chain
  // USDT transfer matching this order is detected. No demo/simulated unlock.
  function checkPaid(manual) {
    if (!curOrder) return;
    if (manual) setStatus('🔎 Checking the TRON blockchain for your transfer…', '');
    fetch('/api/orders/' + curOrder.order_id + '/status')
      .then((r) => r.json())
      .then((j) => {
        if (j.status === 'paid') { setStatus('✅ Payment confirmed on-chain — welcome to Pro!', 'paid'); stopPolling(); setTimeout(onPaid, 700); }
        else if (j.status === 'expired') { setStatus('⌛ Invoice expired — start a new one from the upgrade button.', 'expired'); stopPolling(); }
        else { setStatus('⏳ Waiting for your USDT transfer to arrive on-chain…', ''); }
      })
      .catch(() => setStatus('⏳ Waiting for your USDT transfer to arrive on-chain…', ''));
  }
  function startPolling() { stopPolling(); checkPaid(false); pollTimer = setInterval(() => checkPaid(false), 6000); }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  function onPaid() {
    closePay(); pro = true;
    try { localStorage.setItem('ck_pro', '1'); localStorage.setItem('ck_email', lastEmail); } catch (e) {}
    document.querySelectorAll('.locked').forEach((b) => (b.disabled = false));
    if (upsell) upsell.hidden = true;
    hideCta();
    $('#unlock-banner').hidden = false;
    if (lastData) doGenerate(lastData);
    window.scrollTo({ top: result.offsetTop - 90, behavior: 'smooth' });
  }

  $('#unlock-btn').onclick = openPay;
  $('#cta-btn').onclick = openPay;
  $('#pay-x').onclick = closePay;
  $('#pay-check').onclick = () => checkPaid(true);

  /* ---------- live cookie banner preview ---------- */
  const previewBtn = $('#preview-banner');
  if (previewBtn) previewBtn.onclick = () => showBanner();
  function showBanner() {
    let cfg = {};
    try { cfg = JSON.parse(($('#embed-code').textContent.match(/ClauseKitConfig = (\{[\s\S]*?\});/) || ['', '{}'])[1].replace(/\\u003c/g, '<')); } catch (e) {}
    const cats = { necessary: true, analytics: cfg.analytics !== false, ads: cfg.ads === true };
    let el = $('#ck-banner');
    if (!el) return;   // live preview unavailable if container is missing — do not crash
    el.innerHTML = `<h4>We value your privacy 🍪</h4><p>We use cookies to improve your experience${cats.analytics ? ', analyse traffic' : ''}${cats.ads ? ' and show relevant ads' : ''}.</p>
      <div class="ck-opts" style="display:none"><label><input type="checkbox" checked disabled> Necessary (always on)</label>${cats.analytics ? '<label><input type="checkbox" class="ck-a"> Analytics</label>' : ''}${cats.ads ? '<label><input type="checkbox" class="ck-ad"> Advertising</label>' : ''}</div>
      <div class="ck-row"><button class="ck-accept">Accept all</button><button class="ck-decline">Decline</button><button class="ck-settings">Preferences</button></div>
      <small>Powered by ClauseKit${cfg.contact ? ' · <a href="mailto:' + cfg.contact + '">Contact</a>' : ''}</small>`;
    requestAnimationFrame(() => el.classList.add('show'));
    el.querySelector('.ck-accept').onclick = () => { el.innerHTML = '<h4>Thanks! ✅</h4><p>All cookies accepted. (Demo)</p>'; };
    el.querySelector('.ck-decline').onclick = () => { el.innerHTML = '<h4>Only necessary cookies</h4><p>Non-essential tracking disabled. (Demo)</p>'; };
    el.querySelector('.ck-settings').onclick = () => { el.querySelector('.ck-opts').style.display = 'block'; el.querySelector('.ck-settings').style.display = 'none'; };
  }

  $('#unlock-close').onclick = () => { $('#unlock-banner').hidden = true; };
  $('#year').textContent = new Date().getFullYear();
  loadConfig();
  try { if (localStorage.getItem('ck_pro') === '1') { pro = true; lastEmail = localStorage.getItem('ck_email') || ''; } } catch (e) {}
})();
