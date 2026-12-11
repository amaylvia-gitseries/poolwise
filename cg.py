"""Small CoinGecko Pro API helper: reads the key from the environment or .env, retries on timeouts."""
import os
import time

import requests

BASE = "https://pro-api.coingecko.com/api/v3"
RETRY = {408, 425, 429, 500, 502, 503, 504}


def _load_key():
    key = os.environ.get("COINGECKO_API_KEY", "").strip()
    if key:
        return key
    if os.path.exists(".env"):
        for line in open(".env"):
            line = line.strip()
            if line.startswith("COINGECKO_API_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("No COINGECKO_API_KEY found. Put it in a .env file (see .env.example).")


HEADERS = {"x-cg-pro-api-key": _load_key(), "accept": "application/json"}


def get(path, **params):
    """GET a CoinGecko path and return parsed JSON. Retries timeouts, rate limits and server errors."""
    url = BASE + path
    last = None
    for attempt in range(5):
        try:
            r = requests.get(url, headers=HEADERS, params=params, timeout=30)
            if r.status_code == 200:
                return r.json()
            if r.status_code in RETRY:
                last = f"HTTP {r.status_code}"
                time.sleep(min(2 ** attempt, 20))
                continue
            raise RuntimeError(f"HTTP {r.status_code} for {path}")
        except (requests.ConnectionError, requests.Timeout) as exc:
            last = type(exc).__name__
            time.sleep(min(2 ** attempt, 20))
    raise RuntimeError(f"gave up on {path}: {last}")
