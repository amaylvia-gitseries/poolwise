"""Checks chain_fees against account bytes built the way the exchanges lay them out. Run: python tests/chain_fees_test.py"""
import os
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import chain_fees as c

# base58: a known public key round-trips (the system program is 32 zero bytes = 32 ones)
assert c.b58encode(bytes(32)) == "1" * 32
raw = bytes(range(1, 33))
n = 0
for ch in c.b58encode(raw):
    n = n * 58 + c.ALPHABET.index(ch)
assert n.to_bytes(32, "big") == raw

# tags: the Meteora tag from the IDL equals the standard Anchor tag for "LbPair"
assert c.TAGS["lb_pair"] == c.tag("LbPair")

def orca_acct(fee_rate):
    d = bytearray(c.ORCA_LEN); d[:8] = c.TAGS["whirlpool"]; struct.pack_into("<H", d, 45, fee_rate); return bytes(d)
def dlmm_acct(base_factor, bin_step, power=0):
    d = bytearray(904); d[:8] = c.TAGS["lb_pair"]; struct.pack_into("<H", d, 8, base_factor); d[34] = power; struct.pack_into("<H", d, 80, bin_step); return bytes(d)
def ray_pool(config_key_bytes):
    d = bytearray(1544); d[:8] = c.TAGS["pool_state"]; d[9:41] = config_key_bytes; return bytes(d)
def ray_config(rate):
    d = bytearray(c.RAY_CONFIG_LEN); d[:8] = c.TAGS["amm_config"]; struct.pack_into("<I", d, 47, rate); return bytes(d)

assert abs(c.orca_fee(orca_acct(400)) - 0.0004) < 1e-12          # 0.04%
assert abs(c.orca_fee(orca_acct(3000)) - 0.003) < 1e-12          # 0.30%
assert c.orca_fee(orca_acct(0)) is None                           # zero is not a real fee
assert c.orca_fee(orca_acct(400)[:-1]) is None                    # wrong size is rejected
bad = bytearray(orca_acct(400)); bad[0] ^= 1
assert c.orca_fee(bytes(bad)) is None                             # wrong tag is rejected
assert abs(c.dlmm_fee(dlmm_acct(10000, 10)) - 0.001) < 1e-12      # 0.10%
assert abs(c.dlmm_fee(dlmm_acct(2500, 20)) - 0.0005) < 1e-12      # 0.05%
assert c.dlmm_fee(dlmm_acct(10000, 10, power=9)) is None          # absurd power factor is rejected
assert abs(c.raydium_fee(ray_config(2500)) - 0.0025) < 1e-12      # 0.25%
assert c.raydium_fee(ray_config(2500)[:-1]) is None

# whole flow with a fake RPC
cfg_key = bytes(range(10, 42)); cfg_addr = c.b58encode(cfg_key)
OTHER = "11111111111111111111111111111111"
fake = {"ORCAPOOL": (c.ORCA, orca_acct(400)), "DLMMPOOL": (c.METEORA_DLMM, dlmm_acct(10000, 10)),
        "RAYPOOL": (c.RAYDIUM_CLMM, ray_pool(cfg_key)), "OTHERPOOL": (OTHER, b"\0" * 100),
        cfg_addr: (c.RAYDIUM_CLMM, ray_config(500))}
c.get_accounts = lambda addrs, url=None: {a: fake[a] for a in addrs if a in fake}
res = c.read_fees(["ORCAPOOL", "DLMMPOOL", "RAYPOOL", "OTHERPOOL", "MISSING"])
assert res["ORCAPOOL"] == (0.0004, "Orca Whirlpool"), res
assert res["DLMMPOOL"][1] == "Meteora DLMM" and abs(res["DLMMPOOL"][0] - 0.001) < 1e-12
assert res["RAYPOOL"][1] == "Raydium CLMM" and abs(res["RAYPOOL"][0] - 0.0005) < 1e-12
assert "OTHERPOOL" not in res and "MISSING" not in res
print("chain_fees tests passed")
