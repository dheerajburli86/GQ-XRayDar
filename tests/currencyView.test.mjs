// Share move vs currency move (point 45c).
import test from "node:test";
import assert from "node:assert/strict";


test("sold lots: share move plus currency move equals the realised profit", async () => {
  const { realisedSplit } = await import("../engine/currencyView.js");
  // bought 100 USD at 80, sold for 110 USD at 90 (INR)
  const r = realisedSplit([{ costLocal: 100, costBase: 8000, proceedsLocal: 110, proceedsBase: 9900, gainLocal: 10, gainBase: 1900 }]);
  assert.equal(r.priceBase, 900); assert.equal(r.fxBase, 1000); assert.equal(r.total, 1900);
});

test("holdings return splits into local and currency parts that compound", async () => {
  const { fxReturnSplit } = await import("../engine/currencyView.js");
  const series = new Map([["s:a", { time: ["2026-01-02", "2026-01-05"], close: [100, 110], currency: "USD" }]]);
  const fxAt = (c, d) => (d >= "2026-01-05" ? 88 : 80);
  const x = fxReturnSplit([{ date: "2026-01-02", type: "buy", ref: "s:a", qty: 1, price: 100 }, { date: "2026-01-02", type: "cash_in", amount: 99999 }], series, fxAt);
  assert.ok(Math.abs(x.local - 0.10) < 1e-9);
  assert.ok(Math.abs(x.fx - 0.10) < 1e-9);
  assert.ok(Math.abs((1 + x.local) * (1 + x.fx) - 1 - x.base) < 1e-9);
});
