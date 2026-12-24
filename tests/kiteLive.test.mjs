import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInstruments, groupUnderlyings, planStream, chunkTokens, parseTicks, quoteToTick, mergeQuote, tradeBetween, isBlock, findSweeps, liveDay, liveSummary, unusualLive, liveYearFrac, undKey, splitUndKey } from "../engine/deriv/kiteLive.js";
import { enrichChain } from "../engine/deriv/chain.js";

const CSV = `instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
256265,1001,NIFTY 50,NIFTY 50,0,,0,0,0,EQ,INDICES,NSE
738561,2885,RELIANCE,RELIANCE,0,,0,0.05,1,EQ,NSE,NSE
11001,1,NIFTY26DECFUT,"NIFTY",0,2026-12-29,0,0.1,75,FUT,NFO-FUT,NFO
11002,2,NIFTY26D0826000CE,"NIFTY",0,2026-12-08,26000,0.05,75,CE,NFO-OPT,NFO
11003,3,NIFTY26D0826000PE,"NIFTY",0,2026-12-08,26000,0.05,75,PE,NFO-OPT,NFO
11004,4,NIFTY26D0826100CE,"NIFTY",0,2026-12-08,26100,0.05,75,CE,NFO-OPT,NFO
11005,5,NIFTY26NOV26000CE,"NIFTY",0,2026-11-25,26000,0.05,75,CE,NFO-OPT,NFO
12001,6,RELIANCE26DECFUT,"RELIANCE",0,2026-12-29,0,0.1,500,FUT,NFO-FUT,NFO
13001,7,CRUDEOIL26DECFUT,"CRUDEOIL",0,2026-12-18,0,1,100,FUT,MCX-FUT,MCX
13002,8,CRUDEOIL26DEC6000CE,"CRUDEOIL",0,2026-12-16,6000,0.1,100,CE,MCX-OPT,MCX
14001,9,USDINR26DECFUT,"USDINR",0,2026-12-29,0,0.0025,1000,FUT,CDS-FUT,CDS`;

test("instrument list: derivatives kept, expired dropped, spots indexed", () => {
  const { contracts, spots } = parseInstruments(CSV, "2026-12-04");
  assert.equal(contracts.length, 8);
  assert.ok(!contracts.some((c) => c.expiry === "2026-11-25"));
  assert.equal(spots.get("NSE:NIFTY 50").index, true);
  const u = groupUnderlyings(contracts, spots);
  assert.equal(u.get("NIFTY").kind, "index");
  assert.equal(u.get("NIFTY").spot.token, 256265);
  assert.equal(u.get("RELIANCE").spot.token, 738561);
  assert.equal(u.get("MCX:CRUDEOIL").kind, "commodity");
  assert.equal(u.get("MCX:CRUDEOIL").spot, null);
  assert.equal(u.get("CDS:USDINR").kind, "currency");
  assert.deepEqual(splitUndKey("MCX:CRUDEOIL"), { exch: "MCX", name: "CRUDEOIL" });
  assert.equal(undKey("NFO", "NIFTY"), "NIFTY");
  assert.throws(() => parseInstruments("a,b\n1,2"), /missing/);
});

test("stream plan: spots and futures first, options near the money, within budget", () => {
  const { contracts, spots } = parseInstruments(CSV, "2026-12-04");
  const u = groupUnderlyings(contracts, spots);
  const plan = planStream(u, (x) => (x.und === "NIFTY" ? 26040 : x.und === "MCX:CRUDEOIL" ? 6000 : 100));
  assert.ok(plan.indexOf(256265) < plan.indexOf(11001));
  assert.ok(plan.indexOf(11001) < plan.indexOf(11002));
  assert.equal(new Set(plan).size, plan.length);
  assert.equal(planStream(u, () => 26000, 4).length, 4);
  assert.deepEqual(chunkTokens([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

function fullPacket(token, f) {
  const b = Buffer.alloc(184);
  const w = (o, v) => b.writeInt32BE(Math.round(v), o);
  w(0, token); w(4, f.ltp * 100); w(8, f.lq); w(12, f.atp * 100); w(16, f.vol); w(20, 1000); w(24, 2000);
  w(28, 100 * 100); w(32, 110 * 100); w(36, 90 * 100); w(40, 95 * 100); w(44, 1764822600); w(48, f.oi); w(52, f.oi + 10); w(56, f.oi - 10); w(60, 1764822601);
  for (let i = 0; i < 10; i++) { const o = 64 + i * 12; w(o, 50 + i); w(o + 4, (i < 5 ? f.ltp - 0.5 - i * 0.05 : f.ltp + 0.5 + (i - 5) * 0.05) * 100); b.writeInt16BE(i + 1, o + 8); }
  return b;
}
test("binary ticks: full packet with depth, index packet, heartbeat", () => {
  const p = fullPacket(11002 << 8 | 2, { ltp: 101.25, lq: 75, atp: 100.5, vol: 1500, oi: 9000 });
  const idx = Buffer.alloc(32); idx.writeInt32BE(256265 << 8 | 9, 0); idx.writeInt32BE(2604050, 4); idx.writeInt32BE(2600000, 20); idx.writeInt32BE(1764822601, 28);
  const msg = Buffer.concat([Buffer.from([0, 2, 0, 184]), p, Buffer.from([0, 32]), idx]);
  const [t, i] = parseTicks(msg);
  assert.equal(t.ltp, 101.25); assert.equal(t.vol, 1500); assert.equal(t.oi, 9000); assert.equal(t.close, 95);
  assert.equal(t.depth.b[0][0], 100.75); assert.equal(t.depth.s[0][0], 101.75); assert.equal(t.depth.b[0][1], 50); assert.equal(t.depth.s[4][2], 10);
  assert.equal(t.ltt, 1764822600000);
  assert.equal(i.ltp, 26040.5); assert.equal(i.close, 26000);
  assert.deepEqual(parseTicks(Buffer.from([0])), []);
  // currency segment divides by 1e7
  const c = Buffer.alloc(8); c.writeInt32BE((14001 << 8) | 3, 0); c.writeInt32BE(895000000, 4);
  assert.equal(parseTicks(Buffer.concat([Buffer.from([0, 1, 0, 8]), c]))[0].ltp, 89.5);
});

test("REST quote maps to the tick shape; a light packet keeps depth", () => {
  const q = quoteToTick({ instrument_token: 5, last_price: 10, volume: 7, oi: 3, ohlc: { close: 9 }, last_trade_time: "2026-12-04 10:00:00", depth: { buy: [{ price: 9.9, quantity: 10, orders: 1 }], sell: [{ price: 10.1, quantity: 5, orders: 2 }] } });
  assert.equal(q.close, 9); assert.equal(q.ltt, Date.parse("2026-12-04T10:00:00+05:30")); assert.deepEqual(q.depth.s[0], [10.1, 5, 2]);
  const m = mergeQuote(q, { token: 5, ltp: 10.2 }, "ws", 1);
  assert.equal(m.ltp, 10.2); assert.deepEqual(m.depth, q.depth); assert.equal(m.src, "ws");
});

test("tape: size from volume added, side from the previous quote, blocks, sweeps", () => {
  const prev = { ltp: 100, vol: 1000, depth: { b: [[99.5, 10, 1]], s: [[100.5, 10, 1]] } };
  assert.equal(tradeBetween(prev, { ltp: 100.5, vol: 1150, ltt: 5 }).side, 1);
  assert.equal(tradeBetween(prev, { ltp: 99.5, vol: 1075, ltt: 5 }).side, -1);
  const mid = tradeBetween(prev, { ltp: 100.2, vol: 1075, ltt: 5 });
  assert.equal(mid.side, 1); assert.equal(mid.how, "tick"); assert.equal(mid.qty, 75);
  assert.equal(tradeBetween(prev, { ltp: 101, vol: 1000 }), null);
  assert.ok(isBlock({ lot: 75, type: "CE" }, { qty: 75 * 60, px: 1 }));
  assert.ok(!isBlock({ lot: 75, type: "CE" }, { qty: 75, px: 100 }));
  const pr = [26000, 26100, 26200].map((k, i) => ({ und: "NIFTY", expiry: "2026-12-08", cp: 1, strike: k, side: 1, t: 1000 + i * 300, qty: 750, px: 50 }));
  const sw = findSweeps([...pr, { und: "NIFTY", expiry: "2026-12-08", cp: 1, strike: 26300, side: 1, t: 9000, qty: 75, px: 5 }]);
  assert.equal(sw.length, 1); assert.deepEqual(sw[0].strikes, [26000, 26100, 26200]); assert.equal(sw[0].premium, 750 * 50 * 3);
});

test("live day feeds the chain analytics, including today's expiry", () => {
  const { contracts, spots } = parseInstruments(CSV, "2026-12-08");
  const u = groupUnderlyings(contracts, spots).get("NIFTY");
  const now = Date.parse("2026-12-08T11:00:00+05:30");
  const quotes = new Map([
    [256265, { ltp: 26040, close: 26000 }],
    [11001, { ltp: 26100, close: 26050, vol: 900, oi: 5000, ltt: now }],
    [11002, { ltp: 120, close: 100, vol: 750, oi: 3000, ltt: now, depth: { b: [[119, 75, 1]], s: [[121, 75, 1]] } }],
    [11003, { ltp: 80, close: 90, vol: 0, oi: 4000, depth: { b: [[79, 75, 1]], s: [[81, 75, 1]] } }],
  ]);
  const day = liveDay(u, quotes, new Map([[11002, 2500]]), now);
  assert.equal(day.spot, 26040); assert.equal(day.live, true);
  const pe = day.options.find((o) => o.token === 11003);
  assert.equal(pe.settle, 80); assert.equal(pe.vol, 0);
  assert.equal(day.options.find((o) => o.token === 11002).chgOi, 500);
  const s = liveSummary(day);
  assert.equal(s.pcrOi, 4000 / 3000); assert.ok(s.atmIv > 0); assert.equal(s.nearExpiry, "2026-12-08");
  const ch = enrichChain(day);
  assert.equal(ch.expiries[0].expiry, "2026-12-08");
  const ce = ch.expiries[0].rows.find((r) => r.strike === 26000).ce;
  assert.ok(ce.iv > 0 && ce.bidIv > 0 && ce.askIv > ce.bidIv);
  assert.ok(Math.abs(liveYearFrac("NFO", "2026-12-08", now) * 365 * 24 - 4.5) < 1e-6);
  const un = unusualLive(day, { minVolOi: 0.2, minTurnover: 1e12 });
  assert.equal(un.length, 1); assert.match(un[0].why[0], /OI/);
});

test("Kite F&O OI in units is turned into contracts; prevClose after the close comes from the stored session", async () => {
  const { liveDay, liveSummary, oiUnitFactor } = await import("../engine/deriv/kiteLive.js");
  const lot = 65;
  const opts = [];
  for (let i = 0; i < 10; i++) opts.push({ token: 100 + i, expiry: "2026-12-09", strike: 25000 + i * 50, cp: i % 2 ? -1 : 1 });
  const u = { und: "NIFTY", exch: "NFO", lot, futures: [{ token: 1, expiry: "2026-12-30" }], options: opts, spot: null };
  const quotes = new Map();
  quotes.set(1, { ltp: 25800, close: 25800, oi: 65 * 1000, vol: 65 * 10, ltt: Date.parse("2026-12-04T15:29:00+05:30") });
  for (const o of opts) quotes.set(o.token, { ltp: 100, close: 100, oi: 65 * 200, vol: 65 * 5, ltt: Date.parse("2026-12-04T15:29:00+05:30") });
  // previous session from NSE's chain, already in contracts
  const prev = new Map([[1, 900], ...opts.map((o) => [o.token, 150])]);
  assert.equal(oiUnitFactor([...u.futures, ...u.options], (c) => quotes.get(c.token).oi, lot), lot);
  assert.equal(oiUnitFactor([...u.futures, ...u.options], (c) => prev.get(c.token), lot), 1);
  const at = Date.parse("2026-12-04T15:30:00+05:30");
  const day = liveDay(u, quotes, prev, at, { closed: true, prevPx: new Map([[1, 25700]]) });
  assert.equal(day.futures[0].oi, 1000);
  assert.equal(day.futures[0].chgOi, 100);
  assert.equal(day.futures[0].vol, 10);
  assert.equal(day.futures[0].prevClose, 25700);
  const s = liveSummary(day);
  assert.equal(s.ceChgOi, 5 * 50);
  assert.ok(Math.abs(s.futChg - (25800 / 25700 - 1)) < 1e-12);
  // no previous OI at all: the change is unknown, not 0
  assert.equal(liveSummary(liveDay(u, quotes, new Map(), at)).ceChgOi, null);
});

test("a changed lot size still reads as units, and a session stored in units comes back in contracts", async () => {
  const { oiUnitFactor, inContracts } = await import("../engine/deriv/kiteLive.js");
  const mk = (f) => Array.from({ length: 100 }, (_, i) => ({ strike: i, oi: f(i), vol: 40, chgOi: -20 }));
  const sensex = mk((i) => (i % 5 === 0 ? 10 * (2 * i + 1) : 20 * (i + 1))); // a fifth still in steps of the old lot of 10
  assert.equal(oiUnitFactor(sensex, (o) => o.oi, 20), 20);
  assert.equal(oiUnitFactor(mk((i) => i * 7 + 3), (o) => o.oi, 20), 1);
  const d = inContracts({ lot: 20, futures: [], options: sensex });
  assert.equal(d.options[1].oi, 2); assert.equal(d.options[1].vol, 2); assert.equal(d.options[1].chgOi, -1);
  const same = { lot: 20, futures: [], options: mk((i) => i * 7 + 3) }; assert.equal(inContracts(same), same);
});
