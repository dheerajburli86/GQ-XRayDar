import test from "node:test";
import assert from "node:assert/strict";
import { sectorKpis } from "../engine/sectorKpis.js";
import { equalWeightIndex } from "../engine/themeIndex.js";
import { overlap } from "../engine/etfOverlap.js";
const x = (o) => Object.entries(o).map(([k, v]) => `<in-bse-fin:${k} contextRef="OneD" unitRef="INR" decimals="0">${v}</in-bse-fin:${k}>`).join("");
test("bank and insurer figures come out of the result file", () => {
  const k = Object.fromEntries(sectorKpis(x({ InterestEarned: 18201600000, InterestExpended: 10129900000, OtherIncome: 2322400000, OperatingExpenses: 3978600000, GrossNonPerformingAssets: 3716700000, NonPerformingAssets: 835900000, PercentageOfGrossNpa: 0.0061, CET1Ratio: 0.3136 }), "BANKING", { assets: 70000 }).map((r) => [r.key, r.value]));
  assert.ok(Math.abs(k.nii - 807.17) < 0.01); assert.ok(Math.abs(k.nim - 0.0461) < 0.0001); assert.ok(Math.abs(k.ci - 0.3828) < 0.0001); assert.ok(Math.abs(k.pcr - 0.7751) < 0.0001); assert.equal(k.gnpa, 0.0061); assert.equal(k.nnpa, undefined);
  assert.equal(sectorKpis(x({ SolvencyRatio: 0.0275, CombinedRatio: 1.0705 }), "GI").find((r) => r.key === "solv").value, 2.75);
});
test("equal-weight index: monthly reset, a missing day carries the last price", () => {
  const time = ["2026-01-01", "2026-01-02", "2026-02-02", "2026-02-03"], i = equalWeightIndex(new Map([["a", { time, close: [100, 200, 200, 200] }], ["b", { time, close: [100, 100, 100, 200] }]]), { min: 2 });
  assert.deepEqual(i.level, [100, 150, 150, 225]); assert.equal(i.n, 2);
});
test("fund overlap is the smaller weight of each shared company", () => {
  const o = overlap([{ symbol: "TCS.NS", weight: 10 }, { symbol: "INFY", weight: 5 }], [{ symbol: "TCS", weight: 4 }, { symbol: "ITC", weight: 9 }]); assert.equal(o.pct, 4); assert.equal(o.common.length, 1); assert.equal(o.seenA, 15);
});
test("bank figures: total assets come from the file itself and a filed zero is not a figure", async () => {
  const { sectorKpis } = await import("../engine/sectorKpis.js"), t = (n, v, c = "OneD") => `<in-capmkt:${n} contextRef="${c}" unitRef="INR" decimals="0">${v}</in-capmkt:${n}>`;
  const l = sectorKpis(t("InterestEarned", 7e11) + t("InterestExpended", 3.6e11) + t("Assets", 4.5e13, "OneI") + t("ReturnOnAssets", 0) + t("PercentageOfGrossNpa", 0.0111), "BANKING", { assets: 1 }), k = (x) => l.find((r) => r.key === x);
  assert.ok(Math.abs(k("nim").value - (3.4e11 * 4) / 4.5e13) < 1e-9); assert.equal(k("roa"), undefined); assert.equal(k("gnpa").value, 0.0111);
});
