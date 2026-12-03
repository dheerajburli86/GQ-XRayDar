import test from "node:test";
import assert from "node:assert/strict";
import { writeBrief } from "../engine/briefs.js";

const ser = (xs) => ({ level: xs });
test("country brief names the market, its currency and its sectors", () => {
  const b = writeBrief({ period: "weekly", asOf: "2026-12-02", market: { label: "India", scopeKey: "C:India", ccy: "INR" },
    global: { CW: ser([100, 101, 102, 103, 104, 105]), EW: ser([100, 100, 100, 100, 100, 99]) },
    sectors: [{ name: "Energy", series: ser([10, 10, 10, 10, 10, 11]) }, { name: "IT", series: ser([10, 10, 10, 10, 10, 9]) }] });
  assert.match(b.title, /India market brief/);
  const perf = b.sections[0].lines.join(" ");
  assert.match(perf, /India CW equity index \(INR\) moved \+5\.0%/);
  assert.match(perf, /Sectors \(CW, INR\): Energy \+10\.0%, IT -10\.0%/);
});
test("global brief keeps the global wording", () => {
  const b = writeBrief({ period: "daily", asOf: "2026-12-02", global: { CW: ser([100, 101]), EW: ser([100, 102]) } });
  assert.match(b.title, /global market brief/);
  assert.match(b.sections[0].lines[0], /^The global CW equity index moved \+1\.0%/);
});

test("index look-backs are by date: Monday's daily move is against Friday, not the flat Sunday row", () => {
  const dates = ["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"]; // Fri Sat Sun Mon
  const b = writeBrief({ period: "daily", asOf: "2026-11-30", global: { CW: { dates, level: [100, 102, 102, 104] }, EW: { dates, level: [100, 100, 100, 100] } } });
  assert.match(b.sections[0].lines[0], /moved \+4\.0%/);
});
