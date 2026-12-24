import test from "node:test";
import assert from "node:assert/strict";
import { sixPillars, momentumScore, scoreSentence } from "../engine/pillars.js";
import { momentumCross, rotationFilter } from "../engine/rotationBoard.js";
import { strikeRows, runStrikeScan, STRIKE_SCANS } from "../engine/deriv/strikeScan.js";
import { portfolioReview } from "../engine/portfolioReview.js";
import { journalRows, byReason, splitFactor } from "../engine/tradeJournal.js";
import { evaluateDrift, limitTransitions } from "../engine/pmsAlerts.js";
import { sankeyFlows } from "../engine/fundCharts.js";
import { statementTable } from "../engine/valuation.js";
import { sectorReactions } from "../engine/sectorResults.js";
import { redFlags, flagScorecard } from "../engine/redFlags.js";
import { SCORE_SCANS, packScreen, unpackScreen } from "../engine/scanMore.js";
import { FIELD } from "../engine/fields.js";
import { STUDY_NOTE } from "../engine/studyNotes.js";
import { STUDIES } from "../engine/studies.js";
import { chartPatterns } from "../engine/patterns.js";

const P = ["2022-03-31", "2023-03-31", "2024-03-31", "2025-03-31"];
const FS = (m, o = {}) => ({ unit: "x", ...o, annual: { periods: P, m } });
const good = { revenue: [100, 120, 144, 172.8], netProfit: [10, 12.5, 15.6, 19.5], equity: [60, 65, 70, 78], assets: [100, 105, 110, 115], receivables: [8, 9, 10, 11], debt: [5, 4, 3, 2], interest: [1, 1, 1, 1], opProfit: [15, 18, 22, 27], cfo: [11, 13, 16, 20], pbt: [13, 16, 20, 25], otherIncome: [1, 1, 1, 1] };

test("six pillars: strong company, missing numbers are left out, lenders skip debt", () => {
  const r = sixPillars(FS(good), { pe: 60 });
  const by = Object.fromEntries(r.pillars.map((p) => [p.key, p]));
  assert.equal(r.used, 6); assert.ok(by.growth.score >= 90 && by.profit.score >= 60 && by.solvency.score >= 95); assert.equal(by.value.score, 0);
  assert.match(by.growth.sentence, /^Strong: sales growth 20\.0% a year/); assert.match(r.sentence, /weakest on value/);
  const thin = sixPillars(FS({ netProfit: [1, 2, 3, 4] })); assert.equal(thin.pillars.find((p) => p.key === "solvency").score, null); assert.equal(thin.score, null);
  const bank = sixPillars(FS(good, { lender: true })); assert.equal(bank.pillars.find((p) => p.key === "solvency").score, null); assert.match(bank.pillars.find((p) => p.key === "solvency").sentence, /banks/);
  assert.equal(sixPillars(null), null);
});

test("momentum score: bands, partial data, and the sentence", () => {
  const up = { rsiD: 68, rsiW: 70, ret1M: 9, ret3M: 18, ret6M: 40, rscChg_country_3M: 14, pctFromHigh52: -1, above50: true, above200: true, macdD: true, macdW: true };
  const m = momentumScore((k) => up[k]); assert.equal(m.band, "Bullish"); assert.ok(m.score > 90);
  const dn = momentumScore((k) => ({ rsiD: 32, ret1M: -9, ret3M: -20, pctFromHigh52: -50, above50: false, above200: false }[k])); assert.equal(dn.band, "Bearish");
  assert.equal(momentumScore(() => null).score, null);
  assert.match(scoreSentence("technical", 80, [{ label: "Trend", score: 90 }, { label: "Relative", score: 40 }]), /Best on trend \(90\), weakest on relative \(40\)/); assert.match(scoreSentence("fundamental", null), /No score/);
  assert.equal(FIELD.momentum.get({ flat: up }), m.score);
});

test("rotation: last crossing of 100 and the filters", () => {
  const t = [99, 101, 102, 99.5, 100.4].map((mom, i) => ({ mom, date: `d${i}` }));
  assert.deepEqual(momentumCross(t), { dir: 1, date: "d4", weeks: 0 }); assert.equal(momentumCross([{ mom: 101 }, { mom: 102 }]), null);
  const items = [{ quadrant: "Leading", cross: { dir: 1, weeks: 1 } }, { quadrant: "Lagging", cross: { dir: -1, weeks: 6 } }];
  assert.equal(rotationFilter(items, { quads: ["Leading"] }).length, 1); assert.equal(rotationFilter(items, { cross: "down", weeks: 4 }).length, 0); assert.equal(rotationFilter(items, { cross: "down", weeks: 8 }).length, 1);
});

test("strike scans: rows, previous open interest, ranking", () => {
  const leg = (o) => ({ oi: 300, chgOi: 100, vol: 2000, px: 10, close: 10, prevClose: 4, iv: 0.3, ...o });
  const ch = { underlying: "ABC", kind: "stock", spot: 100, lot: 50, expiries: [{ expiry: "2026-12-29", dte: 5, rows: [{ strike: 100, ce: leg(), pe: leg({ chgOi: -50, close: 2, px: 2 }) }, { strike: 120, ce: leg({ chgOi: 200 }), pe: { oi: 0, vol: 0 } }] }] };
  const r = strikeRows(ch); assert.equal(r.length, 3); const c = r[0]; assert.equal(c.oiChgPct, 0.5); assert.equal(c.volOi, 10); assert.equal(c.value, 2000 * 50 * 10); assert.equal(c.pxChg, 1.5);
  assert.deepEqual(runStrikeScan(r, "oiadd").map((x) => x.strike), [120, 100]); assert.equal(runStrikeScan(r, "oicut")[0].type, "Put"); assert.equal(runStrikeScan(r, "pxdown").length, 1); assert.equal(runStrikeScan(r, "far")[0].strike, 120); assert.equal(runStrikeScan(r, "oiadd", { type: "Put" }).length, 0);
  const split = strikeRows({ ...ch, expiries: [{ expiry: "x", dte: 5, rows: Array.from({ length: 12 }, (_, i) => ({ strike: 90 + i, ce: leg({ oi: 100, chgOi: 100 }) })) }] }); assert.ok(split.every((x) => x.adjusted && x.chgOi == null)); assert.equal(runStrikeScan(split, "oiadd").length, 0);
  for (const s of STRIKE_SCANS) assert.ok(Array.isArray(runStrikeScan(r, s.key)));
});

test("portfolio review: concentration, weak holdings, unknowns", () => {
  const f = (o) => ({ above200: true, netMargin: 10, debtToEquity: 0.2, pe: 20, tradedValueUsd: 1e7, ...o });
  const v = portfolioReview([{ symbol: "A", sector: "IT", weight: 0.7, flat: f({ above200: false, netMargin: -5, pledgePct: 40 }) }, { symbol: "B", sector: "IT", weight: 0.2, flat: f({}) }, { symbol: "C", sector: "Bank", weight: 0.1, flat: null }]);
  const by = (t) => v.checks.find((c) => c.title === t);
  assert.equal(by("Largest holding").state, "look"); assert.deepEqual(by("Below the 200-day average").names, ["A"]); assert.equal(by("Making a loss").state, "look"); assert.equal(by("Promoter shares pledged").state, "look"); assert.equal(by("Falling momentum").state, "na"); assert.equal(portfolioReview([]), null);
});

test("journal: split-adjusted move, sales read the other way", () => {
  const txs = [{ id: 1, type: "buy", ref: "s:x", date: "2025-01-01", price: 100, qty: 1, tag: "Good result" }, { id: 2, type: "split", ref: "s:x", date: "2025-06-01", ratio: 2 }, { id: 3, type: "sell", ref: "s:x", date: "2025-07-01", price: 80, qty: 1 }];
  const r = journalRows(txs, { priceOf: () => 60, splitOf: splitFactor(txs) }), buy = r.find((x) => x.id === 1), sell = r.find((x) => x.id === 3);
  assert.ok(Math.abs(buy.move - 0.2) < 1e-9); assert.equal(sell.move, -0.25); assert.equal(sell.helped, 0.25); assert.equal(byReason(r).find((x) => x.tag === "Good result").right, 1); assert.ok(byReason(r).some((x) => x.tag === "No reason given"));
});

test("weight drift: breach outside the band, silent first sight, then one alert", () => {
  const rows = [{ ref: "s:a", usd: 60, name: "A" }, { ref: "s:b", usd: 40, name: "B" }], t = { "s:a": 50, "s:b": 50 };
  const r = evaluateDrift(rows, t, 0.05); assert.deepEqual(r.map((x) => x.state), ["breach", "breach"]); assert.equal(evaluateDrift(rows, t, 0.1).every((x) => x.state === "ok"), true); assert.equal(evaluateDrift(rows, {}, 0.05).length, 0);
  assert.ok(limitTransitions(r, {}, "2026-12-24").every((x) => !x.fire)); const fired = limitTransitions(r, { "drift:s:a": "ok", "drift:s:b": "breach" }, "2026-12-24").filter((x) => x.fire); assert.equal(fired.length, 1); assert.match(fired[0].text, /A is 60\.0%.*target of 50\.0%/);
});

test("sankey balances, TTM column, reaction by sector", () => {
  const s = sankeyFlows({ steps: [{ label: "Ops", value: 100 }, { label: "Capex", value: -60 }, { label: "Change", value: 40, kind: "total" }] }); assert.equal(s.total, 100); assert.deepEqual(s.outs.map((x) => x.value), [60, 40]);
  const neg = sankeyFlows({ steps: [{ label: "Ops", value: 10 }, { label: "Capex", value: -60 }, { label: "Change", value: -50, kind: "total" }] }); assert.equal(neg.ins[0].label, "Taken from cash held"); assert.equal(sankeyFlows(null), null);
  const q = ["2025-09-30", "2025-06-30", "2025-03-31", "2024-12-31"].map((date) => ({ date, revenue: 10, netIncome: 1 })), f = { income_statement: [{ date: "2024-12-31", revenue: 35, netIncome: 3 }], income_statement_q: q };
  const t = statementTable(f, "income"); assert.equal(t.ttm, "2025-09-30"); assert.equal(t.lines.find((l) => l.key === "revenue").ttm, 40); assert.equal(statementTable({ ...f, income_statement_q: q.slice(0, 3) }, "income").ttm, undefined); assert.equal(statementTable(f, "income", "quarter").ttm, undefined);
  const R = [1, 2, 3, 4].map((id) => ({ id, qe: "2026-09-30", card: { verdict: { tone: id < 4 ? "up" : "down" } } }));
  const g = sectorReactions([...R, R[0]], "2026-09-30", () => "IT", new Map([[1, 0.01], [2, 0.03], [3, 0.05], [4, -0.6]]))[0]; assert.equal(g.n, 3); assert.equal(g.better.v, 0.03); assert.equal(g.worse.v, null); assert.equal(g.rose, 1);
});

test("red flags: receivable days, dilution, dividends above profit, scorecard", () => {
  const l = redFlags({ fs: FS({ ...good, receivables: [8, 9, 10, 100], shareIssue: [0, 0, 0, 30], dividends: [0, 20, 20, 20], fcf: [1, -9, -9, 2] }), holding: null }), st = (k) => l.find((x) => x.key === k).status;
  for (const k of ["recv", "dilution", "divCover", "fcf3"]) assert.equal(st(k), "flag", k); assert.equal(st("networth"), "ok"); assert.equal(st("profitNow"), "ok");
  const sc = flagScorecard(l); assert.equal(sc.reduce((a, g) => a + g.of, 0), l.filter((x) => x.status !== "na").length); assert.ok(sc.find((g) => g.group === "Accounting").flags.length >= 2); assert.ok(l.every((x) => x.group));
});

test("score scans use real fields and travel in a link; every study note names a real study", () => {
  for (const s of SCORE_SCANS) { for (const c of s.conditions) assert.ok(FIELD[c.field], c.field); assert.equal(unpackScreen(packScreen(s)).conditions.length, s.conditions.length); }
  const keys = new Set(STUDIES.map((x) => x.key)); assert.deepEqual(Object.keys(STUDY_NOTE).filter((k) => !keys.has(k)), []);
});

test("a pattern's failing price is on the other side of its target", () => {
  const px = []; let v = 100; for (let i = 0; i < 260; i++) { v = 100 + 18 * Math.sin(i / 9) + 7 * Math.sin(i / 3.1) + i * 0.05; px.push(v); }
  const b = { time: px.map((_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10)), open: px, close: px, high: px.map((x) => x + 0.6), low: px.map((x) => x - 0.6), volume: px.map(() => 1000) };
  let n = 0; for (let e = 80; e <= 260; e += 5) for (const p of chartPatterns(Object.fromEntries(Object.entries(b).map(([k, a]) => [k, a.slice(0, e)])))) if (p.dir !== 0 && p.target != null) { n++; assert.ok(Number.isFinite(p.fail)); if (p.dir > 0) assert.ok(p.fail < p.level, `${p.key} ${p.fail} ${p.level}`); else assert.ok(p.fail > p.level, `${p.key} ${p.fail} ${p.level}`); }
  assert.ok(n > 0);
});
