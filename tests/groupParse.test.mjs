import test from "node:test";
import assert from "node:assert/strict";
import { parseWhen, nextDue, fmtIst } from "../server/lib/groupParse.mjs";
const NOW = Date.UTC(2026, 11, 16, 6, 30); // Wed 16 Dec 2026 12:00 IST
test("relative", () => { assert.equal(parseWhen("in 2h", NOW).due, NOW + 7200000); assert.equal(parseWhen("in 30 min", NOW).due, NOW + 1800000); assert.equal(parseWhen("in 3d", NOW).due, NOW + 3 * 86400000); });
test("tomorrow / today / weekday / iso", () => {
  assert.equal(fmtIst(parseWhen("tomorrow 9am", NOW).due), "2026-12-17 09:00 IST");
  assert.equal(fmtIst(parseWhen("today 18:30", NOW).due), "2026-12-16 18:30 IST");
  assert.equal(fmtIst(parseWhen("friday 4pm", NOW).due), "2026-12-18 16:00 IST");
  assert.equal(fmtIst(parseWhen("2026-12-20 09:30", NOW).due), "2026-12-20 09:30 IST");
  assert.equal(fmtIst(parseWhen("tomorrow", NOW).due), "2026-12-17 09:00 IST");
});
test("a time that passed today is refused or rolls", () => {
  assert.equal(parseWhen("today 9am", NOW), null);
  assert.equal(fmtIst(parseWhen("daily 9am", NOW).due), "2026-12-17 09:00 IST");
});
test("recurrence", () => {
  assert.equal(parseWhen("weekdays 9am", NOW).recur, "weekdays");
  const fri = Date.UTC(2026, 11, 18, 3, 30);
  assert.equal(fmtIst(nextDue(fri, "weekdays")), "2026-12-21 09:00 IST");
  assert.equal(nextDue(fri, null), null);
});
test("garbage", () => { assert.equal(parseWhen("", NOW), null); assert.equal(parseWhen("whenever", NOW), null); });
