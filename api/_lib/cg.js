// Small CoinGecko Pro API helper. The key comes from the server's environment and never leaves it.
const BASE = "https://pro-api.coingecko.com/api/v3";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function cg(path, params = {}) {
  const key = (process.env.COINGECKO_API_KEY || "").trim();
  if (!key) throw httpError(500, "The server has no CoinGecko key set.");
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { "x-cg-pro-api-key": key, accept: "application/json" }, signal: AbortSignal.timeout(7000) });
    } catch (e) {
      if (attempt < 2) { await sleep(300 * (attempt + 1)); continue; }
      throw httpError(502, "CoinGecko did not answer in time.");
    }
    if (res.ok) return res.json();
    if ([408, 425, 429, 500, 502, 503, 504].includes(res.status) && attempt < 2) { await sleep(400 * (attempt + 1)); continue; }
    if (res.status === 404) throw httpError(404, "CoinGecko has no data for that pool.");
    throw httpError(502, `CoinGecko returned an error (${res.status}).`);
  }
}

module.exports = { cg, httpError };
