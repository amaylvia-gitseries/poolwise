/* Small dependency-free line chart: dollars over days, with hover, touch and keyboard reading. */
(function (root) {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  function svg(name, attrs, parent) {
    var n = document.createElementNS(NS, name);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function money(v, dec) {
    return "$" + v.toLocaleString("en-US", { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  }
  function niceStep(raw) {
    var p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }

  function create(host) {
    var state = { width: 0, opts: null };
    host.classList.add("chart");
    var stage = document.createElement("div");
    var tip = document.createElement("div"); tip.className = "tip"; tip.hidden = true;
    var live = document.createElement("div"); live.className = "sr-only"; live.setAttribute("aria-live", "polite");
    host.appendChild(stage); host.appendChild(tip); host.appendChild(live);

    function draw() {
      var o = state.opts; if (!o || !o.series.length) { stage.innerHTML = ""; return; }
      var W = Math.max(280, Math.floor(host.clientWidth)); state.width = W;
      var compact = W < 560, H = compact ? 280 : 340;
      var m = { top: 14, right: compact ? 14 : 118, bottom: 36, left: compact ? 56 : 64 };
      var iw = W - m.left - m.right, ih = H - m.top - m.bottom;
      var n = o.series[0].values.length, last = n - 1;
      var lo = Infinity, hi = -Infinity;
      o.series.forEach(function (s) { s.values.forEach(function (v) { if (v < lo) lo = v; if (v > hi) hi = v; }); });
      if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
      var pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
      var step = niceStep((hi - lo) / 4), a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
      var dec = step < 1 ? 2 : 0;
      function X(i) { return m.left + (last === 0 ? 0 : (i / last) * iw); }
      function Y(v) { return m.top + ih - ((v - a) / (b - a)) * ih; }

      stage.innerHTML = "";
      var root = svg("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "group", tabindex: "0",
        "aria-roledescription": "line chart", "aria-label": o.label + " Use the left and right arrow keys to read each day." }, stage);
      for (var t = a; t <= b + step / 2; t += step) {
        svg("line", { "class": "grid", x1: m.left, x2: W - m.right, y1: Y(t), y2: Y(t) }, root);
        svg("text", { "class": "tick", x: m.left - 8, y: Y(t), "text-anchor": "end", "dominant-baseline": "central" }, root).textContent = money(t, dec);
      }
      var every = Math.max(1, Math.ceil(last / (compact ? 4 : 6)));
      for (var i = 0; i <= last; i += every) {
        svg("text", { "class": "tick", x: X(i), y: H - 12, "text-anchor": i === 0 ? "start" : i + every > last ? "end" : "middle" }, root).textContent = i === 0 ? "Start" : "Day " + i;
      }
      o.series.forEach(function (s) {
        var g = svg("g", { "class": "s" + s.slot }, root);
        svg("path", { "class": "line", d: s.values.map(function (v, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); }).join("") }, g);
        if (n <= 40) s.values.forEach(function (v, i) { svg("circle", { "class": "dot", "data-i": i, cx: X(i), cy: Y(v), r: 3.5 }, g); });
        else svg("circle", { "class": "dot", "data-i": last, cx: X(last), cy: Y(s.values[last]), r: 4 }, g);
      });
      if (!compact) {
        var items = o.series.map(function (s) { var y = Y(s.values[last]); return { s: s, y: y, ty: y }; }).sort(function (p, q) { return p.y - q.y; });
        for (var j = 1; j < items.length; j++) if (items[j].ty < items[j - 1].ty + 20) items[j].ty = items[j - 1].ty + 20;
        items.forEach(function (it) {
          svg("text", { "class": "endlabel", x: X(last) + 12, y: it.ty, "dominant-baseline": "central" }, svg("g", { "class": "s" + it.s.slot }, root)).textContent = it.s.short || it.s.name;
        });
      }
      var cross = svg("line", { "class": "cross", y1: m.top, y2: m.top + ih, x1: 0, x2: 0, visibility: "hidden" }, root);
      var hit = svg("rect", { x: m.left - 6, y: 0, width: iw + 12, height: H - m.bottom + 6, fill: "transparent", "pointer-events": "all" }, root);
      var cur = -1;
      function show(i, announce) {
        cur = i; var x = X(i);
        cross.setAttribute("x1", x); cross.setAttribute("x2", x); cross.setAttribute("visibility", "visible");
        tip.innerHTML = ""; var bits = [];
        var head = document.createElement("b"); head.textContent = i === 0 ? "At the start" : "After " + i + (i === 1 ? " day" : " days"); tip.appendChild(head);
        o.series.forEach(function (s) {
          var row = document.createElement("div"); row.className = "row";
          var k = document.createElement("span"); k.className = "key s" + s.slot; row.appendChild(k);
          var st = document.createElement("strong"); st.textContent = money(s.values[i], 2); row.appendChild(st);
          var nm = document.createElement("span"); nm.textContent = s.name; row.appendChild(nm);
          tip.appendChild(row); bits.push(s.name + " " + money(s.values[i], 2));
        });
        tip.hidden = false;
        var w = tip.offsetWidth, left = x + 14; if (left + w > W - 4) left = x - w - 14; if (left < 4) left = 4;
        tip.style.left = left + "px"; tip.style.top = (m.top + 6) + "px";
        if (announce) live.textContent = head.textContent + ": " + bits.join(", ");
      }
      function hide() { cur = -1; tip.hidden = true; cross.setAttribute("visibility", "hidden"); }
      function nearest(cx) { var r = root.getBoundingClientRect(), px = (cx - r.left) * (W / r.width); return Math.max(0, Math.min(last, Math.round(((px - m.left) / iw) * last))); }
      hit.addEventListener("pointermove", function (e) { show(nearest(e.clientX), false); });
      hit.addEventListener("pointerdown", function (e) { show(nearest(e.clientX), false); });
      hit.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });
      root.addEventListener("keydown", function (e) {
        var i = cur;
        if (e.key === "ArrowRight") i = i < 0 ? 0 : Math.min(last, i + 1);
        else if (e.key === "ArrowLeft") i = i < 0 ? last : Math.max(0, i - 1);
        else if (e.key === "Home") i = 0; else if (e.key === "End") i = last;
        else if (e.key === "Escape") { hide(); return; } else return;
        e.preventDefault(); show(i, true);
      });
      root.addEventListener("blur", hide);
    }
    var raf = 0;
    function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }
    if (root.ResizeObserver) new ResizeObserver(function () { if (Math.floor(host.clientWidth) !== state.width) schedule(); }).observe(host);
    return { update: function (opts) { state.opts = opts; draw(); } };
  }
  root.LineChart = { create: create };
})(window);
