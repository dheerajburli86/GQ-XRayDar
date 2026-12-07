import test from "node:test";
import assert from "node:assert/strict";
import { sessionsFromBars, openingRange, orbSession, orbLevels, orbStats, exchangeState, marketSessions, EXCHANGES, fmtMinutes } from "../engine/openingRange.js";
import { barTime } from "../engine/intraday.js";

// 1-minute rows [slot, o, h, l, c, v]; 09:15 IST is slot 0
const mk = (closes, start = 100) => closes.map((c, i) => { const o = i ? closes[i - 1] : start; return [i, o, Math.max(o, c) + 0.2, Math.min(o, c) - 0.2, c, 10]; });

test("opening range is the high / low of the first n minutes, and is 'complete' only once a later bar exists", () => {
  const rows = mk([100, 101, 102, 101, 100, 101]);
  const or = openingRange(rows, 5);
  assert.equal(or.high, 102.2);
  assert.equal(or.low, 99.8);
  assert.equal(or.complete, true);
  assert.equal(openingRange(rows.slice(0, 5), 5).complete, false);
  assert.equal(openingRange([], 5), null);
});

test("up breakout needs a CLOSE above the range high; a poke with a close back inside is not a breakout", () => {
  const poke = mk([100, 101, 102, 101, 100, 101]);
  poke.push([6, 101, 103.5, 100.5, 101.5, 10]); // wick through 102.2, close inside
  assert.equal(orbSession(poke, 5).breakout, null);
  assert.equal(orbSession(poke, 5).status, "inside");
  const up = mk([100, 101, 102, 101, 100, 101, 103, 104, 105]);
  const r = orbSession(up, 5);
  assert.equal(r.breakout, "up");
  assert.equal(r.breakoutSlot, 6);
  assert.equal(r.status, "above");
  assert.equal(r.failed, false);
});

test("extension targets are measured in multiples of the range from the broken edge", () => {
  const rows = mk([100, 101, 102, 101, 100, 101, 103, 104, 105, 107]);
  const r = orbSession(rows, 5);
  const range = r.range; // 102.2 - 99.8 = 2.4
  assert.ok(Math.abs(range - 2.4) < 1e-9);
  // best high after the break is about 107.2: 107.2 - 102.2 = 5 = 2.08 ranges
  assert.equal(r.targetsHit[1], true);
  assert.equal(r.targetsHit[2], true);
  assert.ok(r.maxExt > 2);
});

test("a break that closes the day back inside the range is flagged failed; a retest is detected", () => {
  const rows = mk([100, 101, 102, 101, 100, 101, 103, 104, 102.5, 101, 101.5]);
  const r = orbSession(rows, 5);
  assert.equal(r.breakout, "up");
  assert.equal(r.failed, true);
  assert.equal(r.retest, true);
  assert.equal(r.status, "inside");
});

test("down breakout, and both edges broken names the one that came first", () => {
  const down = mk([100, 101, 102, 101, 100, 101, 99, 98]);
  assert.equal(orbSession(down, 5).breakout, "down");
  const both = mk([100, 101, 102, 101, 100, 99, 103, 97]);
  const r = orbSession(both, 5);
  assert.equal(r.brokeBoth, true);
  assert.equal(r.breakout, "down");
});

test("a range still forming is never reported as a breakout", () => {
  const r = orbSession(mk([100, 101, 102]), 5);
  assert.equal(r.status, "forming");
  assert.equal(r.breakout, null);
});

test("levels and stats", () => {
  const r = orbSession(mk([100, 101, 102, 101, 100, 101, 103, 104, 105]), 5);
  const lv = orbLevels(r, [1]);
  assert.deepEqual(lv.map((l) => l.key), ["orh", "orl", "orm", "up1", "dn1"]);
  assert.ok(Math.abs(lv[3].price - (r.high + r.range)) < 1e-9);
  assert.deepEqual(orbLevels({ range: 0 }), []);
  const flat = orbSession(mk([100, 100, 100, 100, 100, 100, 100]), 5);
  const s = orbStats([r, orbSession(mk([100, 101, 102, 101, 100, 101, 99, 98]), 5), flat, orbSession(mk([100, 101]), 5)]);
  assert.equal(s.sessions, 3);
  assert.equal(s.up, 1);
  assert.equal(s.down, 1);
  assert.equal(s.none, 1);
});

test("chart bars are grouped into sessions by their exchange-local date and minute since the open", () => {
  const bars = [0, 1, 2].map((s) => ({ time: barTime("IN", "2026-12-07", s), open: 100, high: 101, low: 99, close: 100, volume: 1 }))
    .concat([{ time: barTime("IN", "2026-12-08", 0), open: 5, high: 6, low: 4, close: 5, volume: 1 }]);
  const s = sessionsFromBars("IN", bars);
  assert.equal(s.length, 2);
  assert.equal(s[0].date, "2026-12-07");
  assert.deepEqual(s[0].rows.map((r) => r[0]), [0, 1, 2]);
  // a bar before the open is dropped
  assert.equal(sessionsFromBars("IN", [{ time: barTime("IN", "2026-12-07", -5), open: 1, high: 1, low: 1, close: 1 }]).length, 0);
});

test("market sessions: India open Monday 11:51 IST, closed on Saturday, pre-open at 09:05", () => {
  const nse = EXCHANGES.find((e) => e.key === "NSE");
  const at = (iso) => Date.parse(iso);
  const open = exchangeState(nse, at("2026-12-07T11:51:00+05:30"));
  assert.equal(open.state, "open");
  assert.equal(open.minutesToChange, 15 * 60 + 30 - (11 * 60 + 51));
  assert.equal(exchangeState(nse, at("2026-12-07T09:05:00+05:30")).state, "pre");
  const sat = exchangeState(nse, at("2026-12-05T11:00:00+05:30"));
  assert.equal(sat.state, "closed");
  assert.equal(sat.minutesToChange, 2 * 1440 - 11 * 60 + 9 * 60 + 15); // Monday 09:15
  const after = exchangeState(nse, at("2026-12-07T16:00:00+05:30"));
  assert.equal(after.state, "closed");
  assert.equal(after.minutesToChange, 1440 - 16 * 60 + 9 * 60 + 15);
});

test("lunch break (Tokyo) and a Sunday-Thursday week (Saudi)", () => {
  const tse = EXCHANGES.find((e) => e.key === "TSE");
  assert.equal(exchangeState(tse, Date.parse("2026-12-07T12:00:00+09:00")).state, "break");
  assert.equal(exchangeState(tse, Date.parse("2026-12-07T10:00:00+09:00")).state, "open");
  const sa = EXCHANGES.find((e) => e.key === "TADAWUL");
  assert.equal(exchangeState(sa, Date.parse("2026-12-06T11:00:00+03:00")).state, "open"); // Sunday
  assert.equal(exchangeState(sa, Date.parse("2026-12-11T11:00:00+03:00")).state, "closed"); // Friday
});

test("New York follows daylight saving: 09:30 local is open in July and in December", () => {
  const ny = EXCHANGES.find((e) => e.key === "NYSE");
  assert.equal(exchangeState(ny, Date.parse("2026-07-08T09:31:00-04:00")).state, "open");
  assert.equal(exchangeState(ny, Date.parse("2026-12-08T09:31:00-05:00")).state, "open");
  assert.equal(exchangeState(ny, Date.parse("2026-12-08T09:29:00-05:00")).state, "closed");
});

test("marketSessions lists every exchange, open ones first; fmtMinutes", () => {
  const list = marketSessions(Date.parse("2026-12-07T06:30:00Z"));
  assert.equal(list.length, EXCHANGES.length);
  const firstClosed = list.findIndex((x) => x.state !== "open");
  assert.ok(list.slice(firstClosed).every((x) => x.state !== "open"));
  assert.equal(fmtMinutes(45), "45m");
  assert.equal(fmtMinutes(125), "2h 05m");
  assert.equal(fmtMinutes(3000), "2d 2h");
});
