import { test } from "node:test";
import assert from "node:assert/strict";
import { createExchangeHistory } from "../server/lib/exchangeHistory.mjs";

const ID = "11111111-1111-1111-1111-111111111111";
// kite tokens: low byte 1 = NSE, 4 = BSE (token >> 8 is the exchange's own code)
const NSE_TOKEN = (738561n << 8n) | 1n, BSE_TOKEN = (500325n << 8n) | 4n;
function fakePool(inst) {
  const bars = new Map(); let meta = null; const log = [];
  return { log, bars, get meta() { return meta; }, async query(text, params = []) {
    log.push(text.replace(/\s+/g, " ").slice(0, 60));
    if (/from instruments/.test(text)) return { rows: [inst] };
    if (/from tas_alt_meta/.test(text)) return { rows: meta ? [meta] : [] };
    if (/insert into tas_alt_bars/.test(text)) { for (const x of JSON.parse(params[2])) bars.set(x.date, x); return { rows: [] }; }
    if (/count\(\*\)/.test(text)) { const d = [...bars.keys()].sort(); return { rows: [{ n: d.length, a: d[0], b: d.at(-1) }] }; }
    if (/insert into tas_alt_meta/.test(text)) { meta = { fetched_at: new Date().toISOString(), symbol: params[2], source: "FMP", rows: params[3] ?? 0, first_date: params[4], last_date: params[5], error: params.length === 4 && typeof params[3] === "string" ? params[3] : null }; return { rows: [] }; }
    if (/from tas_alt_bars/.test(text)) return { rows: [...bars.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).map((x) => ({ d: x.date, open: x.open, high: x.high, low: x.low, close: x.close, volume: x.volume })) };
    return { rows: [] };
  } };
}
const fmp = (map) => async (url) => { const sym = decodeURIComponent(new URL(url).searchParams.get("symbol")); const rows = map[sym]; return { ok: true, json: async () => rows || [] }; };

test("an NSE-stored stock: BSE is the other exchange, fetched as SYMBOL.BO and kept", async () => {
  const pool = fakePool({ id: ID, symbol: "RELIANCE", name: "Reliance", isin: "INE002A01018", universe: "india_stocks", kt: String(NSE_TOKEN), ktb: String(BSE_TOKEN), ktn: null });
  const asked = [];
  const f = async (u) => { asked.push(new URL(u).searchParams.get("symbol")); return fmp({ "RELIANCE.BO": [{ date: "2026-12-16", open: 1, high: 3, low: 0.5, close: 2, volume: 10 }, { date: "2026-12-15", open: 1, high: 2, low: 1, close: 1.5, volume: 5 }] })(u); };
  const h = createExchangeHistory({ pool, fetchImpl: f, fmpKey: () => "k", log: () => {} });
  const o = await h.options(ID);
  assert.deepEqual([o.stored, o.alt, o.dual], ["NSE", "BSE", true]);
  const b = await h.bars(ID, "BSE");
  assert.deepEqual(asked, ["RELIANCE.BO"]); assert.deepEqual(b.time, ["2026-12-15", "2026-12-16"]); assert.equal(b.exchange, "BSE"); assert.equal(b.close[1], 2);
  await h.bars(ID, "BSE"); assert.equal(asked.length, 1); // fresh: served from the table, no second fetch
  await assert.rejects(() => h.bars(ID, "NSE"), /already stored/);
});

test("a BSE-stored stock falls back to the scrip code, and a missing history is reported not invented", async () => {
  const pool = fakePool({ id: ID, symbol: "TINYCO-BE", name: "Tiny", isin: null, universe: "india_stocks", kt: String(BSE_TOKEN), ktb: null, ktn: String(NSE_TOKEN) });
  const asked = [];
  const f = async (u) => { asked.push(new URL(u).searchParams.get("symbol")); return fmp({})(u); };
  const h = createExchangeHistory({ pool, fetchImpl: f, fmpKey: () => "k", log: () => {} });
  assert.equal((await h.options(ID)).alt, "NSE");
  await assert.rejects(() => h.bars(ID, "NSE"), /no NSE history/);
  assert.deepEqual(asked, ["TINYCO.NS"]);
});

test("not dual-listed, not an Indian stock, bad input, no key", async () => {
  const solo = fakePool({ id: ID, symbol: "SOLO", name: "Solo", isin: null, universe: "india_stocks", kt: String(NSE_TOKEN), ktb: null, ktn: null });
  const h = createExchangeHistory({ pool: solo, fetchImpl: fmp({}), fmpKey: () => "k", log: () => {} });
  assert.equal((await h.options(ID)).dual, false);
  await assert.rejects(() => h.bars(ID, "BSE"), /not listed on both/);
  await assert.rejects(() => h.options("not-an-id"), /not an instrument id/);
  const us = fakePool({ id: ID, symbol: "AAPL", name: "Apple", isin: null, universe: "us_stocks", kt: null, ktb: null, ktn: null });
  assert.equal((await createExchangeHistory({ pool: us, fmpKey: () => "k" }).options(ID)).stored, null);
  const dual = fakePool({ id: ID, symbol: "X", name: "X", isin: null, universe: "india_stocks", kt: String(NSE_TOKEN), ktb: String(BSE_TOKEN), ktn: null });
  await assert.rejects(() => createExchangeHistory({ pool: dual, fmpKey: () => "" }).bars(ID, "BSE"), /FMP_API_KEY/);
});
