"""Reads each pool's trading fee straight from Solana, because CoinGecko does not publish it for most Solana pools.

One getMultipleAccounts call returns the pool accounts. The account's owner program decides how to read it, and the
layout is checked three ways (owner program, account size, 8-byte account tag) before any number is trusted.
Layouts come from the exchanges' own source code:
  Orca Whirlpool   fee_rate (u16) at byte 45, in hundredths of a basis point (1e-6)
  Raydium CLMM     pool -> amm_config account (bytes 9..41) -> trade_fee_rate (u32) at byte 47, 1e-6 units
  Meteora DLMM     base_factor (u16) at 8, bin_step (u16) at 80, base_fee_power_factor (u8) at 34;
                   base fee = base_factor * bin_step * 10 * 10**power / 1e9
Anything that fails a check is left out (fee stays unknown), never guessed.
"""
import base64
import hashlib
import os
import struct
import time

import requests

DEFAULT_RPC = "https://api.mainnet-beta.solana.com"
ORCA = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc"
RAYDIUM_CLMM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK"
METEORA_DLMM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo"
ORCA_LEN, RAY_CONFIG_LEN = 653, 117
MAX_FEE = 0.1   # no real pool charges more than 10% per trade

ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def tag(name):
    return hashlib.sha256(f"account:{name}".encode()).digest()[:8]


TAGS = {"whirlpool": tag("Whirlpool"), "pool_state": tag("PoolState"), "amm_config": tag("AmmConfig"),
        "lb_pair": bytes([33, 11, 49, 98, 181, 101, 177, 13])}   # LbPair tag comes from Meteora's published IDL


def b58encode(raw: bytes) -> str:
    n = int.from_bytes(raw, "big")
    out = ""
    while n:
        n, r = divmod(n, 58)
        out = ALPHABET[r] + out
    return "1" * (len(raw) - len(raw.lstrip(b"\0"))) + out


def rpc_url():
    url = os.environ.get("SOLANA_RPC_URL", "").strip()
    if not url and os.path.exists(".env"):
        for line in open(".env"):
            if line.strip().startswith("SOLANA_RPC_URL="):
                url = line.split("=", 1)[1].strip().strip('"').strip("'")
    return url or DEFAULT_RPC


def get_accounts(addresses, url=None):
    """Returns {address: (owner, bytes)} for accounts that exist. Retries rate limits."""
    url = url or rpc_url()
    found = {}
    for i in range(0, len(addresses), 100):
        chunk = addresses[i:i + 100]
        body = {"jsonrpc": "2.0", "id": 1, "method": "getMultipleAccounts",
                "params": [chunk, {"encoding": "base64", "commitment": "confirmed"}]}
        for attempt in range(5):
            r = requests.post(url, json=body, timeout=40)
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(1.5 * (attempt + 1))
                continue
            r.raise_for_status()
            break
        else:
            raise RuntimeError("Solana RPC kept refusing (rate limit?)")
        data = r.json()
        if "error" in data:
            raise RuntimeError("Solana RPC error: " + str(data["error"])[:120])
        for addr, acc in zip(chunk, data["result"]["value"]):
            if acc and acc.get("data"):
                found[addr] = (acc["owner"], base64.b64decode(acc["data"][0]))
        time.sleep(0.2)
    return found


def ok(fee):
    return fee if fee is not None and 0 < fee <= MAX_FEE else None


def orca_fee(data):
    if len(data) != ORCA_LEN or data[:8] != TAGS["whirlpool"]:
        return None
    return ok(struct.unpack_from("<H", data, 45)[0] / 1e6)


def dlmm_fee(data):
    if len(data) < 88 or data[:8] != TAGS["lb_pair"]:
        return None
    base_factor = struct.unpack_from("<H", data, 8)[0]
    power = data[34]
    bin_step = struct.unpack_from("<H", data, 80)[0]
    if power > 3:
        return None
    return ok(base_factor * bin_step * 10 * 10 ** power / 1e9)


def raydium_config_key(data):
    if len(data) < 41 or data[:8] != TAGS["pool_state"]:
        return None
    return b58encode(data[9:41])


def raydium_fee(config_data):
    if len(config_data) != RAY_CONFIG_LEN or config_data[:8] != TAGS["amm_config"]:
        return None
    return ok(struct.unpack_from("<I", config_data, 47)[0] / 1e6)


def read_fees(addresses, url=None):
    """Returns {pool_address: (fee_fraction, 'Orca Whirlpool' | 'Raydium CLMM' | 'Meteora DLMM')}."""
    accts = get_accounts(addresses, url)
    out, need_config = {}, {}
    for addr, (owner, data) in accts.items():
        if owner == ORCA:
            fee = orca_fee(data)
            if fee:
                out[addr] = (fee, "Orca Whirlpool")
        elif owner == METEORA_DLMM:
            fee = dlmm_fee(data)
            if fee:
                out[addr] = (fee, "Meteora DLMM")
        elif owner == RAYDIUM_CLMM:
            key = raydium_config_key(data)
            if key:
                need_config[addr] = key
    if need_config:
        configs = get_accounts(sorted(set(need_config.values())), url)
        for addr, key in need_config.items():
            owner, data = configs.get(key, (None, b""))
            if owner == RAYDIUM_CLMM:
                fee = raydium_fee(data)
                if fee:
                    out[addr] = (fee, "Raydium CLMM")
    return out


def fill_pools(pools, url=None):
    """Adds fee / fee_source='chain' / fee_via to pools that have no fee. Returns a short report (a dict)."""
    from collections import Counter
    try:
        got = read_fees([p["address"] for p in pools], url)
    except Exception as exc:   # RPC trouble must never break the build
        return {"error": f"{type(exc).__name__}: {str(exc)[:120]}"}
    filled, disagree, tiers = 0, [], Counter()
    for p in pools:
        hit = got.get(p["address"])
        if not hit:
            continue
        fee, via = hit
        if p.get("fee") is not None:
            if abs(p["fee"] - fee) > 0.05 * fee:
                disagree.append((p["name"], p["fee"], fee))
            continue
        p["fee"], p["fee_source"], p["fee_via"] = fee, "chain", via
        filled += 1
        tiers[f"{via} {fee * 100:.4g}%"] += 1
    return {"read": len(got), "filled": filled, "of": len(pools), "disagree": disagree, "tiers": dict(sorted(tiers.items()))}


def print_report(rep):
    if "error" in rep:
        print("Solana fee read FAILED (fees stay unknown):", rep["error"])
        print("  Tip: set SOLANA_RPC_URL in .env to a private RPC address if the public one is rate limited.")
        return
    print(f"Solana fee read: {rep['read']} pool accounts read, {rep['filled']} of {rep['of']} pools now have a fee")
    for k, v in rep["tiers"].items():
        print(f"   {k}: {v} pools")
    for name, a, b in rep["disagree"]:
        print(f"   WARNING {name}: CoinGecko fee {a * 100:.4g}% differs from on-chain {b * 100:.4g}%")


if __name__ == "__main__":
    # python chain_fees.py   -> fill fees into the existing docs/data/pools.json without re-downloading prices
    import json
    path = "docs/data/pools.json"
    d = json.load(open(path))
    rep = fill_pools(d["pools"])
    print_report(rep)
    if "error" not in rep:
        json.dump(d, open(path, "w"), separators=(",", ":"))
        print("updated", path)
