// Run with: node tests/lpmath.test.js
const assert = require("assert");
const { impermanentLoss, simulate } = require("../docs/assets/lpmath.js");
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

// Textbook impermanent loss values
near(impermanentLoss(1), 0);
near(impermanentLoss(2), 2 * Math.SQRT2 / 3 - 1);          // about -5.72%
near(impermanentLoss(4), -0.2);                              // exactly -20%
near(impermanentLoss(0.25), -0.2);                           // symmetric: halving twice hurts like quadrupling
near(impermanentLoss(2), impermanentLoss(0.5));

// Price of token A quadruples against a stable token: LP is worth 2D, holding is worth 2.5D
let pool = { pb: [1, 4], pq: [1, 1], v: [0, 0], fee: 0.003, tvl: 1e6 };
let r = simulate(pool, 1, 1000);
near(r.lpEnd, 2000);
near(r.holdEnd, 2500);
near(r.priceEffect, -500);
near(r.fees, 0);

// Flat prices: no price effect; fees are fee * volume * share of the pool
pool = { pb: [2, 2, 2, 2], pq: [1, 1, 1, 1], v: [0, 100000, 200000, 300000], fee: 0.0025, tvl: 99000 };
r = simulate(pool, 3, 1000);
near(r.priceEffect, 0);
near(r.fees, 0.0025 * 600000 * (1000 / (99000 + 1000)));      // 15 * 0.01 * ... = 15
near(r.fees, 15);
near(r.netVsHold, 15);
near(r.feeApr, (15 / 1000) * (365 / 3));
near(r.lpEnd, 1015);

// Both tokens move together: relative price unchanged, so no loss versus holding
pool = { pb: [10, 20], pq: [5, 10], v: [0, 0], fee: 0.01, tvl: 1e6 };
r = simulate(pool, 1, 400);
near(r.priceEffect, 0, 1e-9);
near(r.lpEnd, 800);

// Not enough history
assert.strictEqual(simulate({ pb: [1, 2], pq: [1, 1], v: [0, 0], fee: 0.01, tvl: 1 }, 5, 100), null);

// Unknown fee counts as zero rather than inventing one
r = simulate({ pb: [1, 1], pq: [1, 1], v: [0, 1e6], fee: null, tvl: 1e6 }, 1, 1000);
near(r.fees, 0);

// break-even fee: at that fee, net versus holding is exactly zero
(function () {
  var pool = { pb: [1, 1.5, 2, 3], pq: [1, 1, 1, 1], v: [0, 1000, 1000, 1000], fee: null, tvl: 100000 };
  var r = simulate(pool, 3, 1000);
  assert(r.breakEvenFee > 0);
  var r2 = simulate(Object.assign({}, pool, { fee: r.breakEvenFee }), 3, 1000);
  assert(Math.abs(r2.netVsHold) < 1e-9, "net at break-even fee should be 0, got " + r2.netVsHold);
  var flat = simulate({ pb: [1, 1, 1], pq: [1, 1, 1], v: [0, 5, 5], fee: 0.003, tvl: 1000 }, 2, 100);
  assert.strictEqual(flat.breakEvenFee, 0);
})();
console.log("All maths tests passed.");
