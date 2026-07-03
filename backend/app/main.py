"""ClauseKit — FastAPI app (production: real USDT/TRC20 payments, no demo path)."""
import json
import os
import random

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app import db
from app.templates import generate_docs
from app.payments.crypto_provider import CryptoProvider

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")

crypto = CryptoProvider(settings)
app = FastAPI(title="ClauseKit", version="1.0.0")


def _base_url(request: Request) -> str:
    return settings.public_base_url or str(request.base_url).rstrip("/")


def _widget_snippet(request: Request, data: dict, pro: bool) -> str:
    cfg = {
        "site": (data.get("businessName") or "")[:80],
        "analytics": bool(data.get("usesAnalytics")),
        "ads": bool(data.get("usesAds")),
        "contact": data.get("contactEmail") or "",
    }
    cfg_json = json.dumps(cfg).replace("<", "\\u003c")
    tag = " (Pro)" if pro else ""
    return (
        f"<!-- ClauseKit Cookie Consent{tag} -->\n"
        f'<script>window.ClauseKitConfig = {cfg_json};</script>\n'
        f'<script src="{_base_url(request)}/cookie-consent.js" defer></script>'
    )


def _price_label() -> str:
    return f"{settings.price_usdt:g} USDT"


@app.get("/api/config")
async def api_config():
    return JSONResponse({
        "ok": True,
        "price_usdt": settings.price_usdt,
        "price_label": _price_label(),
        "currency": "USDT",
        "live": bool(settings.usdt_trc20_wallet),
        "wallet_set": bool(settings.usdt_trc20_wallet),
    })


@app.post("/api/generate")
async def api_generate(request: Request):
    data = await request.json()
    email = db.normalize_email(data.get("email"))
    pro = False
    if email:
        user = db.get_user(email)
        if user and user.get("pro"):
            pro = True
    result = generate_docs(data, pro=pro)
    result["widget"] = {
        "embed": _widget_snippet(request, data, pro),
        "hostedPage": f"{_base_url(request)}/p/{email}" if (pro and email) else None,
    }
    return JSONResponse(result)


@app.post("/api/checkout")
async def api_checkout(request: Request):
    data = await request.json()
    email = db.normalize_email(data.get("email"))
    if not settings.usdt_trc20_wallet:
        return JSONResponse({"ok": False,
            "error": "Payments are not configured on this site. The owner must set USDT_TRC20_WALLET in .env."},
            status_code=400)
    if not email:
        return JSONResponse({"ok": False, "error": "Email is required to unlock Pro."}, status_code=400)

    # unique amount = price + a few distinguishing "cents"
    amount = round(settings.price_usdt + random.uniform(0.0001, 0.0099), 4)
    order = db.create_order(email, amount, settings.usdt_trc20_wallet, settings.order_expiry_minutes)
    inv = crypto.create_invoice(order)
    inv.update({
        "ok": True,
        "price_label": _price_label(),
        "expiry_minutes": settings.order_expiry_minutes,
        "status": "pending",
    })
    return JSONResponse(inv)


@app.get("/api/orders/{order_id}/status")
async def order_status(order_id: str):
    order = db.get_order(order_id)
    if not order:
        return JSONResponse({"ok": False, "error": "order not found"}, status_code=404)
    if order["status"] == "paid":
        return JSONResponse({"ok": True, "status": "paid", "email": order["email"]})
    if _order_expired(order):
        order["status"] = "expired"
        db.save_order(order)
        return JSONResponse({"ok": True, "status": "expired"})
    # real on-chain check — only unlocks when a matching USDT transfer exists
    if crypto.verify_payment(order):
        order["status"] = "paid"
        db.save_order(order)
        db.set_pro(order["email"], plan="pro")
        return JSONResponse({"ok": True, "status": "paid", "email": order["email"]})
    return JSONResponse({"ok": True, "status": "pending"})


def _order_expired(order: dict) -> bool:
    import datetime
    try:
        exp = datetime.datetime.fromisoformat(order["expires_at"].replace("Z", "+00:00"))
        return datetime.datetime.now(datetime.timezone.utc) > exp
    except Exception:
        return False


@app.get("/p/{token}")
async def hosted_page():
    return FileResponse(os.path.join(PUBLIC_DIR, "hosted.html"))


@app.get("/success")
async def success_page():
    return FileResponse(os.path.join(PUBLIC_DIR, "success.html"))


app.mount("/", StaticFiles(directory=PUBLIC_DIR, html=True), name="static")
