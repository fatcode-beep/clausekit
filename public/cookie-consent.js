/* ClauseKit cookie-consent.js — drop-in, GDPR-friendly consent banner.
   Configure via window.ClauseKitConfig = { analytics:true, ads:true, contact:'...' }
   Free version shows the banner + stores the visitor's choice. */
(function () {
  var KEY = 'clausekit_consent';
  var cfg = window.ClauseKitConfig || {};
  var cats = {
    necessary: true,
    analytics: cfg.analytics !== false,
    ads: cfg.ads === true,
  };

  function getConsent() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { return null; }
  }
  function setConsent(value) {
    localStorage.setItem(KEY, JSON.stringify(Object.assign({ ts: Date.now() }, value)));
    applyConsent(value);
  }
  function applyConsent(c) {
    // Hook: gate analytics/ads scripts here based on c.analytics / c.ads.
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: 'clausekit_consent', consent: c });
    if (window.gtag) window.gtag('consent', 'update', {
      analytics_storage: c.analytics ? 'granted' : 'denied',
      ad_storage: c.ads ? 'granted' : 'denied',
    });
  }

  function css() {
    if (document.getElementById('clausekit-css')) return;
    var s = document.createElement('style');
    s.id = 'clausekit-css';
    s.textContent = `
    #ck-banner{position:fixed;left:16px;right:16px;bottom:16px;max-width:420px;margin:auto;background:#0f172a;color:#e2e8f0;
      border:1px solid #1e293b;border-radius:14px;padding:18px 18px 16px;font:14px/1.5 system-ui,Segoe UI,Roboto,Arial,sans-serif;
      box-shadow:0 20px 50px rgba(0,0,0,.35);z-index:2147483000;display:none}
    #ck-banner.show{display:block;animation:ckUp .35s ease}@keyframes ckUp{from{transform:translateY(12px);opacity:0}to{transform:none;opacity:1}}
    #ck-banner h4{margin:0 0 6px;font-size:15px;color:#fff}
    #ck-banner p{margin:0 0 12px;color:#94a3b8}
    #ck-banner .ck-row{display:flex;gap:8px;flex-wrap:wrap}
    #ck-banner button{cursor:pointer;border:0;border-radius:9px;padding:9px 14px;font-weight:600;font-size:13px}
    #ck-banner .ck-accept{background:#6366f1;color:#fff}
    #ck-banner .ck-decline{background:#1e293b;color:#cbd5e1}
    #ck-banner .ck-settings{background:transparent;color:#818cf8;text-decoration:underline;padding:9px 6px}
    #ck-banner .ck-opts{display:none;margin:10px 0 12px}
    #ck-banner label{display:flex;align-items:center;gap:8px;padding:4px 0;color:#cbd5e1}
    #ck-banner small{display:block;color:#64748b;margin-top:8px}
    #ck-banner a{color:#818cf8}`;
    document.head.appendChild(s);
  }

  function banner() {
    var existing = getConsent();
    if (existing) { applyConsent(existing); return; }
    css();
    var el = document.createElement('div');
    el.id = 'ck-banner';
    el.innerHTML = `
      <h4>We value your privacy 🍪</h4>
      <p>We use cookies to improve your experience${cats.analytics ? ', analyse traffic' : ''}${cats.ads ? ' and show relevant ads' : ''}. You can accept all, decline non-essential, or manage preferences.</p>
      <div class="ck-opts">
        <label><input type="checkbox" checked disabled> Necessary (always on)</label>
        ${cats.analytics ? '<label><input type="checkbox" class="ck-a"> Analytics</label>' : ''}
        ${cats.ads ? '<label><input type="checkbox" class="ck-ad"> Advertising</label>' : ''}
      </div>
      <div class="ck-row">
        <button class="ck-accept">Accept all</button>
        <button class="ck-decline">Decline</button>
        <button class="ck-settings">Preferences</button>
      </div>
      <small>Powered by ClauseKit${cfg.contact ? ' · <a href="mailto:' + cfg.contact + '">Contact</a>' : ''}</small>`;
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });

    el.querySelector('.ck-accept').onclick = function () {
      setConsent({ necessary: true, analytics: true, ads: true });
      el.remove();
    };
    el.querySelector('.ck-decline').onclick = function () {
      setConsent({ necessary: true, analytics: false, ads: false });
      el.remove();
    };
    el.querySelector('.ck-settings').onclick = function () {
      el.querySelector('.ck-opts').style.display = 'block';
      this.style.display = 'none';
    };
    // Remember prior custom selection when saving via Accept all/simple save.
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner);
  else banner();
})();
