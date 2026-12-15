import test from "node:test";
import assert from "node:assert/strict";
import { parseWatchlistImport } from "../server/lib/watchlistImport.mjs";

test("a CSV with date and price columns carries them into the list", () => {
  const r = parseWatchlistImport("Symbol,Date,Price,Target\nTCS,2026-11-03,3500.5,4200\nINFY,03/11/2026,1500,", (s) => s);
  assert.equal(r.items[0].addedAt, "2026-11-03"); assert.equal(r.items[0].addedPrice, 3500.5); assert.equal(r.items[0].target, 4200);
  assert.equal(r.items[1].addedAt, "2026-11-03"); assert.equal(r.items[1].addedPrice, 1500);
  assert.equal(parseWatchlistImport("TCS, INFY", (s) => s).items.length, 2);
});
