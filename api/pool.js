const { buildPool } = require("./_lib/pool");

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  try {
    const address = String((req.query && req.query.address) || "").trim();
    const pool = await buildPool(address, req.query && req.query.days);
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=3600");
    res.status(200).json(pool);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status ? e.message : "Something went wrong on the server." });
  }
};
