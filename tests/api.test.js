// Checks the live API with fake CoinGecko and Solana answers. Run: node tests/api.test.js
const assert = require("assert");
const chain = require("../api/_lib/chain");
const { buildPool } = require("../api/_lib/pool");
const poolHandler = require("../api/pool");
const searchHandler = require("../api/search");
const healthHandler = require("../api/health");

const KEY = "SECRETKEY-DO-NOT-LEAK-123";
process.env.COINGECKO_API_KEY = KEY;
delete process.env.SOLANA_RPC_URL;

// ---------- fee decoders (same cases as tests/chain_fees_test.py) ----------
assert.strictEqual(chain.b58encode(Buffer.alloc(32)), "1".repeat(32));
const raw = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1));
let n = 0n; for (const ch of chain.b58encode(raw)) n = n * 58n + BigInt("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".indexOf(ch));
assert.strictEqual(n.toString(16).padStart(64, "0"), raw.toString("hex"));
const crypto = require("crypto");
assert.ok(chain.TAGS.lb_pair.equals(crypto.createHash("sha256").update("account:LbPair").digest().subarray(0, 8)));

const orcaAcct = (rate) => { const d = Buffer.alloc(chain.ORCA_LEN); chain.TAGS.whirlpool.copy(d); d.writeUInt16LE(rate, 45); return d; };
const dlmmAcct = (bf, bs, p = 0) => { const d = Buffer.alloc(904); chain.TAGS.lb_pair.copy(d); d.writeUInt16LE(bf, 8); d[34] = p; d.writeUInt16LE(bs, 80); return d; };
const rayPool = (key) => { const d = Buffer.alloc(1544); chain.TAGS.pool_state.copy(d); key.copy(d, 9); return d; };
const rayCfg = (rate) => { const d = Buffer.alloc(chain.RAY_CONFIG_LEN); chain.TAGS.amm_config.copy(d); d.writeUInt32LE(rate, 47); return d; };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} vs ${b}`);

near(chain.orcaFee(orcaAcct(400)), 0.0004);
near(chain.orcaFee(orcaAcct(3000)), 0.003);
assert.strictEqual(chain.orcaFee(orcaAcct(0)), null);
assert.strictEqual(chain.orcaFee(orcaAcct(400).subarray(0, 652)), null);
const badTag = orcaAcct(400); badTag[0] ^= 1;
assert.strictEqual(chain.orcaFee(badTag), null);
near(chain.dlmmFee(dlmmAcct(10000, 10)), 0.001);
near(chain.dlmmFee(dlmmAcct(2500, 20)), 0.0005);
assert.strictEqual(chain.dlmmFee(dlmmAcct(10000, 10, 9)), null);
near(chain.raydiumFee(rayCfg(2500)), 0.0025);
assert.strictEqual(chain.raydiumFee(rayCfg(2500).subarray(0, 116)), null);

(async () => {
  const cfgKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 10)); const cfgAddr = chain.b58encode(cfgKey);
  const OTHER = "11111111111111111111111111111111";
  const fake = { ORCAPOOL: [chain.ORCA, orcaAcct(400)], DLMMPOOL: [chain.METEORA_DLMM, dlmmAcct(10000, 10)], RAYPOOL: [chain.RAYDIUM_CLMM, rayPool(cfgKey)], OTHERPOOL: [OTHER, Buffer.alloc(100)], [cfgAddr]: [chain.RAYDIUM_CLMM, rayCfg(500)] };
  const fn = async (addrs) => Object.fromEntries(addrs.filter((a) => fake[a]).map((a) => [a, { owner: fake[a][0], data: fake[a][1] }]));
  let r = await chain.readFee("ORCAPOOL", fn); assert.deepStrictEqual(r, { fee: 0.0004, via: "Orca Whirlpool" });
  r = await chain.readFee("DLMMPOOL", fn); assert.strictEqual(r.via, "Meteora DLMM"); near(r.fee, 0.001);
  r = await chain.readFee("RAYPOOL", fn); assert.strictEqual(r.via, "Raydium CLMM"); near(r.fee, 0.0005);
  assert.strictEqual(await chain.readFee("OTHERPOOL", fn), null);
  assert.strictEqual(await chain.readFee("MISSING", fn), null);
  assert.strictEqual(await chain.readFee("ORCAPOOL", async () => { throw new Error("rpc down"); }), null);   // a Solana outage is not an error

  // ---------- fake CoinGecko + Solana over global.fetch ----------
  const ADDR = "HJPjoWUrhoZzkNfRpHuieeFk9WcZWjwy6PBjZ81ngndJ";
  const DAY = 86400, T_NEWEST = Math.floor(Date.now() / 1000 / DAY) * DAY;
  let mode = {}, seenKeys = [], calls = [];
  const candles = (days, f, total, vol = 1000) => ({ data: { attributes: { ohlcv_list: Array.from({ length: days }, (_, i) => [T_NEWEST - i * DAY, 0, 0, 0, f(total - 1 - i), vol]) } } });
  global.fetch = async (url, opts = {}) => {
    const u = new URL(String(url)); calls.push(u.pathname + u.search);
    if (u.hostname === "pro-api.coingecko.com") {
      seenKeys.push((opts.headers || {})["x-cg-pro-api-key"]);
      if (mode.cgStatus) return new Response(JSON.stringify({ error: "boom " + KEY }), { status: mode.cgStatus });
      if (u.pathname.endsWith("/ohlcv/day")) {
        const days = Math.min(Number(u.searchParams.get("limit")), mode.days || 100);
        const tok = u.searchParams.get("token"), cur = u.searchParams.get("currency");
        const base = (i) => 100 + i, quote = () => 1;
        const f = cur === "token" ? (i) => (base(i) / quote()) * (mode.mismatch ? 1.2 : 1) : tok === "base" ? base : quote;
        return Response.json(candles(days, f, mode.days || 100));
      }
      if (u.pathname.includes("/onchain/networks/solana/pools/")) {
        if (mode.notFound) return new Response("{}", { status: 404 });
        return Response.json({ data: { attributes: { address: ADDR, name: mode.name ?? "SOL / USDC 0.04%", reserve_in_usd: mode.tvl ?? "8000000.5", volume_usd: { h24: "5000000" }, pool_fee_percentage: mode.cgFee ?? null, pool_created_at: "2024-01-01T00:00:00Z" },
          relationships: { dex: { data: { id: "orca" } }, base_token: { data: { id: "solana_So11111111111111111111111111111111111111112" } }, quote_token: { data: { id: "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" } } } } });
      }
      if (u.pathname === "/api/v3/onchain/search/pools") return Response.json({ data: [
        { attributes: { address: ADDR, name: "SOL / USDC 0.04%", reserve_in_usd: "8000000", volume_usd: { h24: "5000000" } }, relationships: { dex: { data: { id: "orca" } } } },
        { attributes: { address: "x", name: "dead pool", reserve_in_usd: "0", volume_usd: { h24: "0" } }, relationships: {} }] });
    }
    if (u.hostname === "api.mainnet-beta.solana.com") {
      if (mode.rpcDown) throw new Error("network down");
      const body = JSON.parse(opts.body);
      return Response.json({ result: { value: body.params[0].map(() => ({ owner: chain.ORCA, data: [orcaAcct(400).toString("base64"), "base64"] })) } });
    }
    throw new Error("unexpected fetch " + u.hostname);
  };
  const run = async (m) => { mode = m; seenKeys = []; calls = []; try { return await buildPool(ADDR, 100); } catch (e) { return e; } };

  // success: chain fee is used, record has the same shape as pools.json
  let p = await run({});
  assert.ok(!(p instanceof Error), p.message);
  assert.strictEqual(p.address, ADDR); assert.strictEqual(p.dex, "orca");
  near(p.fee, 0.0004); assert.strictEqual(p.fee_source, "chain"); assert.strictEqual(p.fee_via, "Orca Whirlpool");
  assert.strictEqual(p.pb.length, 100); assert.strictEqual(p.pq.length, 100); assert.strictEqual(p.v.length, 100);
  assert.strictEqual(p.d0, T_NEWEST - 99 * DAY);
  assert.strictEqual(p.base, "So11111111111111111111111111111111111111112");
  assert.strictEqual(p.tvl, 8000000.5);
  assert.ok(seenKeys.length >= 4 && seenKeys.every((k) => k === KEY), "key is sent as a header on every CoinGecko call");
  assert.ok(calls.every((c) => !c.includes(KEY)), "key is never put in a URL");

  // CoinGecko's own fee wins when it has one (given in percent)
  p = await run({ cgFee: 0.25 }); near(p.fee, 0.0025); assert.strictEqual(p.fee_source, "pool");

  // Solana RPC down: the fee is just unknown, nothing fails
  p = await run({ rpcDown: true, name: "SOL / USDC" }); assert.ok(!(p instanceof Error)); assert.strictEqual(p.fee, null); assert.strictEqual(p.fee_source, null);
  // ...and when the name carries a fee, that is the last resort
  p = await run({ rpcDown: true }); near(p.fee, 0.0004); assert.strictEqual(p.fee_source, "name");
  // the price check only needs the last 12 days from CoinGecko
  p = await run({}); assert.ok(calls.some((c) => c.includes("currency=token") && c.includes("limit=12")));

  // bad inputs and bad data
  let e = await run({ days: 5 }); assert.ok(e instanceof Error && e.status === 422, "short history is 422");
  e = await run({ mismatch: true }); assert.ok(e instanceof Error && e.status === 422, "price mismatch is 422");
  e = await run({ tvl: "9000000000" }); assert.ok(e instanceof Error && e.status === 422, "absurd size is 422");
  e = await run({ notFound: true }); assert.ok(e instanceof Error && e.status === 404, "unknown pool is 404");
  mode = {}; await assert.rejects(() => buildPool("not an address!"), (er) => er.status === 400);
  await assert.rejects(() => buildPool("../../etc/passwd"), (er) => er.status === 400);

  // ---------- HTTP handlers ----------
  const mkRes = () => { const r = { headers: {}, code: 0, body: null, setHeader(k, v) { r.headers[k] = v; }, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
  let res = mkRes(); mode = {}; await poolHandler({ query: { address: ADDR } }, res);
  assert.strictEqual(res.code, 200); assert.match(res.headers["Cache-Control"], /s-maxage=900/); assert.strictEqual(res.headers["Access-Control-Allow-Origin"], "*");
  res = mkRes(); await poolHandler({ query: { address: "bad" } }, res); assert.strictEqual(res.code, 400);
  res = mkRes(); mode = { cgStatus: 500 }; await poolHandler({ query: { address: ADDR } }, res);
  assert.strictEqual(res.code, 502); assert.ok(!JSON.stringify(res.body).includes(KEY), "errors never echo the key");
  res = mkRes(); mode = {}; delete process.env.COINGECKO_API_KEY; await poolHandler({ query: { address: ADDR } }, res);
  assert.strictEqual(res.code, 500); assert.ok(!JSON.stringify(res.body).includes(KEY));
  res = mkRes(); healthHandler({}, res); assert.deepStrictEqual(res.body, { ok: true, live: false });
  process.env.COINGECKO_API_KEY = KEY;
  res = mkRes(); healthHandler({}, res); assert.deepStrictEqual(res.body, { ok: true, live: true });

  mode = {}; res = mkRes(); await searchHandler({ query: { q: "sol usdc" } }, res);
  assert.strictEqual(res.code, 200); assert.strictEqual(res.body.pools.length, 1, "pools with no liquidity are dropped");
  assert.strictEqual(res.body.pools[0].address, ADDR); assert.strictEqual(res.body.pools[0].dex, "orca");
  res = mkRes(); await searchHandler({ query: { q: "s" } }, res); assert.strictEqual(res.code, 400);
  calls = []; res = mkRes(); await searchHandler({ query: { q: "x".repeat(500) } }, res);
  assert.ok(calls.every((c) => decodeURIComponent(c).split("query=")[1].split("&")[0].length <= 60), "query is capped");

  console.log("All API tests passed.");
})().catch((e) => { console.error(e); process.exit(1); });
