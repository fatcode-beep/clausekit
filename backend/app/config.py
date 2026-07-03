"""Configuration loaded from environment / .env file."""
import os
import re


def _load_dotenv():
    """Minimal .env loader (no external dependency).

    Reads .env from the backend/ folder (where run.py lives) or the current
    working directory and injects values into os.environ before Settings() reads
    them. Real environment variables always win over the file.
    """
    backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for path in (os.path.join(backend_dir, ".env"), os.path.join(os.getcwd(), ".env")):
        if not os.path.exists(path):
            continue
        try:
            with open(path, "r", encoding="utf-8") as f:
                for raw in f:
                    line = raw.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    key, val = line.split("=", 1)
                    key, val = key.strip(), val.strip().strip('"').strip("'")
                    if key and key not in os.environ:
                        os.environ[key] = val
        except Exception:
            pass


_load_dotenv()


def _env(key: str, default: str = "") -> str:
    return os.environ.get(key, default)


class Settings:
    def __init__(self):
        self.usdt_trc20_wallet = _env("USDT_TRC20_WALLET", "").strip().replace(" ", "")
        try:
            self.price_usdt = float(_env("PRICE_USDT", "15"))
        except ValueError:
            self.price_usdt = 15.0
        try:
            self.order_expiry_minutes = int(_env("ORDER_EXPIRY_MINUTES", "30"))
        except ValueError:
            self.order_expiry_minutes = 30
        self.public_base_url = _env("PUBLIC_BASE_URL", "").rstrip("/")
        self.tron_api_key = _env("TRON_API_KEY", "").strip()


settings = Settings()

_TRON_RE = re.compile(r"^T[1-9A-HJ-NP-Za-km-z]{33}$")
if not settings.usdt_trc20_wallet:
    print("[clausekit] WARNING: USDT_TRC20_WALLET is not set in .env — checkout is disabled. "
          "Add your TRC20 wallet address and restart the server.", flush=True)
elif not _TRON_RE.match(settings.usdt_trc20_wallet):
    print("[clausekit] WARNING: USDT_TRC20_WALLET does not look like a TRC20 (Tron) address "
          "(TRC20 addresses start with 'T' and are 34 chars). If it starts with '0x' it is an "
          "Ethereum/BSC address — sending USDT there would lose the funds. Double-check it.", flush=True)
