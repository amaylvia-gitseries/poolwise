const { cg, httpError } = require("./_lib/cg");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    const q = String((req.query && req.query.q) || "").trim().slice(0, 60);
    if (q.length < 2) throw httpError(400, "Type at least 2 characters.");
    const r = await cg("/onchain/search/pools", { query: q, network: "solana", include: "dex", page: 1 });
    const pools = (r.data || []).map((p) => {
      const a = p.attributes || {};
      return { address: a.address, name: a.name, dex: (((p.relationships || {}).dex || {}).data || {}).id || "unknown",
               tvl: Number(a.reserve_in_usd || 0), vol24: Number((a.volume_usd || {}).h24 || 0) };
    }).filter((p) => p.address && p.tvl > 0).slice(0, 10);
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
    res.status(200).json({ pools });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : "Something went wrong on the server." });
  }
};
