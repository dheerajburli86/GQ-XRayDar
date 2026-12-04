// The live derivatives server module against a fake Kite (no network, no WebSocket).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createKiteDeriv, sessionState } from "../server/lib/kiteDeriv.mjs";

const CSV = `instrument_token,exchange_token,tradingsymbol,name,last_price,expiry,strike,tick_size,lot_size,instrument_type,segment,exchange
256265,1,NIFTY 50,NIFTY 50,0,,0,0,0,EQ,INDICES,NSE
11001,1,NIFTY26DECFUT,"NIFTY",0,2026-12-29,0,0.1,75,FUT,NFO-FUT,NFO
11002,2,NIFTY26D0826000CE,"NIFTY",0,2026-12-08,26000,0.05,75,CE,NFO-OPT,NFO
11003,3,NIFTY26D0826000PE,"NIFTY",0,2026-12-08,26000,0.05,75,PE,NFO-OPT,NFO
13001,7,CRUDEOIL26DECFUT,"CRUDEOIL",0,2026-12-18,0,1,100,FUT,MCX-FUT,MCX`;
const NOW = Date.parse("2026-12-04T11:00:00+05:30");
const Q = { "NSE:NIFTY 50": [256265, 26040, 26000, 0, null], "NFO:NIFTY26DECFUT": [11001, 26100, 26050, 900, 5000], "NFO:NIFTY26D0826000CE": [11002, 120, 100, 750, 3000], "NFO:NIFTY26D0826000PE": [11003, 80, 90, 1500, 4000], "MCX:CRUDEOIL26DECFUT": [13001, 6000, 5900, 100, 800] };

test("module runs end to end on a fake Kite", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const u = new URL(url);
    if (u.pathname === "/instruments") return new Response(CSV);
    if (u.pathname === "/quote") {
      const data = {};
      const byTok = Object.fromEntries(Object.values(Q).map((q, i) => [String(q[0]), Object.keys(Q)[i]]));
      for (const k0 of u.searchParams.getAll("i")) { const k = byTok[k0] || k0; const q = Q[k]; if (q) data[k] = { instrument_token: q[0], last_price: q[1], ohlc: { open: q[2], high: q[1], low: q[2], close: q[2] }, volume: q[3], oi: q[4], last_trade_time: "2026-12-04 10:59:00", depth: { buy: [{ price: q[1] - 1, quantity: 75, orders: 1 }], sell: [{ price: q[1] + 1, quantity: 75, orders: 1 }] } }; }
      return Response.json({ status: "success", data });
    }
    return new Response("{}", { status: 404 });
  };
  const pool = { query: async () => ({ rows: [] }) };
  const kd = createKiteDeriv({ pool, fetchImpl, log: () => {}, now: () => NOW, cfg: { enabled: true, staticToken: "t", apiKey: "k", budget: 9000, stream: false } });
  assert.equal(sessionState(NOW).NFO.open, true);
  await kd._test.tick();
  await kd._test.tick();
  const st = kd.status();
  assert.equal(st.lastError, null, st.lastError);
  assert.equal(st.exchanges.NFO.contracts, 3); assert.equal(st.exchanges.MCX.futures, 1);
  const u = kd.underlyings();
  const n = u.find((x) => x.und === "NIFTY");
  assert.equal(n.spot, 26040); assert.equal(n.pcrOi, 4000 / 3000); assert.ok(n.atmIv > 0);
  assert.ok(u.find((x) => x.und === "MCX:CRUDEOIL").fut === 6000);
  const ch = kd.chain("NIFTY");
  assert.equal(ch.options.find((o) => o.cp === 1).bid, 119);
  const f = kd.futures();
  assert.equal(f.find((x) => x.und === "NIFTY").basis.toFixed(4), (26100 / 26040 - 1).toFixed(4));
  assert.ok(Array.isArray(kd.unusual()));
  assert.deepEqual(kd.tape().prints, []);
  assert.equal(kd.contract(11002).quote.ltp, 120);
  assert.ok(calls.some((c) => c.includes("/quote?")));
  kd.stop();
});

test("off hours: the board is Friday's session and that session is stored once", async () => {
  const SAT = Date.parse("2026-12-05T01:30:00+05:30");
  const fetchImpl = async (url) => {
    const u = new URL(url);
    if (u.pathname === "/instruments") return new Response(CSV);
    if (u.pathname === "/quote") {
      const data = {};
      const byTok = Object.fromEntries(Object.values(Q).map((q, i) => [String(q[0]), Object.keys(Q)[i]]));
      for (const k0 of u.searchParams.getAll("i")) { const k = byTok[k0] || k0; const q = Q[k]; if (q) data[k] = { instrument_token: q[0], last_price: q[1], ohlc: { open: q[2], high: q[1], low: q[2], close: q[2] }, volume: q[3], oi: q[4], last_trade_time: "2026-12-04 15:29:59" }; }
      return Response.json({ status: "success", data });
    }
    return new Response("{}", { status: 404 });
  };
  const inserts = [];
  const pool = { query: async (sql, params) => { if (/insert into tas_deriv_snapshot/.test(sql)) inserts.push(params); return { rows: [] }; } };
  const kd = createKiteDeriv({ pool, fetchImpl, log: () => {}, now: () => SAT, cfg: { enabled: true, staticToken: "t", apiKey: "k", budget: 9000, stream: false } });
  for (let i = 0; i < 4; i++) await kd._test.tick();
  assert.equal(kd.status().lastError, null);
  const dates = inserts.flatMap((p) => p.filter((_, j) => j % 7 === 2));
  assert.ok(dates.length > 0 && dates.every((d) => d === "2026-12-04"), JSON.stringify(dates));
  const n = inserts.length;
  for (let i = 0; i < 3; i++) await kd._test.tick();
  assert.equal(inserts.length, n, "stored once");
  const ch = kd.chain("NIFTY");
  assert.equal(ch.date, "2026-12-04");
  assert.equal(ch.options.find((o) => o.cp === 1).vol, 750);
  kd.stop();
});
