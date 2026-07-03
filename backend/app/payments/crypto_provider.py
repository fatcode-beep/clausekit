"""USDT (TRC20) crypto payment provider — PRODUCTION.

Payments go straight to YOUR wallet; there is no demo/simulated unlock anywhere.
  1. create_invoice() issues an order with a UNIQUE amount (base price + a few
     random "satoshi-like" digits). That unique amount is how an incoming
     on-chain transfer is matched back to a specific order (TRC20 transfers
     can't reliably carry a memo, so amount-based matching is the robust,
     infrastructure-free approach).
  2. The customer sends EXACTLY that amount of USDT (TRC20) to your wallet.
  3. verify_payment(order) queries the TRON chain (public Tronscan API by
     default; swap to a keyed RPC via TRON_API_KEY for production scale) and
     looks for a recent USDT transfer to your wallet whose amount matches the
     order (within tolerance). Pro is unlocked ONLY when a real transfer is found.
"""

import base64
import os
import random
import time
from urllib.parse import urlencode

import requests
import qrcode
from qrcode.image.svg import SvgImage

# USDT contract on TRON mainnet (TRC20).
USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"
# Default public explorer. Override with TRON_EXPLORER_BASE to use a keyed RPC.
TRONSCAN_API = (os.environ.get("TRON_EXPLORER_BASE")
                or "https://apilist.tronscan.org/api/account/token_transfers")


class CryptoProvider:
    def __init__(self, settings):
        self.settings = settings
        self.wallet = settings.usdt_trc20_wallet
        self.price = settings.price_usdt

    # ---- invoice -------------------------------------------------------
    @staticmethod
    def _trc20_uri(wallet: str, amount) -> str:
        """TronLink/Tron deep-link URI: scanning opens the wallet pre-filled
        with the USDT (TRC20) contract, recipient and exact amount."""
        params = urlencode({
            "contractAddress": USDT_TRC20_CONTRACT,
            "amount": f"{float(amount):.4f}",
            "tokenName": "USDT",
            "tokenSymbol": "USDT",
            "tokenDecimal": "6",
        })
        return f"tron:{wallet}?{params}"

    def create_invoice(self, order: dict) -> dict:
        """QR + display payload for the checkout modal."""
        amount = order["amount"]
        # QR encodes a TRC20 deep-link so a phone wallet opens pre-filled.
        qr = qrcode.QRCode(box_size=8, border=2)
        qr.add_data(self._trc20_uri(self.wallet, amount))
        qr.make(fit=True)
        svg = qr.make_image(image_factory=SvgImage).to_string()
        if isinstance(svg, bytes):
            svg = svg.decode("utf-8")
        # Strip the <?xml?> prolog (browsers choke on it when inlined) and
        # expose a base64 data-URI so the frontend can render it as a plain
        # <img> — guaranteed to paint instantly, no innerHTML/SVG quirks.
        if svg.lstrip().startswith("<?xml"):
            svg = svg.split("?>", 1)[-1].lstrip()
        qr_data_uri = "data:image/svg+xml;base64," + base64.b64encode(svg.encode("utf-8")).decode("ascii")
        return {
            "order_id": order["order_id"],
            "wallet": self.wallet,
            "amount": amount,
            "currency": "USDT",
            "network": "TRC20 (Tron)",
            "expires_at": order["expires_at"],
            "status": order["status"],
            "qr_svg": svg,
            "qr_data_uri": qr_data_uri,
            "pay_uri": self._trc20_uri(self.wallet, amount),
        }

    # ---- verification (real, on-chain) ---------------------------------
    def verify_payment(self, order: dict) -> bool:
        owner = self.wallet
        try:
            since_ms = self._iso_to_ms(order["created_at"]) - 60_000
        except Exception:
            since_ms = int(time.time() * 1000) - 40 * 60 * 1000

        for t in self._fetch_transfers(owner, since_ms):
            to_addr = (t.get("transferToAddress") or t.get("to") or "").upper()
            if to_addr != owner.upper():
                continue
            amt = self._norm_amount(t.get("amount") or t.get("finalAmount"))
            if self._matches(amt, order["amount"]):
                ts = t.get("timestamp") or t.get("block_ts")
                if ts and isinstance(ts, (int, float)) and ts < since_ms - 120_000:
                    continue
                return True
        return False

    # ---- internals -----------------------------------------------------
    @staticmethod
    def _norm_amount(raw):
        try:
            f = float(raw)
        except (TypeError, ValueError):
            return 0.0
        if f >= 1_000_000.0:   # Tronscan may return the raw integer (6 decimals)
            f /= 1_000_000.0
        return f

    @staticmethod
    def _matches(got: float, expected: float) -> bool:
        tol = max(0.01, abs(expected) * 0.01)   # 1% + 0.01 floor
        return abs(got - expected) <= tol

    @staticmethod
    def _iso_to_ms(iso):
        import datetime
        return int(datetime.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000)

    def _fetch_transfers(self, owner, since_ms):
        params = {
            "relatedAddress": owner,
            "address": owner,
            "token": USDT_TRC20_CONTRACT,
            "direction": "to",
            "start": int(since_ms),
            "limit": 50,
        }
        if self.settings.tron_api_key:
            params["apikey"] = self.settings.tron_api_key
        try:
            r = requests.get(TRONSCAN_API, params=params,
                             headers={"User-Agent": "ClauseKit/1.0"}, timeout=15)
            r.raise_for_status()
            return r.json().get("token_transfers") or []
        except Exception as e:
            print(f"[clausekit] explorer query failed: {e}", flush=True)
            return []
