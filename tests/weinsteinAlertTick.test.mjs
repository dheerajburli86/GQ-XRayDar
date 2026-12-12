// The server's alert tick for Weinstein rules, on an in-memory stand-in for tas_alert_event:
// first sight is silent, an event fires once per week, "aligned" is announced only when it starts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine } from "../server/lib/alerts.mjs";

function fakeWorld(rules) {
  const events = [];
  let id = 0;
  const pool = {
    async query(sql, p = []) {
      if (/from tas_user u join tas_user_doc r/.test(sql) && /alerts\.rules/.test(sql)) return { rows: [{ id: "u1", email: "a@b.c", telegram_chat_id: 1, settings: {}, role: "analyst", rules, watchlists: {} }] };
      if (/deriv\.alerts/.test(sql)) return { rows: [] };
      if (/^\s*insert into tas_alert_event/.test(sql)) {
        const [user, rule, inst, key, payload, delivered] = p;
        if (events.some((e) => e.user === user && e.rule === rule && e.inst === inst && e.key === key)) return { rows: [] };
        events.push({ id: ++id, user, rule, inst, key, payload: JSON.parse(payload), silent: JSON.parse(delivered).seeded === true });
        return { rows: [{ id }] };
      }
      if (/instrument_id = '__seed__'/.test(sql)) return { rows: events.filter((e) => e.user === p[0] && e.rule === p[1] && e.inst === "__seed__").map(() => ({ "?column?": 1, fired_at: new Date() })) };
      if (/and bar_key = \$4/.test(sql)) return { rows: events.filter((e) => e.user === p[0] && e.rule === p[1] && e.inst === p[2] && e.key === p[3]).map(() => ({ "?column?": 1 })) };
      if (/^\s*update tas_alert_event/.test(sql)) return { rows: [] };
      return { rows: [] };
    },
  };
  return { pool, events };
}
const sec = { id: "s1", symbol: "AAA", country: "India", assetClass: "Stock" };
const state = (asOf, w) => ({ rows: [{ id: "s1", sec, snap: { asOf, wein: w } }], secById: new Map([["s1", sec]]), info: { asOf } });

test("Weinstein alert tick: seed silently, then once a week, aligned only when it starts", async () => {
  const rules = [{ id: "r2a", kind: "weinstein", event: "s2a", target: {}, enabled: true }, { id: "rok", kind: "weinstein", event: "aligned", target: {}, enabled: true }];
  const { pool, events } = fakeWorld(rules);
  let st = state("2026-12-02", { st: 2, since: "2026-10-01", s2a: true, ok: true, mrsM: 5, score: 3 });
  const sent = [];
  const eng = createAlertEngine({ cfg: { alertMaxInstruments: 500 }, pool, data: { get: async () => st, api: {} }, telegram: { enabled: true, send: async (_, html) => sent.push(html) }, push: { enabled: false }, log: () => {} });
  const r1 = await eng.tick();
  assert.equal(r1.fired, 0, "first sight is silent");
  assert.ok(events.filter((e) => e.inst === "s1").every((e) => e.silent));
  // same week again: nothing new
  st = state("2026-12-04", { st: 2, since: "2026-10-01", s2a: true, ok: true, mrsM: 5, score: 3 });
  assert.equal((await eng.tick()).fired, 0);
  // next week: still aligned (quiet), a new 2A fires
  st = state("2026-12-09", { st: 2, since: "2026-10-01", s2a: true, ok: true, mrsM: 6, score: 4 });
  const r3 = await eng.tick();
  assert.equal(r3.fired, 1);
  assert.match(sent.at(-1), /2A breakout/);
  // a week not aligned, then aligned again: announced
  st = state("2026-12-16", { st: 2, since: "2026-10-01", s2a: false, ok: false, mrsM: 6, score: 4 });
  assert.equal((await eng.tick()).fired, 0);
  st = state("2026-12-23", { st: 2, since: "2026-10-01", s2a: false, ok: true, mrsM: 7, score: 5 });
  const r5 = await eng.tick();
  assert.equal(r5.fired, 1);
  assert.match(sent.at(-1), /top-down aligned/);
});
