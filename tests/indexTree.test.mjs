import test from "node:test";
import assert from "node:assert/strict";
import { buildTree, pathTo } from "../src/lib/indexTree.js";

const it = (scopeKey, name = scopeKey) => ({ scopeKey, name });
const items = [it("G", "Global"), it("R:Europe"), it("R:Asia"), it("M:Emerging"), it("C:France"), it("C:Germany"), it("C:India"),
  it("C:India|S:Financials"), it("C:India|K:Large"), it("C:India|S:Financials|K:Large"), it("R:Europe|S:Energy"), it("G|S:Energy")];
const region = new Map([["France", "Europe"], ["Germany", "Europe"], ["India", "Asia"]]);
const cls = new Map([["India", "Emerging"]]);

test("countries sit under their region (and classification), sectors and sizes under the country", () => {
  const t = buildTree(items, region, cls);
  const names = (k) => (t.kids.get(k) || []).map((x) => x.scopeKey);
  assert.deepEqual(names("G").slice(0, 3), ["R:Asia", "R:Europe", "M:Emerging"]);
  assert.ok(names("G").includes("G|S:Energy"));
  assert.deepEqual(names("R:Europe"), ["C:France", "C:Germany", "R:Europe|S:Energy"]);
  assert.deepEqual(names("R:Asia"), ["C:India"]);
  assert.deepEqual(names("M:Emerging"), ["C:India"]);
  assert.deepEqual(names("C:India"), ["C:India|K:Large", "C:India|S:Financials"]);
  assert.deepEqual(names("C:India|S:Financials"), ["C:India|S:Financials|K:Large"]);
});

test("path to a deep index opens every parent", () => {
  const t = buildTree(items, region, cls);
  const p = pathTo("C:India|S:Financials|K:Large", t);
  assert.ok(p.includes("C:India|S:Financials") && p.includes("C:India") && p.includes("G"));
});
