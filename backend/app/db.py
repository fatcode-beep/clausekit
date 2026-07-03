"""Tiny JSON-file persistence. No native deps, works out of the box.

Stores two collections:
  users:  { email: {email, pro, plan, pro_since, created_at} }
  orders: { order_id: {order_id, email, amount, wallet, status, created_at, expires_at} }
"""
import json
import os
import threading
import uuid
from datetime import datetime, timedelta

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA_DIR = os.path.join(BASE_DIR, "data")
DB_FILE = os.path.join(DATA_DIR, "db.json")

_lock = threading.Lock()


def _read() -> dict:
    if not os.path.exists(DB_FILE):
        return {"users": {}, "orders": {}}
    try:
        with open(DB_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"users": {}, "orders": {}}


def _write(db: dict):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = DB_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(db, f, indent=2)
    os.replace(tmp, DB_FILE)


def normalize_email(email) -> str:
    return (email or "").strip().lower()


# ---------------- users ----------------
def get_user(email: str) -> dict | None:
    return _read()["users"].get(normalize_email(email))


def upsert_user(email: str, patch: dict | None = None) -> dict:
    with _lock:
        db = _read()
        key = normalize_email(email)
        user = db["users"].get(key, {"email": key, "created_at": _now_iso()})
        user.update(patch or {})
        user["email"] = key
        db["users"][key] = user
        _write(db)
        return user


def set_pro(email: str, plan: str = "pro") -> dict:
    return upsert_user(email, {
        "pro": True,
        "plan": plan,
        "pro_since": _now_iso(),
    })


# ---------------- orders ----------------
def create_order(email: str, amount: float, wallet: str, expiry_minutes: int = 30) -> dict:
    with _lock:
        db = _read()
        order_id = uuid.uuid4().hex
        now = datetime.utcnow()
        order = {
            "order_id": order_id,
            "email": normalize_email(email),
            "amount": round(float(amount), 6),
            "wallet": wallet,
            "status": "pending",            # pending | paid | expired
            "created_at": now.isoformat() + "Z",
            "expires_at": (now + timedelta(minutes=expiry_minutes)).isoformat() + "Z",
        }
        db["orders"][order_id] = order
        _write(db)
        return order


def get_order(order_id: str) -> dict | None:
    return _read()["orders"].get(order_id)


def save_order(order: dict):
    with _lock:
        db = _read()
        db["orders"][order["order_id"]] = order
        _write(db)


def _now_iso() -> str:
    return datetime.utcnow().isoformat() + "Z"
