// The server tick for the portfolio drift alert: first sight is silent, it fires when a holding moves outside its band, and only once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine } from "../server/lib/alerts.mjs";

test("drift alert: seeds silently, fires once on the move outside the band", async () => {
  const events = [], sent = [];
  const pf = { id: "p1", name: "Mine", targets: { "s:s1": 50, "s:s2": 50 }, txs: [{ id: "a", type: "buy", ref: "s:s1", qty: 10, price: 100, date: "2026-12-01", ccy: "INR" }, { id: "b", type: "buy", ref: "s:s2", qty: 10, price: 100, date: "2026-12-01", ccy: "INR" }] };
  const rules = [{ id: "d1", kind: "drift", portfolioId: "p1", points: 5, enabled: true }];
  const pool = { async query(sql, p = []) {
    if (/from tas_user u join tas_user_doc r/.test(sql) && /alerts\.rules/.test(sql)) return { rows: [{ id: "u1", email: "a@b.c", telegram_chat_id: 1, settings: {}, role: "analyst", rules, portfolios: [pf] }] };
    if (/^\s*insert into tas_alert_event/.test(sql)) {
      const [user, rule, inst, key, payload, delivered] = p;
      if (events.some((e) => e.rule === rule && e.inst === inst && e.key === key)) return { rows: [] };
      events.push({ user, rule, inst, key, payload: JSON.parse(payload), silent: JSON.parse(delivered).seeded === true });
      return { rows: [{ id: events.length }] };
    }
    if (/like 'pms:%'/.test(sql)) return { rows: events.map((e) => ({ instrument_id: e.inst, state: e.payload.state })).reverse().filter((x, i, a) => a.findIndex((y) => y.instrument_id === x.instrument_id) === i) };
    return { rows: [] };
  } };
  const sec = (id) => ({ id, symbol: id.toUpperCase(), sector: "IT", country: "India" });
  const state = (asOf, a, b) => ({ rows: [], secById: new Map([["s1", sec("s1")], ["s2", sec("s2")]]), rowById: new Map([["s1", { sec: sec("s1"), flat: { closeUsd: a } }], ["s2", { sec: sec("s2"), flat: { closeUsd: b } }]]), info: { asOf } });
  let st = state("2026-12-02", 1, 1);
  const eng = createAlertEngine({ cfg: { alertMaxInstruments: 500 }, pool, data: { get: async () => st, api: {} }, telegram: { enabled: true, send: async (_, html) => sent.push(html) }, push: { enabled: false, send: async () => {} }, log: () => {} });
  assert.equal((await eng.tick()).fired, 0, "first sight is silent");
  st = state("2026-12-03", 2, 1); // 67% against a 50% target
  assert.ok((await eng.tick()).fired >= 1, "moving outside the band fires");
  assert.match(sent.join(" "), /Weight drifted/);
  const n = sent.length;
  st = state("2026-12-04", 2, 1);
  assert.equal((await eng.tick()).fired, 0, "still outside: no repeat");
  assert.equal(sent.length, n);
});
