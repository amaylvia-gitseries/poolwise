/* Poolwise: pick a pool and an amount, see what providing liquidity would have done. */
(function () {
  "use strict";
  var P = window.LPMath, LC = window.LineChart;
  /* Plain constant-product pools. Everything else (price-range pools and other designs) gets a warning. */
  var SIMPLE = /^(raydium|raydium-cp|pumpswap)$/i;
  var TIERS = [0.0001, 0.0005, 0.0025, 0.01];   // common pool fee levels, as fractions
  var state = { pools: [], idx: 0, amount: 1000, days: 30, want: 30, feeOverride: null, chart: null, query: "",
    asof: null, live: {}, liveAt: {}, liveFail: {}, inflight: {} };
  /* Live mode: when the site is served with its /api folder (Vercel), pools are refreshed from CoinGecko on demand.
     Without it (GitHub Pages, a plain file server) everything keeps working from the saved snapshot. */
  var api = { live: false, base: String(window.POOLWISE_API || "").replace(/\/+$/, "") };
  var FRESH_MS = 10 * 60 * 1000, RETRY_MS = 60 * 1000;
  var ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

  function $(s, c) { return (c || document).querySelector(s); }
  function el(n, cls, text) { var e = document.createElement(n); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function money(v, forceCents) {
    var a = Math.abs(v), dec = forceCents || a < 100 ? 2 : 0;
    return "$" + a.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function signed(v) { var r = Math.round(Math.abs(v) * 100) / 100; if (r === 0) return "$0.00"; return (v < 0 ? "\u2212" : "+") + money(v); }
  function pct(frac) {
    var v = frac * 100;
    if (!(v > 0)) return "0%";
    if (v < 0.001) return "<0.001%";
    var t = v.toFixed(v >= 10 ? 0 : v >= 1 ? 1 : v >= 0.1 ? 2 : 3);
    return (t.indexOf(".") >= 0 ? t.replace(/\.?0+$/, "") : t) + "%";
  }
  function compact(v) { return v >= 1e9 ? "$" + (v / 1e9).toFixed(1) + "B" : v >= 1e6 ? "$" + (v / 1e6).toFixed(1) + "M" : v >= 1e3 ? "$" + Math.round(v / 1e3) + "K" : "$" + Math.round(v); }
  function dexName(id) { id = String(id || "unknown").replace(/-/g, " "); return id.charAt(0).toUpperCase() + id.slice(1); }
  function label(p) { return p.name + " · " + dexName(p.dex) + " · " + compact(p.tvl) + (p.extra ? " · searched" : ""); }
  function cls(v) { return v >= 0 ? "gain" : "loss"; }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); var m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
  var INFO = '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><circle cx="10" cy="6.2" r="1" fill="currentColor"/></svg>';

  function cur() { var b = state.pools[state.idx]; return b ? (state.live[b.address] || b) : null; }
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
    var p = cur(), avail = p.pb.length - 1;
    Array.prototype.forEach.call(document.querySelectorAll("#period input"), function (r) { r.disabled = +r.value > avail; });
    var ok = [state.want, 90, 30, 7].filter(function (d, i) { return i === 0 ? d <= avail : d <= avail && d <= state.want; })[0];
    state.days = ok || 0;
    Array.prototype.forEach.call(document.querySelectorAll("#period input"), function (r) { r.checked = +r.value === state.days; });
  }

  function render() { renderBody(); maybeRefresh(); setStatus(); }

  function renderBody() {
    var p = cur(); if (!p) return;
    syncPeriods();
    $("#feefix").hidden = p.fee != null;
    var notes = $("#notes"); notes.innerHTML = "";
    function note(text, warn) { var n = el("p", "note" + (warn ? " warn" : "")); n.innerHTML = INFO; n.appendChild(el("span", null, text)); notes.appendChild(n); }

    if (!state.days) { $("#result-body").hidden = true; $("#chart-card").hidden = true; $("#too-short").hidden = false; renderRanking(); return; }
    $("#result-body").hidden = false; $("#chart-card").hidden = false; $("#too-short").hidden = true;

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
      var txt = (p.fee != null ? "This pool charges " + pct(fee) + " per trade. To" : "At a " + pct(fee) + " fee, to") + " exactly match holding it would have needed " + pct(r.breakEvenFee) + ".";
      if (SIMPLE.test(p.dex)) txt += " Fees alone work out to about " + Math.round(r.feeApr * 100) + "% a year at this pace.";
      $("#f-apr-text").textContent = txt;
    } else {
      $("#rs-kicker").textContent = "What price moves would have cost you, last " + d + " days";
      big.textContent = signed(r.priceEffect); big.className = "big " + (r.priceEffect < -0.005 ? "loss" : "gain");
      $("#rs-text").textContent = "Putting " + money(D) + " into " + name + " " + d + " days ago, price moves alone would have left you " + money(Math.abs(r.priceEffect)) +
        " behind just holding. Trading fees would have offset some of that. This pool’s fee is not published: pick a fee level below, or type the real one in the Pool fee box, to see the full result.";
      $("#f-fees-l").textContent = "Fees (pick a fee below)";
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
    if (p.fee_source === "chain") note("This pool’s fee (" + pct(p.fee) + ") was read directly from its account on Solana (" + (p.fee_via || "pool program") + ")." + (p.fee_via === "Meteora DLMM" ? " It is the base fee. This kind of pool can charge more when prices move fast." : ""));
    if (!SIMPLE.test(p.dex)) note("Most Solana pools let people choose a price range, and this one may work that way. These numbers assume your money is spread across all prices, which usually earns less in such pools, so read the fees as a best case.", true);
    note("This is an estimate from daily data. Fees assume the pool held about " + compact(p.tvl) + ", as it does today. Past results do not predict future ones.");
    var scen = $("#fee-scen"); scen.hidden = p.fee != null;
    if (p.fee == null) {
      var row = $("#scen-row"); row.innerHTML = "";
      TIERS.forEach(function (t) {
        var rr = P.simulate({ pb: p.pb, pq: p.pq, v: p.v, fee: t, tvl: p.tvl }, d, D);
        var b = el("button", "chip"); b.type = "button";
        b.setAttribute("aria-pressed", state.feeOverride != null && Math.abs(state.feeOverride - t) < 1e-12 ? "true" : "false");
        b.appendChild(el("span", "chip-fee", "Fee " + pct(t)));
        b.appendChild(el("span", "chip-val " + (rr.netVsHold >= 0 ? "gain-text" : "loss-text"), signed(rr.netVsHold)));
        b.addEventListener("click", function () { state.feeOverride = t; $("#fee").value = String(Number((t * 100).toFixed(4))); render(); });
        row.appendChild(b);
      });
    }
    var links = $("#pool-links"); links.innerHTML = "";
    if (ADDRESS.test(p.address)) [["View on GeckoTerminal", "https://www.geckoterminal.com/solana/pools/" + p.address], ["View on Solscan", "https://solscan.io/account/" + p.address]].forEach(function (l, i) {
      if (i) links.appendChild(document.createTextNode("  ·  "));
      var a = el("a", null, l[0]); a.href = l[1]; a.rel = "noopener"; links.appendChild(a);
    });
    renderRanking();
  }

  function renderRanking() {
    var host = $("#rank"); host.innerHTML = "";
    var days = state.days || 30, rows = [];
    state.pools.forEach(function (p, i) {
      if (p.extra || p.pb.length - 1 < days) return;
      var s = P.simulate({ pb: p.pb, pq: p.pq, v: p.v, fee: null, tvl: p.tvl }, days, state.amount);
      if (s) rows.push({ i: i, p: p, s: s });
    });
    if (!rows.length) { host.appendChild(el("p", "empty muted", "Not enough pool history for this period yet.")); return; }
    function winsAt(t) { return rows.filter(function (r) { return r.s.breakEvenFee <= t; }).length; }
    var known = rows.filter(function (r) { return r.p.fee != null; });
    if (known.length * 2 >= rows.length) {
      var wins = known.filter(function (r) { return r.p.fee >= r.s.breakEvenFee; }).length;
      host.appendChild(el("p", "rank-stat", "Using each pool\u2019s real fee, fees would have beaten holding in " + wins + " of " + known.length + " pools over the last " + days + " days (with " + money(state.amount) + ")."));
      host.appendChild(el("p", "rank-note", "Fee needed is shown for all " + rows.length + " pools; " + (rows.length - known.length) + " have no fee we can read. Pairs that move together, like two dollar coins, are the easiest. Volatile pairs are the hardest."));
    } else {
      host.appendChild(el("p", "rank-stat", "If every pool charged 0.25%, fees would have beaten holding in " + winsAt(0.0025) + " of " + rows.length + " pools over the last " + days + " days (with " + money(state.amount) + ")."));
      host.appendChild(el("p", "rank-note", "At 0.05% it would be " + winsAt(0.0005) + " of " + rows.length + "; at 1%, " + winsAt(0.01) + " of " + rows.length + ". Pairs that move together, like two dollar coins, are the easiest. Volatile pairs are the hardest."));
    }
    rows.sort(function (a, b) { return a.s.breakEvenFee - b.s.breakEvenFee; });
    var anyFee = rows.some(function (r) { return r.p.fee != null; });
    var cols = el("div", "rank-cols");
    function table(title, list) {
      var wrap = el("div"); wrap.appendChild(el("h3", null, title));
      var sc = el("div", "table-scroll"), t = el("table"), th = el("thead"), hr = el("tr");
      (anyFee ? ["Pool", "Price moves", "Fee needed", "Its fee"] : ["Pool", "Price moves", "Fee needed"]).forEach(function (h) { hr.appendChild(el("th", null, h)); });
      th.appendChild(hr); t.appendChild(th);
      var tb = el("tbody");
      list.forEach(function (r) {
        var tr = el("tr"), td = el("td"), b = el("button", null, r.p.name); b.type = "button";
        b.title = "Try this pool"; b.addEventListener("click", function () { state.idx = r.i; state.query = ""; $("#filter").value = ""; state.feeOverride = null; $("#fee").value = ""; fillSelect(); state.idx = r.i; $("#pool").value = r.i; render(); window.scrollTo({ top: 0, behavior: "smooth" }); });
        td.appendChild(b); td.appendChild(el("span", "sub", dexName(r.p.dex) + " \u00b7 " + compact(r.p.tvl))); tr.appendChild(td);
        tr.appendChild(el("td", r.s.priceEffect >= -0.005 ? "" : "loss-text", signed(r.s.priceEffect)));
        tr.appendChild(el("td", null, pct(r.s.breakEvenFee)));
        if (anyFee) tr.appendChild(el("td", "muted", r.p.fee != null ? pct(r.p.fee) : "not published"));
        tb.appendChild(tr);
      });
      t.appendChild(tb); sc.appendChild(t); wrap.appendChild(sc); return wrap;
    }
    var n = Math.min(5, Math.floor(rows.length / 2) || 1);
    cols.appendChild(table("Easiest to beat holding", rows.slice(0, n)));
    cols.appendChild(table("Hardest to beat holding", rows.slice(-n).reverse()));
    host.appendChild(cols);
    if (!anyFee) host.appendChild(el("p", "muted", "CoinGecko does not publish a fee for these pools, so they are compared by the fee they would have needed."));
    var complex = rows.filter(function (r) { return !SIMPLE.test(r.p.dex); }).length;
    if (complex > rows.length / 2) host.appendChild(el("p", "muted", "Most of these pools let people choose a price range. A position spread across all prices usually earns less there, so read these as best cases."));
  }

  /* ---------- live layer ---------- */
  function apiGet(path, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null, timer = null;
    if (ctl) timer = setTimeout(function () { ctl.abort(); }, ms || 20000);
    return fetch((api.base ? api.base + "/" : "") + path, ctl ? { signal: ctl.signal } : undefined).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) throw new Error(body && body.error ? body.error : "The live service had a problem.");
        return body;
      });
    }, function () { throw new Error("Could not reach the live service."); }).then(function (v) { clearTimeout(timer); return v; }, function (e) { clearTimeout(timer); throw e; });
  }
  function clock(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); }
  function dayText(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }); }

  function setStatus() {
    var node = $("#live-status"); if (!node) return;
    var b = state.pools[state.idx], addr = b && b.address, st, text;
    if (!b) { node.hidden = true; return; }
    if (!api.live) { st = "saved"; text = state.asof ? "Saved data · " + dayText(state.asof) : "Saved data"; }
    else if (state.inflight[addr]) { st = "loading"; text = "Updating from CoinGecko…"; }
    else if (state.live[addr]) { st = "live"; text = "Live from CoinGecko · " + clock(state.live[addr].fetched_at); }
    else if (state.liveFail[addr]) { st = "off"; text = "Live update unavailable · saved data" + (state.asof ? " from " + dayText(state.asof) : ""); }
    else { st = "loading"; text = "Updating from CoinGecko…"; }
    node.hidden = false; node.dataset.state = st; node.lastChild.textContent = text;
  }

  /* Keep what the saved snapshot knew if the live read could not find a fee. */
  function mergeLive(base, rec) {
    var out = Object.assign({}, rec);
    if (out.fee == null && base && base.fee != null) { out.fee = base.fee; out.fee_source = base.fee_source; out.fee_via = base.fee_via; }
    if (base && base.extra) out.extra = true;
    return out;
  }

  function maybeRefresh() {
    var b = state.pools[state.idx]; if (!api.live || !b) return;
    var a = b.address, now = Date.now();
    if (state.inflight[a] || (state.liveAt[a] && now - state.liveAt[a] < FRESH_MS) || (state.liveFail[a] && now - state.liveFail[a] < RETRY_MS)) return;
    state.inflight[a] = true;
    apiGet("api/pool?address=" + encodeURIComponent(a) + "&days=100").then(function (rec) {
      if (!rec || rec.address !== a || !rec.pb || rec.pb.length < 8 || rec.pb.length !== rec.pq.length || rec.pb.length !== rec.v.length) throw new Error("bad answer");
      state.live[a] = mergeLive(b, rec); state.liveAt[a] = Date.now(); delete state.liveFail[a];
    }).catch(function () { state.liveFail[a] = Date.now(); })
      .then(function () { delete state.inflight[a]; var c = state.pools[state.idx]; if (c && c.address === a) render(); else setStatus(); });
  }

  /* Search any Solana pool through CoinGecko. */
  var searchTimer = null, searchSeq = 0;
  function searchMsg(text) { var m = $("#search-msg"); if (m) { m.textContent = text || ""; m.hidden = !text; } }
  function hideResults() { var box = $("#search-results"); if (box) { box.innerHTML = ""; box.hidden = true; } searchMsg(""); }
  function runSearch(q) {
    var seq = ++searchSeq; searchMsg("Searching CoinGecko…");
    apiGet("api/search?q=" + encodeURIComponent(q), 12000).then(function (d) {
      if (seq !== searchSeq) return;
      var list = (d.pools || []).filter(function (x) { return ADDRESS.test(x.address); });
      var box = $("#search-results"); box.innerHTML = "";
      if (!list.length) { box.hidden = true; searchMsg("No Solana pools found for “" + q + "”."); return; }
      searchMsg(""); box.hidden = false;
      box.appendChild(el("p", "sr-head", "More pools from CoinGecko"));
      list.forEach(function (x) {
        var b = el("button", "sr-item"); b.type = "button";
        b.appendChild(el("span", "sr-name", x.name || "Pool"));
        b.appendChild(el("span", "sr-sub", dexName(x.dex) + " · " + compact(x.tvl)));
        b.addEventListener("click", function () { addSearched(x); });
        box.appendChild(b);
      });
    }).catch(function (e) { if (seq === searchSeq) { var box = $("#search-results"); box.hidden = true; searchMsg(e.message); } });
  }
  function show(idx) { state.idx = idx; state.feeOverride = null; $("#fee").value = ""; state.query = ""; $("#filter").value = ""; fillSelect(); state.idx = idx; $("#pool").value = idx; hideResults(); render(); }
  function addSearched(x) {
    for (var i = 0; i < state.pools.length; i++) if (state.pools[i].address === x.address) { show(i); return; }
    searchMsg("Loading " + (x.name || "pool") + " from CoinGecko…");
    apiGet("api/pool?address=" + encodeURIComponent(x.address) + "&days=100", 25000).then(function (rec) {
      if (!rec || rec.address !== x.address || !rec.pb || rec.pb.length < 8 || rec.pb.length !== rec.pq.length || rec.pb.length !== rec.v.length) throw new Error("CoinGecko sent back something we could not use.");
      var base = mergeLive(null, rec); base.extra = true;
      state.pools.push(base); state.live[base.address] = base; state.liveAt[base.address] = Date.now();
      show(state.pools.length - 1);
    }).catch(function (e) { searchMsg(e.message); });
  }
  function detectLive() {
    return apiGet("api/health", 6000).then(function (d) { api.live = !!(d && d.ok && d.live); }, function () { api.live = false; })
      .then(function () {
        var f = $("#filter");
        if (api.live) { f.placeholder = "Search any Solana pool"; f.setAttribute("aria-describedby", "search-msg"); }
        var asof = $("#asof"); if (asof && api.live && state.asof) asof.textContent = "The ranking uses the saved snapshot from " + new Date(state.asof).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) + ". Any pool you pick is refreshed live.";
        render();
      });
  }

  function init(data) {
    state.pools = (data.pools || []).filter(function (p) { return p.pb && p.pb.length > 7; });
    state.asof = data.generated_at || null;
    var asof = $("#asof");
    if (asof && data.generated_at) asof.textContent = "Pool data from " + new Date(data.generated_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) + ".";
    if (!state.pools.length) { $("#app").hidden = true; $("#nodata").hidden = false; return; }
    $("#nodata").hidden = true; $("#app").hidden = false;
    fillSelect(); render();
    $("#filter").addEventListener("input", function (e) {
      state.query = e.target.value; fillSelect(); state.feeOverride = null; $("#fee").value = ""; render();
      clearTimeout(searchTimer); searchSeq++;
      var q = e.target.value.trim();
      if (!api.live || q.length < 2) { hideResults(); return; }
      searchTimer = setTimeout(function () { runSearch(q); }, 400);
    });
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
    detectLive();
  }

  fetch("data/pools.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init).catch(function () { $("#app").hidden = true; $("#nodata").hidden = false; });
})();
