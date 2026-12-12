// Reads a pool's trading fee straight from its Solana account (same rules as chain_fees.py).
// The owner program, account size and 8-byte type tag are all checked before a number is trusted.
const crypto = require("crypto");

const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
const ORCA = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const RAYDIUM_CLMM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
const METEORA_DLMM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";
const ORCA_LEN = 653, RAY_CONFIG_LEN = 117, MAX_FEE = 0.1;
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

const tag = (name) => crypto.createHash("sha256").update(`account:${name}`).digest().subarray(0, 8);
const TAGS = {
  whirlpool: tag("Whirlpool"), pool_state: tag("PoolState"), amm_config: tag("AmmConfig"),
  lb_pair: Buffer.from([33, 11, 49, 98, 181, 101, 177, 13]),
};

function b58encode(buf) {
  let n = BigInt("0x" + (buf.length ? buf.toString("hex") : "0"));
  let out = "";
  while (n > 0n) { out = ALPHABET[Number(n % 58n)] + out; n /= 58n; }
  let zeros = 0;
  while (zeros < buf.length && buf[zeros] === 0) zeros++;
  return "1".repeat(zeros) + out;
}

const ok = (fee) => (fee !== null && fee > 0 && fee <= MAX_FEE ? fee : null);
const hasTag = (data, t) => data.length >= 8 && data.subarray(0, 8).equals(t);

function orcaFee(data) {
  if (data.length !== ORCA_LEN || !hasTag(data, TAGS.whirlpool)) return null;
  return ok(data.readUInt16LE(45) / 1e6);
}
function dlmmFee(data) {
  if (data.length < 88 || !hasTag(data, TAGS.lb_pair)) return null;
  const baseFactor = data.readUInt16LE(8), power = data[34], binStep = data.readUInt16LE(80);
  if (power > 3) return null;
  return ok((baseFactor * binStep * 10 * 10 ** power) / 1e9);
}
function raydiumConfigKey(data) {
  if (data.length < 41 || !hasTag(data, TAGS.pool_state)) return null;
  return b58encode(data.subarray(9, 41));
}
function raydiumFee(cfg) {
  if (cfg.length !== RAY_CONFIG_LEN || !hasTag(cfg, TAGS.amm_config)) return null;
  return ok(cfg.readUInt32LE(47) / 1e6);
}

async function getAccounts(addresses) {
  const url = (process.env.SOLANA_RPC_URL || "").trim() || DEFAULT_RPC;
  const res = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [addresses, { encoding: "base64", commitment: "confirmed" }] }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error("rpc " + res.status);
  const body = await res.json();
  if (body.error) throw new Error("rpc error");
  const out = {};
  addresses.forEach((a, i) => {
    const acc = body.result.value[i];
    if (acc && acc.data) out[a] = { owner: acc.owner, data: Buffer.from(acc.data[0], "base64") };
  });
  return out;
}

/** Returns { fee, via } or null. Never throws: a Solana hiccup just means the fee stays unknown. */
async function readFee(address, accountsFn = getAccounts) {
  try {
    const first = (await accountsFn([address]))[address];
    if (!first) return null;
    if (first.owner === ORCA) { const f = orcaFee(first.data); return f ? { fee: f, via: "Orca Whirlpool" } : null; }
    if (first.owner === METEORA_DLMM) { const f = dlmmFee(first.data); return f ? { fee: f, via: "Meteora DLMM" } : null; }
    if (first.owner === RAYDIUM_CLMM) {
      const key = raydiumConfigKey(first.data);
      if (!key) return null;
      const cfg = (await accountsFn([key]))[key];
      if (!cfg || cfg.owner !== RAYDIUM_CLMM) return null;
      const f = raydiumFee(cfg.data);
      return f ? { fee: f, via: "Raydium CLMM" } : null;
    }
    return null;
  } catch (e) {
    return null;
  }
}

module.exports = { readFee, orcaFee, dlmmFee, raydiumFee, raydiumConfigKey, b58encode, TAGS, ORCA, RAYDIUM_CLMM, METEORA_DLMM, ORCA_LEN, RAY_CONFIG_LEN };
