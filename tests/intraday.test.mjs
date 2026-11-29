import test from "node:test";
import assert from "node:assert/strict";
import { sessionSlot, isSessionOpen, newBook, addTick, bookRows, resample, chartBars, barTime, chunkRows, mergeRows, quoteFrom, marketState, marketOf } from "../engine/intraday.js";
import { encodeRows, decodeRows, createLive } from "../server/lib/live.mjs";

// 2026-11-30 is a Monday. 09:15 IST = 03:45 UTC; 09:30 ET (EST, UTC-5) = 14:30 UTC.
const IST = (h, m, s = 0) => Date.UTC(2026, 10, 30, h - 5, m - 30, s);
const ET = (h, m, s = 0) => Date.UTC(2026, 10, 30, h + 5, m, s);

test("session slots follow each exchange's own clock and hours", () => {
  assert.deepEqual(sessionSlot("IN", IST(9, 15)), { date: "2026-11-30", slot: 0 });
  assert.deepEqual(sessionSlot("IN", IST(10, 2, 30)), { date: "2026-11-30", slot: 47 });
  assert.equal(sessionSlot("IN", IST(9, 14, 59)), null);
  assert.deepEqual(sessionSlot("IN", IST(15, 30, 20)), { date: "2026-11-30", slot: 374 });   // the closing minute joins the last bar
  assert.equal(sessionSlot("IN", IST(15, 31)), null);
  assert.deepEqual(sessionSlot("US", ET(9, 30)), { date: "2026-11-30", slot: 0 });
  assert.deepEqual(sessionSlot("US", ET(16, 0, 1)), { date: "2026-11-30", slot: 389 });
  assert.equal(isSessionOpen("US", ET(12, 0)), true);
  assert.equal(isSessionOpen("IN", Date.UTC(2026, 10, 29, 6, 0)), false);                    // a Sunday
  assert.equal(marketOf({ country: "India" }), "IN");
  assert.equal(marketOf({ country: "Germany" }), null);
});

test("ticks become 1-minute OHLCV bars; the first volume reading is only a baseline", () => {
  const b = newBook();
  addTick(b, "IN", { ms: IST(9, 15, 2), price: 100, cumVol: 5000 });
  addTick(b, "IN", { ms: IST(9, 15, 30), price: 103, cumVol: 5600 });
  addTick(b, "IN", { ms: IST(9, 15, 50), price: 99, cumVol: 6000 });
  addTick(b, "IN", { ms: IST(9, 16, 5), price: 101, cumVol: 6500 });
  assert.equal(addTick(b, "IN", { ms: IST(9, 16, 1), price: 500, cumVol: 1 }), false);   // older than the last one
  assert.equal(addTick(b, "IN", { ms: IST(9, 16, 10), price: 0 }), false);
  assert.deepEqual(bookRows(b), [[0, 100, 103, 99, 99, 1000], [1, 101, 101, 101, 101, 500]]);
});

test("resampling groups minutes from the open and keeps open, high, low, close and volume", () => {
  const rows = [[0, 10, 11, 9, 10.5, 100], [1, 10.5, 12, 10, 11, 50], [4, 11, 11.5, 10.8, 11.2, 20], [5, 11.2, 11.3, 11, 11.1, 10]];
  assert.deepEqual(resample(rows, 5), [[0, 10, 12, 9, 11.2, 170], [5, 11.2, 11.3, 11, 11.1, 10]]);
  assert.deepEqual(resample(rows, 1), rows);
});

test("bar times are the exchange's wall clock, sessions follow each other", () => {
  assert.equal(barTime("IN", "2026-11-30", 0), Date.UTC(2026, 10, 30, 9, 15) / 1000);
  const bars = chartBars("US", [{ date: "2026-11-27", rows: [[0, 1, 1, 1, 1, 5]] }, { date: "2026-11-30", rows: [[60, 2, 3, 1, 2.5, 7]] }], 1);
  assert.deepEqual(bars.map((x) => x.time), [Date.UTC(2026, 10, 27, 9, 30) / 1000, Date.UTC(2026, 10, 30, 10, 30) / 1000]);
  assert.equal(bars[1].volume, 7);
});

test("storage chunks, merge and the float32 round trip", () => {
  const rows = [[0, 1, 2, 0.5, 1.5, 10], [14, 1, 1, 1, 1, 1], [15, 2, 2, 2, 2, 2]];
  const ch = chunkRows(rows, 15);
  assert.deepEqual([...ch.keys()], [0, 1]);
  assert.deepEqual(mergeRows([[0, 9, 9, 9, 9, 9], [3, 1, 1, 1, 1, 1]], [[0, 1, 2, 0.5, 1.5, 10]]), [[0, 1, 2, 0.5, 1.5, 10], [3, 1, 1, 1, 1, 1]]);
  const back = decodeRows(encodeRows([[7, 1382.6, 1383.15, 1381.9, 1382.65, 123456]]));
  assert.equal(back[0][0], 7);
  assert.ok(Math.abs(back[0][4] - 1382.65) < 0.001);
  assert.equal(back[0][5], 123456);
});

test("quotes imply the previous close; a market is live only while open with a fresh feed", () => {
  const q = quoteFrom({ price: 110, changeFrac: 0.1, ms: 1, volume: 5, currency: "INR" });
  assert.ok(Math.abs(q.prevClose - 100) < 1e-9);
  assert.ok(Math.abs(q.change - 10) < 1e-9);
  assert.ok(Math.abs(q.changePct - 10) < 1e-9);
  const t = IST(11, 0);
  assert.equal(marketState("IN", t - 30_000, t).live, true);
  assert.equal(marketState("IN", t - 10 * 60_000, t).live, false);
});

test("the live poller replays both feeds in time order and stores finished chunks", async () => {
  const id = "11111111-1111-4111-8111-111111111111";
  let clock = IST(9, 40);
  const writes = [];
  const pool = {
    async query(sql, args) {
      if (/from prices/.test(sql)) return { rows: [
        { id, p: 100, pu: 1.2, currency: "INR", c: 0.01, v: null, ms: IST(9, 15, 5) },
        { id, p: 102, pu: 1.22, currency: "INR", c: 0.03, v: null, ms: IST(9, 31, 5) },
      ] };
      if (/from india_live_prices/.test(sql)) return { rows: [{ symbol: "ABC", v: 1000, ms: IST(9, 15, 6) }, { symbol: "ABC", v: 1600, ms: IST(9, 31, 6) }] };
      if (/insert into tas_intraday/.test(sql)) { writes.push(args); return { rows: [] }; }
      if (/from tas_intraday/.test(sql)) return { rows: [] };
      if (/from instruments/.test(sql)) return { rows: [] };
      return { rows: [] };
    },
  };
  const data = { facade: async () => ({ secs: [{ id, symbol: "ABC", country: "India" }] }) };
  const live = createLive({ pool, data, log: () => {}, now: () => clock });
  await live.loadMaps();
  await live.poll();
  const qs = live.getQuotes([id]);
  assert.equal(qs.quotes[id].price, 102);
  assert.equal(qs.quotes[id].volume, 1600);
  const out = await live.bars(id, { tf: 1, days: 1 });
  assert.deepEqual(out.bars.map((b) => [b.open, b.close, b.volume]), [[100, 100, 0], [102, 102, 600]]);
  await live.flush();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][3], [0]);          // only the finished first chunk (09:15-09:30); 09:31 is still open
  clock = IST(16, 0);
  await live.flush();
  assert.deepEqual(writes[1][3], [1]);          // after the close the rest (09:30-09:45 chunk) is written
});
