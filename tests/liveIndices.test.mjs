import { test } from "node:test";
import assert from "node:assert/strict";
import { fmpSymbolFor, parseQuote, createLiveIndices } from "../server/lib/liveIndices.mjs";

test("symbols: FMP rows keep their FMP spelling, Massive codes are crosswalked, unknown I: codes are not guessed", () => {
  assert.equal(fmpSymbolFor({ symbol: "I:NDX", provider: "fmp", provider_symbol: "^NDX" }), "^NDX");
  assert.equal(fmpSymbolFor({ symbol: "I:COMP", provider: "massive", provider_symbol: "I:COMP" }), "^IXIC");
  assert.equal(fmpSymbolFor({ symbol: "I:XYZ", provider: "massive" }), null);
  assert.equal(fmpSymbolFor({ symbol: "^FTSE" }), "^FTSE");
});

test("parseQuote: change from previous close, else from the stated percentage; bad prints refused", () => {
  assert.ok(Math.abs(parseQuote({ price: 110, previousClose: 100 }).chg - 0.1) < 1e-12);
  assert.ok(Math.abs(parseQuote({ price: 101, changePercentage: 1 }).chg - 0.01) < 1e-12);
  assert.equal(parseQuote({ price: 0 }), null);
  assert.equal(parseQuote({ price: "x" }), null);
  assert.equal(parseQuote({ price: 5, timestamp: 1_700_000_000 }).ms, 1_700_000_000_000);
});

test("poll: ingests answered indices, rejects a >25% jump, lists the unanswered", async () => {
  const got = [];
  const pool = { query: async () => ({ rows: [
    { id: "a", symbol: "^GSPC", provider: "fmp", provider_symbol: "^GSPC", last_close: 7000 },
    { id: "b", symbol: "^FTSE", provider: null, provider_symbol: null, last_close: 10000 },
    { id: "c", symbol: "^N225", provider: null, provider_symbol: null, last_close: 50000 },
  ] }) };
  const fetchImpl = async () => ({ ok: true, json: async () => [
    { symbol: "^GSPC", price: 7035, previousClose: 7000, timestamp: 1_800_000_000 },
    { symbol: "^FTSE", price: 20000, previousClose: 10000, timestamp: 1_800_000_000 },
  ] });
  const li = createLiveIndices({ pool, live: { ingest: (...a) => (got.push(a), true) }, apiKey: "k", fetchImpl, log: () => {} });
  await li.poll();
  assert.equal(got.length, 1);
  assert.equal(got[0][0], "a");
  assert.ok(Math.abs(got[0][2] - 0.005) < 1e-12);
  const s = li.status();
  assert.equal(s.rejected, 1);
  assert.deepEqual(s.unanswered, ["^N225"]);
});
