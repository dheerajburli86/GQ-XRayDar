import test from "node:test";
import assert from "node:assert/strict";
import { createFmpExtra, normInsider, normSegments, normEarnings } from "../server/lib/fmpExtra.mjs";

test("normalisers", () => {
  const i = normInsider([{ transactionDate: "2026-11-02", transactionType: "P-Purchase", securitiesTransacted: 100, price: 10, reportingName: "A" }, { transactionDate: "2026-11-03", transactionType: "S-Sale", securitiesTransacted: 5, price: 2 }, { transactionDate: "2026-11-04", transactionType: "G-Gift" }]);
  assert.deepEqual(i.map((x) => [x.side, x.value]), [["buy", 1000], ["sell", 10]]);
  const s = normSegments([{ "2023-09-30": { A: 10, B: 5 } }, { "2024-09-28": { A: 12, B: 0, C: 8 } }]);
  assert.equal(s.date, "2024-09-28"); assert.deepEqual(s.rows.map((x) => x.name), ["A", "C"]);
  assert.equal(normEarnings([{ date: "2026-10-30", epsActual: 1.2 }, { date: "bad" }]).length, 1);
});
test("provider failure becomes an error note, symbol is validated, results are cached", async () => {
  let n = 0;
  const f = createFmpExtra({ key: () => "K", fetchImpl: async () => { n++; return { ok: true, json: async () => [{ transactionDate: "2026-11-02", transactionType: "P", securitiesTransacted: 1, price: 1 }] }; } });
  assert.equal((await f.insider("AAPL")).rows.length, 1); await f.insider("AAPL"); assert.equal(n, 1);
  await assert.rejects(() => f.insider("A B;"), /bad symbol/);
  const bad = createFmpExtra({ key: () => "K", fetchImpl: async () => ({ ok: false, status: 402 }) });
  assert.match((await bad.earnings("AAPL")).error, /402/);
  await assert.rejects(() => createFmpExtra({ key: () => "" }).insider("AAPL"), /FMP_API_KEY/);
  await assert.rejects(() => f.calendar("2026-01-01", "2026-12-31"), /62 days/);
});
