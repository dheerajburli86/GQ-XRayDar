// 28 Dec 2026: economic series, past index members, foreign ownership by sector, US funds.
import test from "node:test"; import assert from "node:assert/strict";
import { periodEndOf, dbnSeries, oecdSeries, wpiIndex, yoyOf, unempSeries, minus, readings, defOf } from "../engine/macroCatalog.js";
import { tableGrid, readIndexPage, membersOn } from "../engine/indexHistory.js";
import { sectorFlows } from "../engine/ownerFlow.js";
import { fundReturns, yahooFund, readNport, FUND_LIST } from "../engine/usFunds.js";
import { COURSES } from "../src/lib/courses.js";
test("macro: periods, gaps, base years never mixed", () => {
  assert.equal(periodEndOf("2026-Q1"), "2026-03-31"); assert.equal(periodEndOf("2024-02"), "2024-02-29"); assert.deepEqual(dbnSeries({ period: ["2026-01", "2026-02"], value: ["NA", 2] }), { dates: ["2026-02-28"], vals: [2] });
  const doc = (v) => ({ series_code: "IND.M.CP.GR._Z._Z.GY", period: Array.from({ length: 12 }, (_, i) => `${v}-${String(i + 1).padStart(2, "0")}`), value: Array(12).fill(4) }); assert.ok(oecdSeries("IND", [doc(2026)], "2026-12-28")["IND.cpi_yoy"]); assert.deepEqual(oecdSeries("IND", [doc(2018)], "2026-12-28"), {});
  const n = new Map([["2023-04-30", 100], ["2024-04-30", 110]]), o = new Map([["2022-04-30", 150], ["2023-04-30", 153]]); assert.deepEqual(yoyOf(n, o).vals.map((x) => +x.toFixed(2)), [2, 10]);
  assert.equal(wpiIndex([{ year: 2026, month: "November", major_group: "Wholesale Price Index", group: null, item: null, index_value: "113.6" }, { year: 2026, month: "November", major_group: "Primary Articles", group: "Food", item: "Paddy", index_value: "1" }]).get("2026-11-30"), 113.6);
  assert.deepEqual(unempSeries([{ year: "2026", month: "November", state: "All India", AgeGroup: "15 years and above", gender: "person", sector: "rural + urban", value: "4.7" }, { year: "2026", month: "November", state: "All India", AgeGroup: "15 years and above", gender: "male", sector: "rural", value: "4.1" }]).vals, [4.7]);
  assert.deepEqual(minus({ dates: ["a", "b"], vals: [5, 6] }, { dates: ["b"], vals: [8] }), { dates: ["b"], vals: [-2] }); assert.equal(readings({ dates: ["2025-11-30", "2026-11-30"], vals: [1, 2] }).yearAgo, 1); assert.equal(defOf("IND.zzz"), null);
});
test("index history: spans are repeated, changes undone, a missing company is counted", () => {
  assert.deepEqual(tableGrid('<tr><td rowspan="2">D</td><td>A</td></tr><tr><td>B<sup>[1]</sup></td></tr>'), [["D", "A"], ["D", "B"]]);
  const page = '<table class="wikitable sortable"><tr><th>Symbol</th><th>Security</th></tr><tr><td>LNG</td><td>Cheniere Energy</td></tr><tr><td>AAPL</td><td>Apple Inc.</td></tr></table><table class="wikitable"><tr><th rowspan="2">Effective Date</th><th colspan="2">Added</th><th colspan="2">Removed</th><th rowspan="2">Reason</th></tr><tr><th>Ticker</th><th>Security</th><th>Ticker</th><th>Security</th></tr><tr><td>December 21, 2026</td><td>LNG</td><td>Cheniere Energy</td><td>ARE</td><td>Alexandria</td><td>Size.</td></tr></table>';
  const p = readIndexPage(page); assert.equal(p.members.length, 2); assert.deepEqual(p.changes[0], { d: "2026-12-21", added: "LNG", addedName: "Cheniere Energy", removed: "ARE", removedName: "Alexandria", reason: "Size." });
  assert.deepEqual(membersOn(p.members, p.changes, "2026-12-20").list.map((x) => x.symbol).sort(), ["AAPL", "ARE"]); assert.equal(membersOn(p.members, p.changes, "2026-12-21").undone, 0); assert.equal(membersOn(p.members, [{ d: "2026-01-01", added: "ZZ", addedName: "Zed", removed: "", removedName: "" }], "2025-01-01").missed, 1);
});
test("owner flows: change in share times value; a promoter jump is left out", () => {
  const r = (id, d, fpi, promoter = 50) => ({ id, d, fpi, dom: 10, mf: 5, ins: 1, promoter }), caps = new Map(["a", "b"].map((k) => [k, new Map([["1", 1000], ["2", 2000]])])), secs = new Map([["a", { sector: "IT", name: "A", symbol: "A" }], ["b", { sector: "IT", name: "B", symbol: "B" }]]);
  const o = sectorFlows([r("a", "1", 20), r("a", "2", 22), r("b", "1", 20), r("b", "2", 5, 90)], caps, secs, "1", "2"); assert.equal(o.total.n, 1); assert.equal(o.sectors[0].flow, 40); assert.equal(o.sectors[0].share1, 22);
});
test("US funds: per-year returns, a unit split refuses the series, N-PORT is read", () => {
  const dates = Array.from({ length: 1500 }, (_, i) => new Date(Date.UTC(2021, 0, 1) + i * 864e5).toISOString().slice(0, 10)), px = dates.map((_, i) => 100 * 1.1 ** (i / 365.25)); const r = fundReturns(dates, px); assert.ok(Math.abs(r.r3y - 10) < 0.1 && Math.abs(r.r1y - 10) < 0.1); assert.equal(r.r5y, null); assert.equal(r.dd, 0);
  const y = (a) => ({ chart: { result: [{ meta: { longName: "F" }, timestamp: a.map((_, i) => i * 86400), indicators: { adjclose: [{ adjclose: a }], quote: [{ close: a }] } }] } }); assert.equal(yahooFund(y(Array(80).fill(10))).name, "F"); assert.equal(yahooFund(y([...Array(40).fill(10), ...Array(40).fill(5)])), null);
  const x = readNport("<repPdDate>2026-09-30</repPdDate><netAssets>1000</netAssets><invstOrSec><name>NVIDIA Corp</name><title>x</title><pctVal>7.5</pctVal><assetCat>EC</assetCat><invCountry>US</invCountry></invstOrSec>"); assert.equal(x.holdings[0].name, "NVIDIA Corp"); assert.equal(x.kinds[0].k, "Shares"); assert.equal(new Set(FUND_LIST.map((f) => f.symbol)).size, FUND_LIST.length);
});
test("courses: every lesson has words and a picture, every question a right answer", () => { assert.ok(COURSES.length >= 16); for (const c of COURSES) { for (const l of c.lessons) { assert.ok(l[1].length > 30, l[0]); assert.match(l[2] || "", /^(bars|line|lines|split|flow|scale)\|/, `${c.id}: ${l[0]}`); } for (const q of c.quiz) assert.ok(q[1][q[2]]); } });
import { exchangeDate, delistedRows } from "../engine/indexHistory.js";
test("exchange lists: dates in every form, delisted rows", () => { assert.equal(exchangeDate("15-Apr-02"), "2002-04-15"); assert.equal(exchangeDate("30-OCT-2019"), "2019-10-30"); assert.equal(exchangeDate("6-Oct-99"), "1999-10-06"); assert.equal(exchangeDate("x"), null); assert.deepEqual(delistedRows([["Symbol", "Company", "Delisted Date", "Type of Delisting", ""], ["CABOT", "Cabot India", "15-Apr-02", "Voluntary Delisting ", ""], ["X", "no date", "", "", ""]]), [{ symbol: "CABOT", name: "Cabot India", d: "2002-04-15", kind: "Voluntary Delisting" }]); });
