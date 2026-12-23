// Work of 23-24 Dec 2026: breadth guards, result cards, statement scores, DCF, corporate actions, row extras, screen alerts, signals, sector medians.
import test from "node:test";
import assert from "node:assert/strict";
import { breadthStats } from "../engine/breadthRange.js";
import { breadthIndicators } from "../engine/breadthIndicators.js";
import { resultCard, verdictOf, operatingProfit, QTR, resultText } from "../engine/results.js";
import { piotroski, altmanZ, beneishM, healthNumbers, isLender } from "../engine/healthScores.js";
import { dcf, dcfGrid, dcfDefaults } from "../engine/dcf.js";
import { actionInfo, growthOf100 } from "../engine/corpActions.js";
import { extrasToFlat, mergeExtras, EXTRA_KEYS } from "../engine/rowExtras.js";
import { FIELD } from "../engine/fields.js";
import { evaluateAlerts, newMatches } from "../engine/alerts.js";
import { signalCards, fileCards } from "../engine/signalCards.js";
import { sectorMedians } from "../engine/sectorFund.js";
import { exchangeEventsFor, describeWatchRule } from "../server/lib/watchlistAlerts.mjs";
import { BUILDUP } from "../engine/deriv/positioning.js";
import { parseDerivQuery } from "../engine/deriv/screen.js";
import { splitScores, scoreFromFlat } from "../engine/scoring.js";
import { METHODS, SOURCES } from "../engine/methodologyText.js";
import { MODEL_VERSIONS } from "../engine/versions.js";
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) < t, `${a} vs ${b}`);

test("CCR is marked not meaningful when rises and falls cancel out", () => {
  const s = breadthStats([{ name: "a", w: 50, r: 0.05 }, { name: "b", w: 50, r: -0.04999 }]);
  assert.equal(s.thin, true);
  assert.equal(breadthStats([{ name: "a", w: 50, r: 0.05 }, { name: "b", w: 50, r: -0.01 }]).thin, false);
});
test("CVI is in points of the day's volume, whatever the unit", () => {
  const rec = { dates: ["a", "b"], adv: [1, 1], dec: [1, 1], newHigh: [0, 0], newLow: [0, 0], upVol: [3e14, 1e14], dnVol: [1e14, 1e14] };
  assert.deepEqual(breadthIndicators(rec).cvi, [50, 50]);
});
test("no build-up wording in the derivatives labels, and both old and new words are understood", () => {
  assert.ok(Object.values(BUILDUP).every((x) => !/build.?up/i.test(x.label + x.read)));
  for (const t of ["long build-up", "price up, oi up"]) assert.deepEqual(parseDerivQuery(t).conds[0], { field: "buildup", op: "=", value: "long_buildup" });
});
const q = { rev: 110, oi: 5, int: 4, dep: 6, pbe: 25, pbt: 25, tax: 6, pat: 19, own: 18, eps: 1.8 }, y = { rev: 100, oi: 5, int: 4, dep: 5, pbe: 16, pbt: 16, tax: 4, pat: 12, own: 12 };
test("result card: operating profit, growth, margin and label", () => {
  near(operatingProfit(q), 30);
  const c = resultCard({ qe: "2026-09-30", kind: "INDAS", q, y, p: null });
  assert.deepEqual([c.revYoY, c.patYoY, c.verdict.label, c.opm, c.opmY], [10, 50, "Strong growth", 27.3, 20]);
  assert.match(resultText({ qe: "2026-09-30", kind: "INDAS", q, y }), /^Q2 FY27 result: Strong growth\. Sales ₹110 Cr \(\+10% on the year\), profit ₹18\.0 Cr \(\+50%\)$/);
  assert.equal(QTR("2026-03-31"), "Q4 FY26");
});
test("a change of sign is named, never shown as a percentage", () => {
  const l = (pat, patY) => verdictOf({ pat, patY, revYoY: 5, patYoY: 1 }).label;
  assert.deepEqual([l(5, -5), l(-5, 5), l(-3, -5), l(-8, -5)], ["Turned to a profit", "Turned to a loss", "Loss got smaller", "Loss got bigger"]);
});
const yr = (date, k) => ({ i: { date, revenue: 100 * k, grossProfit: 40 * k * (k > 1 ? 1.05 : 1), operatingIncome: 20 * k, netIncome: 12 * k, weightedAverageShsOut: 10, sellingGeneralAndAdministrativeExpenses: 10 * k, depreciationAndAmortization: 5, reportedCurrency: "USD" },
  b: { date, totalAssets: 200, longTermDebt: k > 1 ? 20 : 30, totalCurrentAssets: k > 1 ? 90 : 80, totalCurrentLiabilities: 40, retainedEarnings: 50, totalLiabilities: 100, netReceivables: 15 * k, propertyPlantEquipmentNet: 70 }, c: { date, operatingCashFlow: 18 * k } });
const A = yr("2026-03-31", 1.2), B = yr("2025-03-31", 1), F = { income_statement: [A.i, B.i], balance_sheet: [A.b, B.b], cash_flow: [A.c, B.c], reported_currency: "USD" };
test("Piotroski: nine tests, and no score when one cannot be answered", () => {
  assert.equal(piotroski(F).score, 9);
  const g = structuredClone(F); g.income_statement[0].grossProfit = 0;
  const p = piotroski(g); assert.equal(p.score, null); assert.equal(p.tested, 8);
});
test("Altman Z by hand; empty without a market cap", () => {
  near(altmanZ(F, 300).z, Math.round((1.2 * 0.25 + 1.4 * 0.25 + 3.3 * 0.12 + 0.6 * 3 + 0.6) * 100) / 100, 0.011);
  assert.equal(altmanZ(F, null), null);
});
test("Beneish: steady company stays below the line; lenders are never scored", () => {
  const m = beneishM(F); assert.ok(m.m < -1.78 && m.flag === false, String(m.m));
  assert.ok(isLender({ sector: "Bank" }) && !isLender({ sector: "IT" }));
  assert.deepEqual(healthNumbers(F, { lender: true, marketCap: 300 }), { piotroski: null, altmanZ: null, beneishM: null });
});
test("DCF: flat case equals the closed form; bad inputs explain themselves", () => {
  const r = dcf({ fcf: 100, g1: 0.03, g2: 0.03, terminal: 0.03, discount: 0.1, netDebt: 50, shares: 10 });
  near(r.ev, (100 * 1.03) / 0.07, 1e-6); near(r.perShare, (r.ev - 50) / 10);
  assert.match(dcf({ fcf: 100, g1: 0, g2: 0, terminal: 0.1, discount: 0.1 }).error, /higher/); assert.match(dcf({ fcf: -1, g1: 0, g2: 0, terminal: 0, discount: 0.1 }).error, /not positive/);
  assert.equal(dcfGrid({ fcf: 100, g1: 0.03, g2: 0.03, terminal: 0.03, discount: 0.1 }).values.length, 5);
  assert.equal(dcfDefaults({ annual: { m: { revenue: [100, 200], fcf: [5, 6] } } }).g1, 0.2);
});
test("corporate actions in plain words", () => {
  assert.equal(actionInfo("Split", "Face Value Split (Sub-Division) - From Rs 10/- Per Share To Rs 2/- Per Share").ratio, 5);
  assert.equal(actionInfo("Bonus", "Bonus 3:1").ratio, 4);
  assert.equal(actionInfo("Dividend", "Interim Dividend - Rs 8.50 Per Share").dividend, 8.5);
  assert.equal(growthOf100([{ cat: "Bonus", text: "Bonus 1:1" }, { cat: "Split", text: "From Rs 10 To Rs 5" }]), 400);
});
test("row extras become screen fields and leave other rows alone", () => {
  const f = extrasToFlat({ dp: 70, da: 50, dx: 2, p: 60, pq: 59.5, py: 58, g: 5, gp: 3, ra: "2026-12-20", qe: "2026-09-30", r: 110, ry: 100, n: 5, ny: -2 }, "2026-12-23");
  assert.deepEqual([f.delivHigh, f.promoterChgQ, f.promoterChgY, f.pledgeChg, f.resDays, f.resSalesYoY, f.resProfitYoY], [true, 0.5, 2, 2, 3, 10, null]);
  for (const k of EXTRA_KEYS) assert.ok(FIELD[k], k);
  const rows = [{ id: "a", flat: { x: 1 } }, { id: "b", flat: {} }], out = mergeExtras(rows, { a: { dp: 1 } });
  assert.equal(out[1], rows[1]); assert.deepEqual([out[0].flat.x, out[0].flat.delivPct], [1, 1]);
});
const sec = (id, o = {}) => ({ id, symbol: id, name: id, country: "India", assetClass: "Stock", capSegment: "Large", ...o });
test("a screen alert keeps the screen's filters and reports only new matches", () => {
  const rule = { id: "r", template: "custom", enabled: true, conditions: [{ field: "rsiD", op: "<", value: 30 }], universe: { region: "India", cap: "Large" } };
  const rows = [{ sec: sec("A"), flat: { rsiD: 20 } }, { sec: sec("B", { capSegment: "Small" }), flat: { rsiD: 20 } }, { sec: sec("C"), flat: { rsiD: 50 } }];
  const m1 = evaluateAlerts([rule], rows, {}, null, "d1"); assert.deepEqual(m1.map((x) => x.symbol), ["A"]);
  const s1 = newMatches(rule, null, m1, "d1"); assert.equal(s1.fresh.length, 0); assert.ok(s1.seeded);
  rows[2].flat.rsiD = 25;
  const s2 = newMatches(rule, s1.state, evaluateAlerts([rule], rows, {}, null, "d2"), "d2"); assert.deepEqual(s2.fresh.map((x) => x.symbol), ["C"]);
  assert.equal(newMatches({ ...rule, conditions: [{ field: "rsiD", op: "<", value: 60 }] }, s2.state, m1, "d2").seeded, true, "an edited rule starts again silently");
  assert.equal(evaluateAlerts([{ id: "w", kind: "watchlist", enabled: true }], rows).length, 0);
});
test("watchlist events from the exchange files", () => {
  const ev = exchangeEventsFor({ results: [{ id: "a", qe: "2026-09-30", cons: true, at: "2026-10-20T10:00:00", text: "T" }], deals: [{ iid: "a", id: "h", d: "2026-12-22", client: "X FUND", side: "BUY", qty: 1000, price: 10, value_cr: 0.001, kind: "bulk" }], pledges: [{ iid: "b", seen: "s", now_pct: 5, was_pct: 1 }] }, "a");
  assert.deepEqual(ev.map((e) => e.key), ["result:2026-09-30:c", "deal:h"]);
  assert.match(describeWatchRule({ events: { result: true, deal: true, pledge: true } }, "L"), /quarterly result, has a bulk or block deal or has more promoter shares pledged/);
});
test("signal cards: largest first, empty cards left out, day-trading noise not counted", () => {
  const rows = [{ id: "A", sec: sec("A", { c: 1 }), flat: { atHigh52: true, ret1D: 2 } }, { id: "B", sec: sec("B", { c: 9 }), flat: { atHigh52: true } }];
  const c = signalCards(rows, { sizeOf: (s) => s.c }); assert.equal(c.length, 1); assert.deepEqual(c[0].items.map((i) => i.id), ["B", "A"]);
  assert.equal(fileCards({ deals: [{ instrument_id: "A", net: 12 }, { instrument_id: "B", net: 1 }] }, new Map([["A", rows[0].sec], ["B", rows[1].sec]]))[0].items.length, 1);
});
test("sector medians need five companies and leave losses out of the P/E", () => {
  const rows = [10, 20, 30, 40, 50, -5].map((pe) => ({ sec: { sector: "IT" }, flat: { pe, roe: pe, netIncomeTTM: pe } }));
  const [r] = sectorMedians(rows, (x) => x.sec.sector); assert.deepEqual([r.n, r.pe, r.roe], [6, 30, 25]); near(r.loss, 100 / 6);
  assert.equal(sectorMedians(rows.slice(0, 4), (x) => x.sec.sector)[0].pe, null);
});
test("flat score parts give back the three headline scores", () => assert.ok(splitScores(scoreFromFlat({ score_technical: 80, score_fundamentals: 40 })).technical === 80));
test("the methodology page names only versions that exist", () => { for (const m of METHODS) if (m.version) assert.ok(MODEL_VERSIONS[m.version], m.version); assert.ok(SOURCES.every((s) => s.what && s.from && s.when && s.note)); });

test("daily GLOCOM workbook: moves and category changes against the previous stored session, unranked groups last", async () => {
  const { dailyRows } = await import("../engine/glocomDaily.js");
  const { glocomDailyFile } = await import("../server/lib/glocomDaily.mjs");
  const g = (o) => ({ n: [6, 6], w: [0.01, 0.02], m6: [0.1, 0.1], y: [0.2, 0.2], pW: [0.5, 0.6], p6m: [0.5, 0.5], p1y: [0.5, 0.5], score: [50, 60], ...o });
  const h = { dates: ["2026-12-21", "2026-12-22"], of: 3, minN: 5, groups: {
    A: g({ rank: [3, 1], code: [4, 1], label: ["LTW 40", "US 80 80"] }), B: g({ rank: [1, 2], code: [2, 2], label: ["LTS 60", "LTS 60"] }), C: g({ n: [2, 2], rank: [null, null], code: [null, null], label: [null, null] }) } };
  const d = dailyRows(h);
  assert.deepEqual(d.rows.map((r) => [r.name, r.move, r.change, r.steps]), [["A", 2, "LTW 40 → US 80 80", 3], ["B", -1, "same", 0], ["C", null, "", null]]);
  assert.equal(dailyRows(h, "2026-12-21").rows[0].name, "B");
  assert.equal(dailyRows(h, "2026-12-01"), null);
  const f = await glocomDailyFile(async (k) => (k === "G|sector" ? h : null));
  assert.equal(f.name, "GLOCOM_LOCOM_20261222_EOD.xlsx");
  assert.ok(f.body.length > 5000);
});
