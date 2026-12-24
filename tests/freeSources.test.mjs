import test from "node:test";
import assert from "node:assert/strict";
import { insiderNet, insiderText, onMarket } from "../engine/insider.js";
import { macroCards, realRate, REPO } from "../engine/indiaMacro.js";
test("insider money counts market trades only", () => {
  const rows = [{ symbol: "A", side: "Buy", mode: "Market Purchase", value: 2e7, qty: 1000, cat: "Promoters", at: "2026-12-01" }, { symbol: "A", side: "Sell", mode: "Off Market", value: 9e7, qty: 10, at: "2026-12-02" }, { symbol: "A", side: "Sell", mode: "Market Sale", value: 5e6, qty: 5, at: "2026-12-03" }];
  const [x] = insiderNet(rows); assert.equal(x.net, 1.5e7); assert.equal(x.n, 2); assert.equal(onMarket(rows[1]), false);
  assert.equal(insiderText(rows[0]), "A promoter bought 1,000 shares worth ₹2.0 Cr on the market");
});
test("macro cards carry the last figure, the one before and a year ago; the repo rate runs to today", () => {
  const c = macroCards([{ k: "cpi", d: "2025-11-30", v: 0.7 }, { k: "cpi", d: "2026-11-30", v: 6.17 }, { k: "cpi", d: "2026-10-31", v: 6.1 }], "2026-12-25"), cpi = c.find((x) => x.key === "cpi"), repo = c.find((x) => x.key === "repo");
  assert.deepEqual([cpi.last, cpi.prev, cpi.yearAgo], [6.17, 6.1, 0.7]); assert.deepEqual([repo.last, repo.prev, repo.date, repo.yearAgo], [6, 5.5, "2026-12-04", 5.25]);
  assert.ok(Math.abs(realRate(c) + 0.17) < 1e-9); assert.ok(REPO.every((r, i) => !i || r[0] > REPO[i - 1][0]));
});
import { turnsOf, questionsFrom, findIn, pieces } from "../engine/callText.js";
test("a transcript is cut into turns, the questions part is found, words and marks are placed", () => {
  const t = "ABC Limited Q2 call. Total income: 500. Moderator: Good day and welcome. Rajesh Rao: Thank you. We grew sales by 12%. Our plant in Gujarat opens in March. Moderator: We will now begin the question and answer session. Anita Shah: What about margins? Rajesh Rao: Margins should hold. Moderator: Thank you all.";
  const x = turnsOf(t); assert.deepEqual(x.map((y) => y.who), ["", "Moderator", "Rajesh Rao", "Moderator", "Anita Shah", "Rajesh Rao", "Moderator"]); assert.equal(questionsFrom(x), 3);
  assert.deepEqual(findIn(x, "gujarat plant"), [2]); assert.deepEqual(findIn(x, '"margins should"'), [5]);
  assert.deepEqual(pieces("We grew sales by 12%.", [{ quote: "sales", id: 1 }]).map((p) => p.t), ["We grew ", "sales", " by 12%."]);
  assert.ok(turnsOf("word ".repeat(900)).length > 1);
});
