import test from "node:test";
import assert from "node:assert/strict";
import { qualityCard, valuationCard, momentumCard, verdictCards } from "../engine/verdict.js";
import { deliverySeries, deliverySummary } from "../engine/delivery.js";

const fs = { annual: { periods: ["2020-03-31", "2021-03-31", "2022-03-31", "2023-03-31", "2024-03-31", "2025-03-31"], m: { netProfit: [10, 12, 15, 18, 22, 27], cfo: [11, 13, 15, 19, 23, 28], equity: [60, 70, 80, 95, 110, 130], debt: [10, 10, 10, 10, 10, 10] } } };

test("quality card names the best and weakest part; none without statements", () => {
  const c = qualityCard(fs);
  assert.ok(c.score >= 0 && c.score <= 100); assert.match(c.sentence, /Best: .*Weakest: /);
  assert.equal(qualityCard(null).score, null);
});

test("valuation: cheaper against its own history scores higher; estimates are labelled", () => {
  const time = Array.from({ length: 40 }, (_, i) => `2024-01-${String(i + 1).padStart(2, "0")}`);
  const cheap = { time, pe: time.map((_, i) => (i === 39 ? 8 : 20 + (i % 5))), estimated: true }, dear = { time, pe: time.map((_, i) => (i === 39 ? 40 : 20 + (i % 5))) };
  const a = valuationCard(cheap), b = valuationCard(dear);
  assert.ok(a.score > b.score); assert.equal(a.estimated, true); assert.match(a.sentence, /An estimate/);
  assert.match(b.label, /High P\/E vs own past/);
  assert.equal(valuationCard(null).score, null);
});

test("momentum uses the technical score; wording is descriptive, never buy / sell", () => {
  const m = momentumCard({ technical: 80 }, { ret3M: 12.34 });
  assert.equal(m.label, "Strong"); assert.match(m.sentence, /\+12\.3%/);
  assert.equal(momentumCard({}).score, null);
  const all = JSON.stringify(verdictCards({ fs, split: { technical: 30 } }));
  assert.doesNotMatch(all, /\b(buy|sell|hold)\b/i);
});

test("delivery: per exchange and combined; a high-delivery day on higher volume is noted", () => {
  const rows = [
    { date: "2026-12-04", traded_qty: 2000, delivery_qty: 1500, delivery_pct: 75, bse_traded_qty: 200, bse_delivery_qty: 150 },
    ...Array.from({ length: 3 }, (_, i) => ({ date: `2026-11-2${i + 1}`, traded_qty: 1000, delivery_qty: 400, delivery_pct: 40, bse_traded_qty: 100, bse_delivery_qty: 40 })),
  ];
  const s = deliverySeries(rows);
  assert.equal(s.at(-1).date, "2026-12-04"); assert.equal(Math.round(s.at(-1).bsePct), 75);
  const sum = deliverySummary(rows);
  assert.equal(sum.tone, "high"); assert.ok(sum.last.totalPct > sum.avgPct);
  assert.equal(deliverySummary([]), null);
});
