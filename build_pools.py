"""Builds docs/data/pools.json: top Solana pools with daily prices and volume from CoinGecko.

Usage:  python build_pools.py            (about 120 pools, takes a few minutes)
        python build_pools.py --pools 12 (quick test)
"""
import argparse
import datetime
import json
import math
import os
import re
import time
from collections import Counter

from cg import get
import chain_fees

DAY = 86400
NET = "/onchain/networks/solana"


def sig(x, n=8):
    return float(f"{x:.{n}g}")


def fee_from_name(name):
    m = re.search(r"(\d+(?:\.\d+)?)\s*%\s*$", name or "")
    return float(m.group(1)) / 100 if m else None


def parse_candles(resp):
    lst = (resp.get("data", {}).get("attributes", {}) or {}).get("ohlcv_list", []) or []
    return {int(c[0]): (float(c[4]), float(c[5])) for c in lst if c and c[4] is not None}


def token_addr(rel):
    tid = (rel or {}).get("data", {}).get("id", "")
    return tid.split("_", 1)[1] if "_" in tid else None


def candles(addr, token, days, currency="usd"):
    time.sleep(0.12)
    return parse_candles(get(f"{NET}/pools/{addr}/ohlcv/day", aggregate=1, limit=days, currency=currency,
                             token=token, include_empty_intervals="true"))


MAX_TVL = 2e9   # no real Solana pool holds more than this; bigger numbers are bad data


def price_check(addr, d0, pb, pq):
    """Compare our base/quote USD ratio with CoinGecko's own token-priced series. Returns the worst difference,
    or None if there was nothing to compare."""
    ref = candles(addr, "base", 12, currency="token")
    worst, seen = 0.0, 0
    for t, (close, _) in ref.items():
        k = (t - d0) // DAY
        if 0 <= k < len(pb) and close > 0:
            seen += 1
            worst = max(worst, abs(pb[k] / pq[k] / close - 1))
    return worst if seen else None


def aligned(base, quote):
    """Merge base and quote daily series onto one continuous UTC-day grid (forward-filling gaps)."""
    stamps = sorted(set(base) & set(quote))
    if len(stamps) < 8:
        return None
    t0, t1 = stamps[0], stamps[-1]
    pb, pq, vol = [], [], []
    lb = lq = None
    for t in range(t0, t1 + 1, DAY):
        if t in base:
            lb = base[t][0]
        if t in quote:
            lq = quote[t][0]
        if lb is None or lq is None or lb <= 0 or lq <= 0:
            return None
        pb.append(sig(lb))
        pq.append(sig(lq))
        vol.append(round(base[t][1], 2) if t in base else 0.0)
    return t0, pb, pq, vol


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--pools", type=int, default=120)
    ap.add_argument("--days", type=int, default=100)
    ap.add_argument("--min-liquidity", type=float, default=50000)
    ap.add_argument("--min-volume", type=float, default=20000)
    ap.add_argument("--out", default="docs/data/pools.json")
    ap.add_argument("--skip-chain", action="store_true", help="do not read fees from Solana")
    a = ap.parse_args()

    print(f"Listing the top Solana pools by 24h volume (liquidity >= ${a.min_liquidity:,.0f})...")
    listed, page = [], 1
    while len(listed) < a.pools and page <= 12:
        resp = get("/onchain/pools/megafilter", networks="solana", sort="h24_volume_usd_desc", include="dex",
                   reserve_in_usd_min=a.min_liquidity, h24_volume_usd_min=a.min_volume, page=page)
        rows = resp.get("data", [])
        if not rows:
            break
        listed += rows
        page += 1
    listed = listed[: a.pools]
    print("pools listed:", len(listed))

    pools, skipped, unchecked = [], Counter(), 0
    for i, p in enumerate(listed, 1):
        at = p["attributes"]
        addr = at["address"]
        dex = (p.get("relationships", {}).get("dex", {}).get("data") or {}).get("id", "unknown")
        try:
            time.sleep(0.12)
            detail = get(f"{NET}/pools/{addr}").get("data", {})
            d = detail.get("attributes", {})
            fee, src = None, None
            try:
                v = d.get("pool_fee_percentage")
                if v not in (None, ""):
                    fee, src = float(v) / 100, "pool"
            except ValueError:
                pass
            if fee is None:
                fee = fee_from_name(at.get("name"))
                src = "name" if fee is not None else None
            if fee is not None and not (0 < fee < 0.1):
                fee, src = None, None
            rel = detail.get("relationships", {})
            base = candles(addr, "base", a.days)
            quote = candles(addr, "quote", a.days)
            merged = aligned(base, quote)
            if not merged:
                skipped["not enough clean history"] += 1
                continue
            t0, pb, pq, vol = merged
            tvl = float(at.get("reserve_in_usd") or 0)
            if tvl > MAX_TVL:
                skipped["absurd pool size (bad data)"] += 1
                continue
            worst = price_check(addr, t0, pb, pq)
            if worst is not None and worst >= 0.05:
                skipped["prices do not match CoinGecko's own (bad data)"] += 1
                continue
            if worst is None:
                unchecked += 1
            pools.append({
                "address": addr, "name": at.get("name"), "dex": dex, "fee": fee, "fee_source": src,
                "tvl": round(float(at.get("reserve_in_usd") or 0), 2),
                "vol24": round(float((at.get("volume_usd") or {}).get("h24") or 0), 2),
                "created": at.get("pool_created_at"),
                "base": token_addr(rel.get("base_token")), "quote": token_addr(rel.get("quote_token")),
                "d0": t0, "pb": pb, "pq": pq, "v": vol,
            })
        except Exception as exc:  # keep going; one bad pool should not stop the run
            skipped[type(exc).__name__ + ": " + str(exc)[:60]] += 1
        if i % 10 == 0:
            print(f"  {i}/{len(listed)} pools processed, {len(pools)} kept")

    if not a.skip_chain:
        print("\nReading pool fees from Solana...")
        chain_fees.print_report(chain_fees.fill_pools(pools))

    # A pool's fee tier does not change, so if Solana could not be read this time, keep what an earlier run read.
    try:
        with open(a.out) as f:
            earlier = {p["address"]: p for p in json.load(f).get("pools", []) if p.get("fee_source") == "chain"}
    except (OSError, ValueError, KeyError):
        earlier = {}
    kept_fees = 0
    for p in pools:
        old = earlier.get(p["address"])
        if p.get("fee") is None and old and old.get("fee"):
            p["fee"], p["fee_source"], p["fee_via"] = old["fee"], "chain", old.get("fee_via")
            kept_fees += 1
    if kept_fees:
        print(f"Kept {kept_fees} fees read from Solana in an earlier run (could not read them this time).")

    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    out = {"generated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "network": "solana", "source": "CoinGecko API", "pools": pools}
    with open(a.out, "w") as f:
        json.dump(out, f, separators=(",", ":"))

    print("\n===== Summary =====")
    print("pools kept:", len(pools), "| skipped:", dict(skipped))
    print(f"price check: every kept pool compared with CoinGecko's token-priced series ({unchecked} had nothing to compare)")
    print("fee source:", dict(Counter(p["fee_source"] or "missing" for p in pools)))
    print("dex ids:", dict(Counter(p["dex"] for p in pools)))
    print("history days (min/median/max):", *(lambda L: (L[0], L[len(L) // 2], L[-1]))(sorted(len(p["pb"]) for p in pools)) if pools else "n/a")
    for p in pools[:5]:
        print(f"  {p['name'][:26]:26} {p['dex']:16} fee={p['fee']} tvl=${p['tvl']:,.0f} days={len(p['pb'])}")
    print(f"wrote {a.out} ({os.path.getsize(a.out) / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
