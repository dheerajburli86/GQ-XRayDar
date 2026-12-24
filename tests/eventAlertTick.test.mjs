// The server's alert tick for the intraday, raw-material and theme rules, on an in-memory stand-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine } from "../server/lib/alerts.mjs";

const UUID = "11111111-1111-1111-1111-111111111111";
test("intraday, raw-material and theme alerts fire once and theme is silent on first sight", async () => {
  const events = [], rules = [
    { id: "i", kind: "intraday", watchlistId: "w", events: { orbUp: true }, enabled: true },
    { id: "m", kind: "raw", watchlistId: "w", pct: 5, enabled: true },
    { id: "t", kind: "theme", theme: "Defence", enabled: true },
  ];
  const today = new Date().toISOString().slice(0, 10), days = [6, 5, 4, 3, 2, 0].map((k) => new Date(Date.now() - k * 864e5).toISOString().slice(0, 10));
  let filing = 1;
  const pool = { async query(sql, p = []) {
    if (/from tas_user u join tas_user_doc r/.test(sql) && /alerts\.rules/.test(sql)) return { rows: [{ id: "u1", email: "a@b.c", telegram_chat_id: 1, settings: { alertsHindi: true }, role: "analyst", rules, watchlists: { w: { name: "My", ids: [UUID] } } }] };
    if (/^\s*insert into tas_alert_event/.test(sql)) { const [u, rule, inst, key] = p; if (events.some((e) => e.rule === rule && e.inst === inst && e.key === key)) return { rows: [] }; events.push({ id: events.length + 1, u, rule, inst, key }); return { rows: [{ id: events.length }] }; }
    if (/instrument_id = '__seed__'/.test(sql)) return { rows: events.filter((e) => e.rule === p[1] && e.inst === "__seed__").map(() => ({ x: 1 })) };
    if (/from tas_extra_series/.test(sql)) return { rows: [{ symbol: "BZUSD", dates: days, close: [100, 100, 100, 100, 100, 112] }] };
    if (/from tas_filing/.test(sql)) return { rows: [{ id: String(filing), iid: UUID, symbol: "AAA", at: `${today} 10:00`, cat: "Order won", text: "An order" }] };
    return { rows: [] };
  } };
  const sec = { id: UUID, symbol: "AAA", country: "India", assetClass: "Stock", subIndustry: "Paints" };
  const sent = [], bar = (c, h = c, l = c) => ({ open: c, high: h, low: l, close: c, volume: 1 });
  const eng = createAlertEngine({ cfg: { alertMaxInstruments: 500 }, pool, data: { get: async () => ({ rows: [], rowById: new Map(), secById: new Map([[UUID, sec]]), info: { asOf: today } }), api: {} }, telegram: { enabled: true, send: async (_, h) => sent.push(h) }, push: { enabled: false }, log: () => {},
    liveBars: async () => ({ state: { open: true }, sessions: [today], bars: [bar(10, 11, 9), bar(10, 11, 9), bar(10, 11, 9), bar(10), bar(12)] }), business: { search: async () => ({ rows: [{ id: UUID }] }) } });
  const first = await eng.tick();
  assert.ok(events.some((e) => e.rule === "i" && e.key.startsWith("intra:")));
  assert.ok(events.some((e) => e.rule === "t" && e.key === "theme:1"));
  assert.ok(!sent.join("").includes("An order"), "what was already filed is not announced");
  filing = 2;
  const second = await eng.tick();
  assert.equal(second.fired, 1);
  assert.match(sent.at(-1), /An order/);
  assert.ok(first.fired >= 1);
});
