"""One-command launcher:  python run.py   (from the backend/ folder)

Bulletproof: auto-installs dependencies on first run, picks a free port so it
never dies on "Address already in use", and opens your browser for you.
"""
import os
import socket
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def ensure_deps():
    """Install requirements once if any core dep is missing — so the user
    never has to run `pip install` by hand."""
    try:
        import fastapi  # noqa
        import uvicorn  # noqa
        import qrcode  # noqa
        import requests  # noqa
        return
    except ImportError:
        pass
    req = os.path.join(HERE, "requirements.txt")
    print("\n  First run: installing dependencies… (this can take a minute)", flush=True)
    try:
        subprocess.check_call([sys.executable, "-m", "pip", "install", "-r", req])
        print("  Dependencies installed.\n", flush=True)
    except Exception as e:  # noqa
        print("\n  Could not auto-install. Open a terminal in backend/ and run:\n", flush=True)
        print(f"    {sys.executable} -m pip install -r requirements.txt\n", flush=True)
        sys.exit(1)


def free_port(start=8000, limit=8020):
    """Return the first TCP port in [start, limit] nothing is listening on."""
    for p in range(start, limit + 1):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return start


def main():
    ensure_deps()
    import uvicorn
    from app.config import settings
    from app.main import app

    port = free_port()
    url = f"http://localhost:{port}"

    print("\n  ClauseKit — crypto (USDT/TRC20) payments\n", flush=True)
    if settings.usdt_trc20_wallet:
        ok = settings.usdt_trc20_wallet[:8]
        print(f"  ✅ LIVE — receiving USDT on {ok}…", flush=True)
    else:
        print("  ⚠️  SETUP INCOMPLETE: open backend/.env and set USDT_TRC20_WALLET, then restart.", flush=True)
    print(f"  → {url}\n", flush=True)

    try:
        webbrowser.open(url)
    except Exception:
        pass

    uvicorn.run(app, host="127.0.0.1", port=port, reload=False)


if __name__ == "__main__":
    main()
