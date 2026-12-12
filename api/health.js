module.exports = (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({ ok: true, live: Boolean((process.env.COINGECKO_API_KEY || "").trim()) });
};
