import test from "node:test";
import assert from "node:assert/strict";
import { sameSymbolTicks } from "../server/lib/live.mjs";

const sym = { in1: "META", us1: "META", us2: "AAPL", gl1: "SMR", in2: "SMR", us3: "HAL", in3: "HAL" };
const isIndia = (id) => id.startsWith("in");

test("an India tick copied to the same symbol in another market is left out; real trades stay", () => {
  const rows = [
    { id: "in1", p: 6.69, ms: 1000 }, { id: "us1", p: 6.69, ms: 1000 },   // the copy
    { id: "us2", p: 250, ms: 1000 },                                       // another symbol
    { id: "in2", p: 75, ms: 2000 }, { id: "gl1", p: 2.95, ms: 2000 },      // same symbol and time, its own price
    { id: "in3", p: 5727, ms: 3000 }, { id: "us3", p: 30.3, ms: 9000 },
  ];
  assert.deepEqual([...sameSymbolTicks(rows, (id) => sym[id], isIndia)], ["us1"]);
});
