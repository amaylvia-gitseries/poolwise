/* Poolwise: pick a pool and an amount, see what providing liquidity would have done. */
(function () {
  "use strict";
  var P = window.LPMath, LC = window.LineChart;
  /* Plain constant-product pools. Everything else (price-range pools and other designs) gets a warning. */
  var SIMPLE = /^(raydium|raydium-cp|pumpswap)$/i;
  var state = { pools: [], idx: 0, amount: 1000, days: 30, want: 30, feeOverride: null, chart: null, query: "" };

  function $(s, c) { return (c || document).querySelector(s); }
  function el(n, cls, text) { var e = document.createElement(n); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function money(v, forceCents) {
    var a = Math.abs(v), dec = forceCents || a < 100 ? 2 : 0;
    return "$" + a.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function signed(v) { var r = Math.round(Math.abs(v) * 100) / 100; return (v < 0 && r > 0 ? "−" : "+") + money(v); }
  function pct(frac) { return Number((frac * 100).toPrecision(2)) + "%"; }
  function compact(v) { return v >= 1e9 ? "$" + (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + Math.round(v); }
  function dexName(id) { id = String(id || "unknown").replace(/-/g, " "); return id.charAt(0).toUpperCase() + id.slice(1); }
  function label(p) { return p.name + " · " + dexName(p.dex) + " · " + compact(p.tvl) + " liquidity"; }
  function cls(v) { return v >= 0 ? "gain" : "loss"; }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  var INFO = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="6.2" r="1" fill="currentColor"/></svg>';

  function feeFor(p) { return p.fee != null ? p.fee : state.feeOverride; }
  function sim(p, days) { return P.simulate({ pb: p.pb, pq: p.pq, v: p.v, fee: feeFor(p), tvl: p.tvl }, days, state.amount); }

  function fillSelect() {
    var sel = $("#pool"), q = state.query.trim().toLowerCase(), keep = state.idx;
    sel.innerHTML = ""; var shown = 0;
    state.pools.forEach(function (p, i) {
      if (q && (p.name + " " + p.dex).toLowerCase().indexOf(q) < 0) return;
      var o = el("option", null, label(p)); o.value = i; sel.appendChild(o); shown++;
    });
    if (!shown) { var o = el("option", null, "No pools match"); o.value = ""; sel.appendChild(o); return; }
    var has = Array.prototype.some.call(sel.options, function (o) { return +o.value === keep; });
    sel.value = has ? keep : sel.options[0].value; state.idx = +sel.value;
  }

  function syncPeriods() {
    var p = state.pools[state.idx], avail = p.pb.length - 1;
    Array.prototype.forEach.call(document.querySelectorAll("#period input"), function (r) { r.disabled = +r.value > avail; });
    var ok = [state.want, 90, 30, 7].filter(function (d, i) { return i === 0 ? d <= avail : d <= avail && d <= state.want; })[0];
    state.days = ok || 0;
    Array.prototype.forEach.call(document.querySelectorAll("#period input"), function (r) { r.checked = +r.value === state.days; });
  }

  function render() {
    var p = state.pools[state.idx]; if (!p) return;
    syncPeriods();
    $("#feefix").hidden = p.fee != null;
    var notes = $("#notes"); notes.innerHTML = "";
    function note(text, warn) { var n = el("p", "note" + (warn ? " warn" : "")); n.innerHTML = INFO; n.appendChild(el("span", null, text)); notes.appendChild(n); }

    if (!state.days) { $("#result-body").hidden = true; $("#too-short").hidden = false; renderRanking(); return; }
    $("#result-body").hidden = false; $("#too-short").hidden = true;

    var r = sim(p, state.days), D = state.amount, fee = feeFor(p), hasFee = fee != null, d = state.days;
    var big = $("#rs-big"), name = p.name;
    if (hasFee) {
      $("#rs-kicker").textContent = "Providing liquidity versus just holding, last " + d + " days";
      big.textContent = signed(r.netVsHold); big.className = "big " + cls(r.netVsHold);
      var ahead = r.netVsHold >= 0;
      $("#rs-text").textContent = "Putting " + money(D) + " into " + name + " " + d + " days ago would have ended " + money(Math.abs(r.netVsHold)) +
        (ahead ? " ahead of" : " behind") + " just holding the two tokens. Your position would be worth " + money(r.lpEnd) + " including fees, against " + money(r.holdEnd) + " if you had held.";
      $("#f-fees-l").textContent = "Fees you would have earned";
      $("#f-lp-l").textContent = "Your position would be worth";
      $("#f-fees").textContent = signed(r.fees); $("#f-fees").className = "gain-text";
      $("#f-apr-text").textContent = "This pool charges " + pct(fee) + " per trade. To exactly match holding it would have needed " + pct(r.breakEvenFee) + ". Fees alone work out to about " + Math.round(r.feeApr * 100) + "% a year at this pace.";
    } else {
      $("#rs-kicker").textContent = "What price moves would have cost you, last " + d + " days";
      big.textContent = signed(r.priceEffect); big.className = "big " + (r.priceEffect < -0.005 ? "loss" : "gain");
      $("#rs-text").textContent = "Putting " + money(D) + " into " + name + " " + d + " days ago, price moves alone would have left you " + money(Math.abs(r.priceEffect)) +
        " behind just holding. Trading fees would have offset some of that. This pool’s fee is not published, so enter it above to see the full result.";
      $("#f-fees-l").textContent = "Fees (enter the fee above)";
      $("#f-lp-l").textContent = "Your position would be worth, before fees";
      $("#f-fees").textContent = "?"; $("#f-fees").className = "";
      $("#f-apr-text").textContent = "For fees to just match holding, this pool would have needed a fee of at least " + pct(r.breakEvenFee) + " on every trade.";
    }
    $("#f-price").textContent = signed(r.priceEffect); $("#f-price").className = r.priceEffect >= 0 ? "gain-text" : "loss-text";
    $("#f-lp").textContent = money(r.lpEnd); $("#f-hold").textContent = money(r.holdEnd);

    if (!state.chart) state.chart = LC.create($("#chart"));
    var n1 = hasFee ? "In the pool, with fees" : "In the pool, before fees";
    $("#lg1").textContent = n1;
    state.chart.update({
      label: "Value of " + money(D) + " in " + name + " " + (hasFee ? "with fees" : "before fees") + ", against just holding, over " + d + " days.",
      series: [
        { name: n1, short: "In the pool", slot: 1, values: r.series.map(function (s) { return hasFee ? s.lpWithFees : s.lp; }) },
        { name: "Just holding", short: "Just holding", slot: 2, values: r.series.map(function (s) { return s.hold; }) }
      ]
    });

    if (!hasFee) note("Fees are left out until you enter this pool’s fee.", true);
    if (!SIMPLE.test(p.dex)) note("Most Solana pools let people choose a price range, and this one may work that way. The numbers here assume your money is spread across all prices, so real results can differ a lot.", true);
    note("This is an estimate from daily data. Fees assume the pool held about " + compact(p.tvl) + ", as it does today. Past results do not predict future ones.");
    var links = $("#pool-links"); links.innerHTML = "";
    [["View on GeckoTerminal", "https://www.geckoterminal.com/solana/pools/" + p.address], ["View on Solscan", "https://solscan.io/account/" + p.address]].forEach(function (l, i) {
      if (i) links.appendChild(document.createTextNode("  ·  "));
      var a = el("a", null, l[0]); a.href = l[1]; a.rel = "noopener"; links.appendChild(a);
    });
    renderRanking();
  }

  function renderRanking() {
    var host = $("#rank"); host.innerHTML = "";
    var days = state.days || 30, rows = [];
    state.pools.forEach(function (p, i) {
      if (p.pb.length - 1 < days) return;
      var s = P.simulate({ pb: p.pb, pq: p.pq, v: p.v, fee: null, tvl: p.tvl }, days, state.amount);
      if (s) rows.push({ i: i, p: p, s: s });
    });
    if (!rows.length) { host.appendChild(el("p", "empty muted", "Not enough pool history for this period yet.")); return; }
    var mid = median(rows.map(function (r) { return r.s.breakEvenFee; }));
    host.appendChild(el("p", "rank-stat", "Over the last " + days + " days with " + money(state.amount) + ", the middle pool would have needed fees of at least " + pct(mid) + " on every trade just to match holding."));
    rows.sort(function (a, b) { return a.s.breakEvenFee - b.s.breakEvenFee; });
    var cols = el("div", "rank-cols");
    function table(title, list) {
      var wrap = el("div"); wrap.appendChild(el("h3", null, title));
      var sc = el("div", "table-scroll"), t = el("table"), th = el("thead"), hr = el("tr");
      ["Pool", "Price moves", "Fee needed", "Its fee"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
      th.appendChild(hr); t.appendChild(th);
      var tb = el("tbody");
      list.forEach(function (r) {
        var tr = el("tr"), td = el("td"), b = el("button", null, r.p.name); b.type = "button";
        b.title = "Try this pool"; b.addEventListener("click", function () { state.idx = r.i; state.query = ""; $("#filter").value = ""; state.feeOverride = null; $("#fee").value = ""; fillSelect(); state.idx = r.i; $("#pool").value = r.i; render(); window.scrollTo({ top: 0, behavior: "smooth" }); });
        td.appendChild(b); tr.appendChild(td);
        tr.appendChild(el("td", r.s.priceEffect >= -0.005 ? "" : "loss-text", signed(r.s.priceEffect)));
        tr.appendChild(el("td", null, pct(r.s.breakEvenFee)));
        tr.appendChild(el("td", "muted", r.p.fee != null ? pct(r.p.fee) : "not published"));
        tb.appendChild(tr);
      });
      t.appendChild(tb); sc.appendChild(t); wrap.appendChild(sc); return wrap;
    }
    var n = Math.min(5, Math.floor(rows.length / 2) || 1);
    cols.appendChild(table("Easiest to beat holding", rows.slice(0, n)));
    cols.appendChild(table("Hardest to beat holding", rows.slice(-n).reverse()));
    host.appendChild(cols);
    var complex = rows.filter(function (r) { return !SIMPLE.test(r.p.dex); }).length;
    if (complex > rows.length / 2) host.appendChild(el("p", "muted", "Most of these pools let people choose a price range, so treat this table as a rough guide."));
  }

  function init(data) {
    state.pools = (data.pools || []).filter(function (p) { return p.pb && p.pb.length > 7; });
    var asof = $("#asof");
    if (asof && data.generated_at) asof.textContent = "Pool data from " + new Date(data.generated_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) + ".";
    if (!state.pools.length) { $("#app").hidden = true; $("#nodata").hidden = false; return; }
    $("#nodata").hidden = true; $("#app").hidden = false;
    fillSelect(); render();
    $("#filter").addEventListener("input", function (e) { state.query = e.target.value; fillSelect(); state.feeOverride = null; $("#fee").value = ""; render(); });
    $("#pool").addEventListener("change", function (e) { if (e.target.value === "") return; state.idx = +e.target.value; state.feeOverride = null; $("#fee").value = ""; render(); });
    $("#amount").addEventListener("input", function (e) {
      var v = parseFloat(String(e.target.value).replace(/,/g, ""));
      if (isFinite(v) && v >= 10 && v <= 1e7) { state.amount = v; $("#amount-err").hidden = true; render(); } else { $("#amount-err").hidden = false; }
    });
    document.querySelectorAll("#period input").forEach(function (r) { r.addEventListener("change", function () { state.want = state.days = +r.value; render(); }); });
    $("#fee").addEventListener("input", function (e) {
      var v = parseFloat(e.target.value);
      state.feeOverride = isFinite(v) && v > 0 && v < 10 ? v / 100 : null; render();
    });
  }

  fetch("data/pools.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init).catch(function () { $("#app").hidden = true; $("#nodata").hidden = false; });
})();
