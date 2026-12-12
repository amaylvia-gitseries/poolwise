// Builds one pool record (same shape as an entry in docs/data/pools.json) from live CoinGecko + Solana data.
const { cg, httpError } = require("./cg");
const { readFee } = require("./chain");

const DAY = 86400, NET = "/onchain/networks/solana", MAX_TVL = 2e9;
const sig = (x, n = 8) => Number(x.toPrecision(n));
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function parseCandles(resp) {
  const list = (((resp || {}).data || {}).attributes || {}).ohlcv_list || [];
  const m = new Map();
  for (const c of list) if (c && c[4] !== null && c[4] !== undefined) m.set(Number(c[0]), [Number(c[4]), Number(c[5])]);
  return m;
}

function aligned(base, quote) {
  const stamps = [...base.keys()].filter((t) => quote.has(t)).sort((a, b) => a - b);
  if (stamps.length < 8) return null;
  const t0 = stamps[0], t1 = stamps[stamps.length - 1];
  const pb = [], pq = [], vol = [];
  let lb = null, lq = null;
  for (let t = t0; t <= t1; t += DAY) {
    if (base.has(t)) lb = base.get(t)[0];
    if (quote.has(t)) lq = quote.get(t)[0];
    if (lb === null || lq === null || lb <= 0 || lq <= 0) return null;
    pb.push(sig(lb)); pq.push(sig(lq));
    vol.push(base.has(t) ? Math.round(base.get(t)[1] * 100) / 100 : 0);
  }
  return { t0, pb, pq, vol };
}

const tokenAddr = (rel) => {
  const id = ((rel || {}).data || {}).id || "";
  return id.includes("_") ? id.split("_").slice(1).join("_") : null;
};

async function buildPool(address, days = 100) {
  if (!ADDRESS.test(address || "")) throw httpError(400, "That does not look like a Solana pool address.");
  days = Math.max(10, Math.min(100, Number(days) || 100));
  const detail = ((await cg(`${NET}/pools/${address}`)).data) || {};
  const at = detail.attributes || {};
  if (!at.address) throw httpError(404, "CoinGecko has no data for that pool.");
  const tvl = Number(at.reserve_in_usd || 0);
  if (!(tvl > 0)) throw httpError(422, "This pool has no measurable liquidity.");
  if (tvl > MAX_TVL) throw httpError(422, "This pool's size looks wrong in the data, so it is left out.");

  const q = (token, currency, limit = days) => cg(`${NET}/pools/${address}/ohlcv/day`, { aggregate: 1, limit, currency, token, include_empty_intervals: "true" });
  const [baseR, quoteR, refR, chain] = await Promise.all([q("base", "usd"), q("quote", "usd"), q("base", "token", 12), readFee(address)]);
  const merged = aligned(parseCandles(baseR), parseCandles(quoteR));
  if (!merged) throw httpError(422, "This pool is too new, or its price history has gaps, so it cannot be replayed.");
  const { t0, pb, pq, vol } = merged;

  // The two USD prices must agree with CoinGecko's own token-priced series, or the pool is left out.
  let worst = 0, seen = 0;
  for (const [t, [close]] of parseCandles(refR)) {
    const k = Math.floor((t - t0) / DAY);
    if (k >= 0 && k < pb.length && close > 0) { seen++; worst = Math.max(worst, Math.abs(pb[k] / pq[k] / close - 1)); }
  }
  if (seen && worst >= 0.05) throw httpError(422, "This pool's prices do not match CoinGecko's own series, so it is left out.");

  // Fee order of trust: CoinGecko's own field, then the pool's Solana account, then a "0.04%" tail in the pool name.
  let fee = null, feeSource = null, feeVia = null;
  const valid = (f) => Number.isFinite(f) && f > 0 && f < 0.1;
  const rawFee = at.pool_fee_percentage;
  const cgFee = rawFee === null || rawFee === undefined || rawFee === "" ? NaN : Number(rawFee) / 100;
  const nameMatch = /(\d+(?:\.\d+)?)\s*%\s*$/.exec(at.name || "");
  const nameFee = nameMatch ? Number(nameMatch[1]) / 100 : NaN;
  if (valid(cgFee)) { fee = cgFee; feeSource = "pool"; }
  else if (chain && valid(chain.fee)) { fee = chain.fee; feeSource = "chain"; feeVia = chain.via; }
  else if (valid(nameFee)) { fee = nameFee; feeSource = "name"; }

  const rel = detail.relationships || {};
  return {
    address: at.address, name: at.name, dex: ((rel.dex || {}).data || {}).id || "unknown",
    fee, fee_source: feeSource, ...(feeVia ? { fee_via: feeVia } : {}),
    tvl: Math.round(tvl * 100) / 100,
    vol24: Math.round(Number((at.volume_usd || {}).h24 || 0) * 100) / 100,
    created: at.pool_created_at || null,
    base: tokenAddr(rel.base_token), quote: tokenAddr(rel.quote_token),
    d0: t0, pb, pq, v: vol, fetched_at: new Date().toISOString(),
  };
}

module.exports = { buildPool, parseCandles, aligned, ADDRESS };
