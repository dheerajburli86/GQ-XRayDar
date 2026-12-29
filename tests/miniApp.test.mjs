import test from "node:test";
import assert from "node:assert/strict";
import { pickQuote } from "../engine/liveQuote.js";
import { createMiniApp } from "../server/lib/miniApp.mjs";
import { createAppLogin } from "../server/lib/appLogin.mjs";
const bars = [{ date: "2026-12-24", close: 100 }, { date: "2026-12-25", close: 110 }];
test("a live price counts only while the market trades; after that the official close", () => {
  const live = { price: 121, prevClose: 1 };
  assert.deepEqual([pickQuote({ bars, currency: "INR", live, liveDate: "2026-12-28", marketLive: true })].map((q) => [q.price, q.prevClose, q.live])[0], [121, 110, true]);
  assert.equal(pickQuote({ bars, currency: "INR", live, liveDate: "2026-12-25", marketLive: false }).price, 110);
  assert.equal(pickQuote({ bars, currency: "INR" }).prevClose, 100); assert.equal(pickQuote({ bars: [], currency: "INR" }), null);
});
const A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
test("the small app shows a person's portfolios with cash, watchlists and prices", async () => {
  const pool = { query: async (sql, p) => ({ rows: /cross join lateral/.test(sql) ? p[0].map((id) => ({ id, d: bars.map((x) => x.date), c: [100, 110] })) : /from tas_fx/.test(sql) ? p[0].map((currency) => ({ currency, d: ["2026-01-01"], rate: [0.01] })) : [] }) };
  const secs = [{ id: A, symbol: "AAA", name: "Alpha", country: "India", currency: "INR", universe: "india_stocks", capUsd: 2 }, { id: B, symbol: "BBB", name: "Beta", country: "United States", currency: "USD", universe: "us_stocks", capUsd: 1 }];
  const docs = { portfolios: [{ id: "p", name: "Mine", base: "INR", cashAccount: true, txs: [{ id: 1, date: "2026-02-01", type: "cash_in", amount: 30000 }, { id: 2, date: "2026-02-02", type: "buy", ref: `s:${A}`, qty: 100, price: 100 }, { id: 3, date: "2026-02-02", type: "buy", ref: `s:${B}`, qty: 1, price: 100 }] }], watchlists: { w: { name: "Tech", ids: [B, "h:x"] } } };
  const app = createMiniApp({ pool, data: { api: { barsMany: async (ids) => new Map(ids.map((id) => [id, { time: ["2026-02-02", ...bars.map((x) => x.date)], close: [100, 100, 110] }])) }, get: async () => ({ secs, secById: new Map(secs.map((s) => [s.id, s])) }) }, live: { getQuotes: () => ({ markets: { IN: { live: true } }, quotes: { [A]: { price: 121, asOf: Date.parse("2026-12-28T06:00:00Z") } } }) }, userdata: { allDocs: async () => docs }, now: () => Date.parse("2026-12-28T06:00:10Z") });
  const v = await app.view("u"), p = v.portfolios[0];
  assert.equal(p.cash, 10000); assert.equal(Math.round(p.value), 12100 + 11000 + 10000); assert.equal(p.rows.at(-1).symbol, "Cash"); assert.ok(Math.abs(p.rows.reduce((a, r) => a + r.weight, 0) - 1) < 1e-9);
  assert.equal(p.rows[0].live, true);
  // 30,000 paid in; at the end 33,100: total profit 3,100 and a time-weighted return of 10.33%, the live price included
  assert.equal(Math.round(p.total), 3100); assert.ok(Math.abs(p.twr - 3100 / 30000) < 1e-9, String(p.twr)); assert.equal(p.since, "2026-02-01"); assert.equal(Math.round(p.day), 1100 + 1000); assert.equal(v.watchlists[0].items.length, 1); assert.equal(v.watchlists[0].items[0].pct.toFixed(2), "0.10");
  docs.portfolios[0].txs.shift(); docs.portfolios[0].id = "q"; const n = (await app.view("u2")).portfolios[0]; // no deposit entered: the shares by themselves, never "minus" cash
  assert.equal(n.cash, null); assert.ok(Math.abs(n.twr - 3100 / 20000) < 1e-9, String(n.twr)); assert.equal(n.noDeposit, true); assert.equal(Math.round(n.value), 12100 + 11000); assert.ok(n.rows.every((r) => r.weight <= 1 && !r.cash));
  assert.equal((await app.search("al")).items[0].symbol, "AAA"); await assert.rejects(app.search("a"), /2 letters/);
});
test("app sign-in: a wrong password is said plainly and nothing of the answer leaks", async () => {
  const mk = (status, body) => createAppLogin({ cfg: { authUrl: "https://a", authAnonKey: "k" }, limiter: { check() {} }, phoneLogin: async () => ({ access_token: "p" }), fetchImpl: async () => ({ ok: status < 400, status, json: async () => body }) });
  assert.deepEqual(await mk(200, { access_token: "t", refresh_token: "r", expires_in: 9, user: { email: "x" } }).login({ login: "a@b.c", password: "x" }), { access_token: "t", refresh_token: "r", expires_in: 9 });
  await assert.rejects(mk(400, { error_code: "invalid_credentials", msg: "secret" }).login({ login: "a@b.c", password: "x" }), /Wrong email or password/); await assert.rejects(mk(401, { message: "Invalid API key" }).login({ login: "a@b.c", password: "x" }), /refused the request/); assert.equal((await mk(200, {}).login({ login: "+911", password: "x" })).access_token, "p"); assert.throws(() => mk(200, {}).refresh({}), /no session/);
});
test("the order a person sets in the small app is kept, and a new portfolio stands last", async () => {
  const docs = { portfolios: [{ id: "a", name: "A", txs: [] }, { id: "b", name: "B", txs: [] }, { id: "c", name: "C", txs: [] }], watchlists: { x: { name: "X", ids: [] }, y: { name: "Y", ids: [] } } };
  const app = createMiniApp({ pool: { query: async () => ({ rows: [] }) }, data: { api: { barsMany: async () => new Map() }, get: async () => ({ secs: [], secById: new Map() }) }, live: { getQuotes: () => ({ quotes: {}, markets: {} }) }, userdata: { allDocs: async () => docs, getDoc: async (_u, k, f) => docs[k] ?? f, putDoc: async (_u, k, v) => { docs[k] = v; } } });
  const names = async () => { const v = await app.view("u"); return [v.portfolios.map((p) => p.name).join(""), v.watchlists.map((w) => w.name).join("")]; };
  assert.deepEqual(await names(), ["ABC", "XY"]); await app.setOrder("u", { pf: ["c", "a"] }); assert.deepEqual(await names(), ["CAB", "XY"]);
  await app.setOrder("u", { wl: ["y", "x"], other: 1 }); assert.deepEqual(await names(), ["CAB", "YX"]); assert.deepEqual(docs["mini.order"], { pf: ["c", "a"], wl: ["y", "x"] }); assert.equal(docs.portfolios[0].id, "a");
});
