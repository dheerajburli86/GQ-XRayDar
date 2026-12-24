import test from "node:test";
import assert from "node:assert/strict";
import { industryTags, whyMatched, listSummary } from "../engine/peerTags.js";
import { fundMoves } from "../engine/fundHolders.js";
import { FIELD, testCondition } from "../engine/fields.js";
test("figures against the sector's middle company; too few peers gives no tag", () => {
  const peers = [10, 12, 14, 16, 18].map((roe) => ({ flat: { roe, pe: 20 } })), t = Object.fromEntries(industryTags({ roe: 25, pe: 20.5, netMargin: 5 }, peers).map((x) => [x.key, x]));
  assert.equal(t.roe.tag, "Above industry"); assert.equal(t.roe.tone, "g"); assert.equal(t.roe.beat, 100); assert.equal(t.pe.tag, "In line"); assert.equal(t.netMargin.tag, null);
});
test("why a stock matched, with its own value", () => {
  const row = { flat: { ret3M: 12 }, sec: { sector: "IT" }, snap: { rets: { "3M": 12 } } }, c = [{ field: "ret3M", op: ">=", value: 5 }];
  const w = whyMatched(row, c, FIELD, testCondition); assert.equal(w.length, 1); assert.equal(w[0].want, 5);
  assert.deepEqual(listSummary([row, row], c, FIELD).sectors, [{ sector: "IT", n: 2, pct: 100 }]);
});
test("fund moves are grouped by company", () => {
  const kind = "MutualFundsOrUTI", r = fundMoves([{ symbol: "A", kind, pct: 3, prev: 2 }, { symbol: "A", kind, pct: 1.5, prev: null }, { symbol: "A", kind, pct: null, prev: 1.2 }], "Mutual fund");
  assert.deepEqual([r[0].up, r[0].added, r[0].left, r[0].net], [1, 1, 1, 1.3]);
});
