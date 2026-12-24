import test from "node:test";
import assert from "node:assert/strict";
import { TOURS, tourKeyFor, searchGuide, routeOf } from "../src/lib/guide/tours.js";
import { NAV } from "../src/lib/nav.js";
import { greeting } from "../src/lib/guide/bus.js";

const PAGES = NAV.flatMap(([, items]) => items.map(([k]) => k)).filter((k) => !["agent", "admin", "data"].includes(k));

test("every page in the menu has a demonstration", () => {
  const missing = PAGES.filter((k) => !TOURS[k] && !TOURS[tourKeyFor({ page: k.split("?")[0].split("/")[0], args: k.split("?")[0].split("/").slice(1), query: Object.fromEntries(new URLSearchParams(k.split("?")[1] || "")) })]);
  assert.deepEqual(missing, []);
});

test("every step has a target, a title and words, and a known action", () => {
  for (const [k, t] of Object.entries(TOURS)) {
    assert.ok(t.steps.length >= 1, k);
    for (const s of t.steps) {
      assert.ok(s.target && s.title && s.body, `${k}: ${JSON.stringify(s)}`);
      assert.ok(s.act == null || ["click", "toggle", "pick", "try", "sort", "zoom", "choose", "point"].includes(s.act) || s.act.startsWith("type "), `${k}: ${s.act}`);
    }
  }
});

test("a demonstration never presses something that saves, deletes, sends, buys or generates", () => {
  for (const [k, t] of Object.entries(TOURS)) for (const s of t.steps) if (s.act && s.act !== "point") assert.ok(!/btn:.*(save|delete|remove|send|buy|sell|generate|create|new|clear|place|reset|import|post|link)/i.test(s.target), `${k}: ${s.target}`);
});

test("the words never give advice", () => {
  for (const [k, t] of Object.entries(TOURS)) for (const s of t.steps) assert.ok(!/\b(you should (buy|sell)|strong buy|will (rise|fall)|guaranteed)\b/i.test(`${s.title} ${s.body}`), `${k}: ${s.title}`);
});

test("typing finds the section people mean", () => {
  const first = (q) => searchGuide(q).slice(0, 4).map((r) => r.key || r.k);
  assert.ok(first("xirr").includes("portfolio"), first("xirr"));
  assert.ok(first("option chain").includes("dchain"), first("option chain"));
  assert.ok(first("heatmap").includes("heatmap"), first("heatmap"));
  assert.ok(first("mutual fund").some((k) => k?.startsWith("dmf")), first("mutual fund"));
  assert.equal(searchGuide("zzzzqqq").length, 0);
});

test("routes fill the stock of the demonstration", () => {
  assert.ok(!routeOf("stock", { id: "abc", symbol: "X" }).includes("{"));
});

test("the greeting follows the clock", () => {

  const at = (h) => String(greeting(new Date(2026, 11, 24, h, 5)));
  assert.match(at(8), /morning/i); assert.match(at(14), /afternoon/i); assert.match(at(19), /evening/i);
});
