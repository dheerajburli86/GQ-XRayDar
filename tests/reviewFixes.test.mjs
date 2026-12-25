// Pins the faults found in the code review of 25 Dec 2026.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAlertEngine } from "../server/lib/alerts.mjs";
import { isGlocomField } from "../engine/audienceFilter.js";
import { isBuy, onMarket, insiderNet, insiderText } from "../engine/insider.js";
import { placeOf } from "../engine/revenueMix.js";
import { splitNew, tradeResolver } from "../server/lib/tradeResolve.mjs";
import { webhookAllowed } from "../server/lib/channels.mjs";

test("one person's broken rule does not stop the alerts of the people after them", async () => {
  const seen = new Set(); let id = 0;
  const good = [{ id: "r", kind: "weinstein", event: "s2a", target: {}, enabled: true }];
  const bad = [{ id: "x", kind: "weinstein", event: "s2a", enabled: true, get target() { throw new Error("broken"); } }];
  const pool = { async query(sql, p = []) {
    if (/from tas_user u join tas_user_doc r/.test(sql) && /alerts\.rules/.test(sql)) return { rows: [["u1", bad], ["u2", good]].map(([i, rules]) => ({ id: i, email: `${i}@b.c`, telegram_chat_id: i, settings: {}, role: "analyst", rules, watchlists: {} })) };
    if (/^\s*insert into tas_alert_event/.test(sql)) { const k = p.slice(0, 4).join("|"); if (seen.has(k)) return { rows: [] }; seen.add(k); return { rows: [{ id: ++id }] }; }
    if (/instrument_id = '__seed__'/.test(sql)) return { rows: [...seen].some((k) => k.startsWith(`${p[0]}|${p[1]}|__seed__`)) ? [{ fired_at: new Date() }] : [] };
    if (/and bar_key = \$4/.test(sql)) return { rows: seen.has(p.slice(0, 4).join("|")) ? [{}] : [] };
    return { rows: [] };
  } };
  const sec = { id: "s1", symbol: "AAA", country: "India", assetClass: "Stock" };
  const at = (asOf) => ({ rows: [{ id: "s1", sec, snap: { asOf, wein: { st: 2, since: "2026-10-01", s2a: true, ok: true, mrsM: 5, score: 3 } } }], secById: new Map([["s1", sec]]), info: { asOf } });
  let st = at("2026-12-02"); const sent = [];
  const eng = createAlertEngine({ cfg: { alertMaxInstruments: 500 }, pool, data: { get: async () => st, api: {} }, telegram: { enabled: true, send: async (to) => sent.push(to) }, push: { enabled: false }, log() {} });
  await eng.tick(); st = at("2026-12-09"); await eng.tick();
  assert.deepEqual(sent, ["u2"]);
});

test("every field that carries a GLOCOM band or rank is known as one, ordinary fields are not", () => {
  for (const k of ["glocom", "locomCode", "industryGlocomRank", "industryRankJump1W", "sectorGlocom", "sectorRankJump1D"]) assert.ok(isGlocomField(k), k);
  for (const k of ["rsiD", "score", "industryGroup", "sector", "rsRankSector", "capUsd"]) assert.ok(!isGlocomField(k), k);
});

test("a filing that says both bought and sold is shown but not counted; block deals count", () => {
  const mix = { symbol: "A", mode: "Market Sale", side: "Buy", qty: 10, value: 1e7, at: "2026-12-01" }, block = { symbol: "B", mode: "Block Deal", side: "Sell", qty: 5, value: 2e7, at: "2026-12-01" };
  assert.ok(isBuy(mix) && !onMarket(mix)); assert.match(insiderText(mix), /filed a trade of/);
  assert.deepEqual(insiderNet([mix, block]).map((x) => [x.symbol, x.net]), [["B", -2e7]]);
});

test("Taiwan is not counted as China", () => { assert.equal(placeOf("Taiwan"), "Rest of Asia"); assert.equal(placeOf("China"), "China"); assert.equal(placeOf("China and Taiwan"), "China"); });

test("a webhook may not point inside our own network", () => {
  for (const u of ["https://db.railway.internal/x", "https://[fd00::1]/", "https://100.64.0.1/", "https://10.0.0.1/", "https://localhost./", "http://example.com/"]) assert.ok(!webhookAllowed(u), u);
  assert.ok(webhookAllowed("https://hooks.example.com/a")); assert.ok(webhookAllowed("https://localhosting.example.com/a"));
});

test("an order filled in three equal parts is three trades; the same file again adds nothing; two files of one trade add it once", () => {
  const t = (s) => ({ date: "2026-12-01", type: "buy", ref: "s:a", qty: 10, price: 100, _s: s });
  const one = splitNew([t(0), t(0), t(0)], []); assert.equal(one.fresh.length, 3);
  assert.equal(splitNew([t(0), t(0), t(0)], one.fresh).fresh.length, 0);
  assert.equal(splitNew([t(0), t(0), t(0)], one.fresh.slice(1)).fresh.length, 1);
  assert.equal(splitNew([t(0), t(1)], []).fresh.length, 1);
});

test("a share bought long ago at a fifth of today's price is still found when the file names its exchange", () => {
  const r = tradeResolver([{ id: "i", symbol: "AAA", country: "India", assetClass: "Stock" }], { closeOf: () => 1000 });
  assert.equal(r({ symbol: "AAA", exchange: "NSE", price: 50 }), "s:i");
  assert.equal(r({ symbol: "AAA", exchange: "NYSE", price: 50 }), null); // another company with the same ticker
  assert.equal(r({ symbol: "AAA", price: 50 }), null);
});
