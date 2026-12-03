import test from "node:test";
import assert from "node:assert/strict";
import { ewcwStats } from "../engine/ewcwStats.js";

const days = (n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2020, 0, 1) + i * 864e5).toISOString().slice(0, 10));

test("a ratio that turns up gives Broadening since the crossover, a high percentile and a positive spread", () => {
  const n = 400, dates = days(n);
  const cw = { dates, level: dates.map(() => 100) };
  const ewLevel = dates.map((_, i) => (i < 300 ? 100 - i * 0.02 : 94 + (i - 300) * 0.2));
  const ew = { dates, level: ewLevel };
  const ratio = ewLevel.map((e) => e);
  const st = ewcwStats(dates, ratio, ew, cw);
  assert.equal(st.regime, "Broadening");
  assert.equal(st.aboveAvg, true);
  assert.ok(st.since > dates[300] && st.since < dates[399]);
  assert.equal(st.pctile5y, 100);
  assert.ok(st.spread.at(-1) > 0);
  assert.equal(st.avg[181], null); assert.ok(st.avg[182] != null);
});

test("windows are calendar spans: a 6-month average on weekday-only dates still covers 182 days", async () => {
  const { windowStart } = await import("../engine/ewcwStats.js");
  const all = days(800), wk = all.filter((x) => { const g = new Date(x + "T00:00:00Z").getUTCDay(); return g && g < 6; });
  const i = wk.length - 1, j = windowStart(wk, i, 182);
  const span = (Date.parse(wk[i]) - Date.parse(wk[j])) / 864e5;
  assert.ok(span <= 182 && span >= 179, String(span));
});
