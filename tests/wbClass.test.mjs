import { addClassGroups } from "../engine/wbClass.js";
import { GroupAccumulator } from "../engine/glocom.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { IndexBuilder, parseScope, parseIndexKey, levelOf, scopeName, wbName, flatName } from "../engine/indexEngine.js";
import { buildFxTable } from "../engine/fx.js";
import { METHODOLOGY } from "../engine/methodology.js";
import { computeWeightWatcher } from "../engine/weightWatcher.js";
import { indexFullName, indexCode, indexDescription } from "../engine/indexNomenclature.js";
import { wbPlacementsOf, inWbScope } from "../engine/wbClass.js";

test("GQ Class keys parse, level, name and code", () => {
  const k = "CW|LCL|C:India|W:Industrials|I:Capital Goods";
  const p = parseIndexKey(k);
  assert.equal(p.wb, "Industrials"); assert.equal(p.industry, "Capital Goods"); assert.equal(p.sector, null);
  assert.equal(levelOf("C:India|W:Industrials|I:Capital Goods"), "1wi");
  assert.equal(levelOf("C:India|W:Industrials"), "1w");
  assert.equal(parseScope("C:India|W:Communication/Entertainment").wb, "Communication/Entertainment");
  assert.match(scopeName("C:India|W:Industrials"), /Class Industrials/);
  assert.match(indexFullName(k, "INR"), /GQ India Class Industrials/);
  assert.match(indexCode(k), /-WINDU-/);
  assert.match(indexDescription(k), /classification file/);
  assert.equal(wbName("A|B, C"), "A B C");
});

test("placements come from the workbook fields, and only for workbook stocks", () => {
  const s = { wbSource: "workbook", wbSector: "Industrials", wbIndustry: "Capital Goods", wbAlso: "Materials > Steel | Energy > Gas" };
  assert.deepEqual(wbPlacementsOf(s), [["Industrials", "Capital Goods"], ["Materials", "Steel"], ["Energy", "Gas"]]);
  assert.deepEqual(wbPlacementsOf({ ...s, wbSource: "crosswalk" }), []);
  assert.ok(inWbScope(s, parseScope("C:India|W:Materials")));
  assert.ok(!inWbScope(s, parseScope("C:India|W:Materials|I:Gas")));
  assert.ok(inWbScope(s, parseScope("C:India|W:Materials|I:Steel")));
});

function universe() {
  const dates = ["2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03", "2026-06-30", "2026-07-01", "2026-07-02"];
  const T = dates.length;
  const mk = (id, closes, cap, pl) => {
    const close = Float64Array.from(closes), traded = new Uint8Array(T).fill(1);
    return { sec: { id, sector: "Others", industryGroup: "Banks", currency: "EUR", capLocal: cap, capCurrency: "EUR", active: true, wbPlacements: pl }, first: 0, last: T - 1, close, traded };
  };
  return { dates, mk };
}

test("a GQ Class index holds each placed stock once, needs 3 stocks, and its EW return is the mean", () => {
  const { dates, mk } = universe();
  const IND = ["Industrials", "Capital Goods"];
  const stocks = [
    mk("a", [10, 10, 11, 12, 12, 13, 13, 14], 100, [IND, ["Industrials", "Capital Goods"]]), // listed twice in one place: counted once
    mk("b", [20, 20, 20, 18, 18, 18, 19, 19], 300, [IND]),
    mk("c", [5, 5, 5.5, 5.5, 6, 6, 6, 6], 50, [IND, ["Materials", "Steel"]]),
    mk("d", [8, 8, 8, 8, 8, 8, 8, 8], 80, null),
  ];
  const fx = buildFxTable(dates, { EUR: { dates, usd: dates.map(() => 1.1) } });
  const m = { ...METHODOLOGY, eligibility: { ...METHODOLOGY.eligibility, minListingDays: 0, minCapUsd: { developed: 0, emerging: 0 } }, capBreakpoints: { large: 0.7, mid: 0.85, small: 1.01 } };
  const b = new IndexBuilder({ dates, rebalanceIdx: [1, 5], fx, methodology: m });
  b.addCountry("India", "EUR", stocks, "Asia", "Emerging Markets");
  const ew = b.series.get("EW|LCL|C:India|W:Industrials");
  assert.ok(ew, "sector index exists");
  assert.equal(ew.level, "1w");
  const mean = (t0, t1) => ["a", "b", "c"].reduce((s, id, i) => s + stocks[i].close[t1] / stocks[i].close[t0], 0) / 3;
  assert.ok(Math.abs(ew.values[5] / ew.values[1] - mean(1, 5)) < 1e-9, "EW = mean price relative");
  assert.ok(b.series.get("EW|LCL|C:India|W:Industrials|I:Capital Goods"), "industry index exists");
  assert.equal(b.series.get("EW|LCL|C:India|W:Materials"), undefined, "one stock is not an index");
  assert.equal(b.series.get("EW|LCL|C:India|W:Materials|I:Steel"), undefined);
  assert.ok(b.series.get("EW|LCL|C:India"), "the ordinary country index is untouched");
});

test("Weight Watcher: GQ Class sectors, industries and stocks; the parent total counts a stock once", () => {
  const ms = [{ country: "India", date: "2026-03-31", latest: false, members: [
    { id: "a", sector: "X", ig: "Y", seg: "Large", capUsd: 300 }, { id: "b", sector: "X", ig: "Y", seg: "Large", capUsd: 100 } ] }];
  const wbOf = new Map([["a", [["Industrials", "Capital Goods"], ["Materials", "Steel"]]], ["b", [["Industrials", "Capital Goods"]]]]);
  const ww = computeWeightWatcher(ms, { India: { country: "India", region: "Asia", classification: "Emerging Markets", assigned: true } }, { wbOf });
  const sec = ww.find((g) => g.parentKey === "C:India|W" && g.childType === "wbSector");
  assert.ok(sec);
  assert.equal(sec.children.find((c) => c.key === "Industrials").weights[0], 400 / 400 * 100);
  assert.ok(sec.children.find((c) => c.key === "Materials").weights[0] > 0);
  const st = ww.find((g) => g.parentKey === "C:India|W:Industrials" && g.childType === "stock");
  assert.equal(st.children.find((c) => c.key === "a").weights[0], 75);
  const ind = ww.find((g) => g.parentKey === "C:India|W:Industrials|I:Capital Goods" && g.childType === "stock");
  assert.equal(ind.children.find((c) => c.key === "b").weights[0], 25);
  const sum = ww.find((g) => g.parentKey === "C:India|W:Industrials" && g.childType === "wbIndustry").children[0].weights[0];
  assert.equal(sum, 100);
});

test("GQ Class industry with sectors ignored: one index per industry, a stock once, and Weight Watcher", () => {
  assert.equal(flatName("IT services"), "IT Services");
  assert.equal(levelOf("C:India|A:Steel"), "1wa");
  assert.equal(parseScope("C:India|A:Steel").flat, "Steel");
  assert.match(indexFullName("CW|LCL|C:India|A:Steel", "INR"), /Class Steel/);
  assert.match(indexCode("CW|LCL|C:India|A:Steel"), /-ASTEEL$/);
  assert.match(indexDescription("CW|LCL|C:India|A:Steel"), /whatever sector/);
  const { dates, mk } = universe();
  const stocks = [
    mk("a", [10, 10, 11, 12, 12, 13, 13, 14], 100, [["Industrials", "Gas"], ["Energy", "Gas"]]), // same industry under two sectors
    mk("b", [20, 20, 20, 18, 18, 18, 19, 19], 300, [["Energy", "Gas"]]),
    mk("c", [5, 5, 5.5, 5.5, 6, 6, 6, 6], 50, [["Materials", "Steel"]]),
  ];
  const fx = buildFxTable(dates, { EUR: { dates, usd: dates.map(() => 1.1) } });
  const m = { ...METHODOLOGY, eligibility: { ...METHODOLOGY.eligibility, minListingDays: 0, minCapUsd: { developed: 0, emerging: 0 } }, capBreakpoints: { large: 0.7, mid: 0.85, small: 1.01 } };
  const b = new IndexBuilder({ dates, rebalanceIdx: [1, 5], fx, methodology: m });
  b.addCountry("India", "EUR", stocks, "Asia", "Emerging Markets");
  const gas = b.series.get("EW|LCL|C:India|A:Gas");
  assert.ok(gas);
  assert.ok(Math.abs(gas.values[5] / gas.values[1] - (13 / 10 + 18 / 20) / 2) < 1e-9, "a is counted once, not twice");
  assert.ok(b.series.get("EW|LCL|C:India|A:Steel"), "a one-stock industry of the file is kept");
  assert.ok(inWbScope({ wbSource: "workbook", wbSector: "Energy", wbIndustry: "Gas" }, parseScope("C:India|A:Gas")));
  const ms = [{ country: "India", date: "2026-03-31", latest: false, members: [{ id: "a", capUsd: 300 }, { id: "b", capUsd: 100 }] }];
  const wbOf = new Map([["a", [["Industrials", "Gas"], ["Energy", "Gas"]]], ["b", [["Energy", "Steel"]]]]);
  const ww = computeWeightWatcher(ms, { India: { country: "India", region: "Asia", classification: "Emerging Markets", assigned: true } }, { wbOf });
  const top = ww.find((g) => g.parentKey === "C:India|A" && g.childType === "wbFlatIndustry");
  assert.equal(top.children.find((c) => c.key === "Gas").weights[0], 75);
  assert.equal(ww.find((g) => g.parentKey === "C:India|A:Gas").children[0].weights[0], 100);
});

test("LOCOM groups from the owner's file: once per industry and sector, others left out", () => {
  const acc = { industry: new GroupAccumulator(["2026-12-22"]), sector: new GroupAccumulator(["2026-12-22"]) };
  addClassGroups(acc, { wbSource: "workbook", wbSector: "Healthcare", wbIndustry: "API", wbAlso: "Chemicals > API" }, [{ w: 0.1, m6: 0.2, y: 0.3 }], 100);
  addClassGroups(acc, { wbSource: "crosswalk", wbSector: "Healthcare", wbIndustry: "API" }, [{ w: 0.5, m6: 0.5, y: 0.5 }], 100);
  const ind = acc.industry.history(1), sec = acc.sector.history(1);
  assert.equal(ind.groups.API.n[0], 1);
  assert.equal(ind.groups.API.w[0], 0.1);
  assert.deepEqual(Object.keys(sec.groups).sort(), ["Chemicals", "Healthcare"]);
});

test("an industry with fewer than 3 stocks above the size minimum uses all its listed stocks; nothing wider changes", () => {
  const { dates, mk } = universe();
  const API = ["Healthcare", "API"], BIG = ["Healthcare", "Pharma"];
  const up = [10, 10, 11, 12, 12, 13, 13, 14], flat = [8, 8, 8, 8, 8, 8, 8, 8];
  const stocks = [mk("big", up, 1000, [API]), mk("s1", flat, 50, [API]), mk("s2", flat, 40, [API]), mk("p1", up, 900, [BIG]), mk("p2", up, 900, [BIG]), mk("p3", up, 900, [BIG]), mk("p4", flat, 30, [BIG]), mk("x", flat, 20, null)];
  const fx = buildFxTable(dates, { EUR: { dates, usd: dates.map(() => 1) } });
  const run = (min3) => {
    const m = { ...METHODOLOGY, eligibility: { ...METHODOLOGY.eligibility, minListingDays: 0, minCapUsd: { developed: 200, emerging: 200 }, wbIndustryMinStocks: min3 }, capBreakpoints: { large: 0.7, mid: 0.85, small: 1.01 } };
    const b = new IndexBuilder({ dates, rebalanceIdx: [1, 5], fx, methodology: m });
    b.addCountry("India", "EUR", stocks, "Asia", "Emerging Markets");
    return b;
  };
  const old = run(0), b = run(3), n = (x, k) => x.series.get(k)?.n[6];
  assert.equal(n(old, "EW|LCL|C:India|A:API"), 1); assert.equal(n(b, "EW|LCL|C:India|A:API"), 3);
  assert.equal(n(b, "EW|LCL|C:India|W:Healthcare|I:API"), 3);
  assert.equal(n(b, "EW|LCL|C:India|A:Pharma"), 3, "enough large ones: the small one stays out");
  for (const k of ["CW|LCL|C:India", "CW|LCL|C:India|W:Healthcare", "CW|LCL|C:India|S:Others"]) assert.deepEqual([...b.series.get(k).values], [...old.series.get(k).values], k);
  assert.ok(b.memberships.every((x) => x.members.every((y) => ["big", "p1", "p2", "p3"].includes(y.id))), "stored members keep the minimum");
  const geo = { India: { region: "Asia", classification: "Emerging Markets" } }, wbOf = new Map(stocks.map((s) => [s.sec.id, s.sec.wbPlacements]));
  const ww = computeWeightWatcher(b.memberships, geo, { wbOf }), g = (p, c) => ww.find((x) => x.parentKey === p && x.childType === c);
  assert.deepEqual(g("C:India|A:API", "stock").children.map((c) => c.key).sort(), ["big", "s1", "s2"]);
  for (const [p, c] of [["C:India|A", "wbFlatIndustry"], ["C:India|A:API", "stock"], ["C:India|W:Healthcare", "wbIndustry"], ["C:India|W:Healthcare|I:API", "stock"]]) {
    const grp = g(p, c), t = grp.dates.length - 1;
    assert.ok(Math.abs(grp.children.reduce((a, x) => a + (x.weights[t] || 0), 0) - 100) < 1e-3, `${p} adds up to 100`);
  }
  assert.match(indexDescription("CW|LCL|C:India|A:API"), /fewer than 3 stocks/);
});
