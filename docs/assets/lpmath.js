/* Poolwise maths: what a 50/50 constant-product liquidity position would have done, using daily data.
   Works in the browser (window.LPMath) and in Node (require). No dependencies. */
(function (root) {
  "use strict";

  /* Value of a 50/50 constant-product position relative to just holding, minus 1,
     when the price of one token against the other has changed by factor r (= new price / old price). */
  function impermanentLoss(r) {
    return (2 * Math.sqrt(r)) / (1 + r) - 1;
  }

  /* pool: { pb: [base USD close per day], pq: [quote USD close per day], v: [USD volume per day], fee: 0.0025, tvl: USD }
     days: how many days back to start. deposit: USD at entry. Returns null if there is not enough history. */
  function simulate(pool, days, deposit) {
    var n = pool.pb.length, s = n - 1 - days;
    if (!(days >= 1) || s < 0) return null;
    var nB = deposit / 2 / pool.pb[s], nQ = deposit / 2 / pool.pq[s], k = nB * nQ;
    var fee = pool.fee == null ? 0 : pool.fee;
    var feesTotal = 0, feeBase = 0, series = [];
    for (var t = s; t < n; t++) {
      var p = pool.pb[t] / pool.pq[t];
      var lp = 2 * Math.sqrt(k * p) * pool.pq[t];
      var hold = nB * pool.pb[t] + nQ * pool.pq[t];
      if (t > s) { var share = pool.v[t] * (deposit / (pool.tvl + deposit)); feeBase += share; feesTotal += fee * share; }
      series.push({ day: t - s, lp: lp, hold: hold, fees: feesTotal, lpWithFees: lp + feesTotal });
    }
    var end = series[series.length - 1];
    var priceEffect = end.lp - end.hold;                // negative = loss from price moves versus holding
    return {
      days: days, deposit: deposit,
      fees: end.fees,
      priceEffect: priceEffect,
      breakEvenFee: priceEffect < 0 && feeBase > 0 ? -priceEffect / feeBase : 0,   // fee (as a fraction) at which fees exactly cancel the price-move cost
      netVsHold: priceEffect + end.fees,                // what providing liquidity added or cost versus holding
      lpEnd: end.lp + end.fees,                         // position value plus fees collected
      holdEnd: end.hold,
      profitLp: end.lp + end.fees - deposit,
      profitHold: end.hold - deposit,
      feeApr: (end.fees / deposit) * (365 / days),
      baseMove: pool.pb[n - 1] / pool.pb[s] - 1,        // price move of the first token in USD
      quoteMove: pool.pq[n - 1] / pool.pq[s] - 1,
      series: series
    };
  }

  var api = { impermanentLoss: impermanentLoss, simulate: simulate };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.LPMath = api;
})(typeof window !== "undefined" ? window : this);
