import test from "node:test";
import assert from "node:assert/strict";
import { indexFullName, indexCode, indexDescription } from "../engine/indexNomenclature.js";

test("names, codes and descriptions follow one pattern", () => {
  assert.equal(indexFullName("CW|USD|G"), "GQ Global CW (USD)");
  assert.equal(indexFullName("EW|LCL|C:India|S:Financials|K:Large", "INR"), "GQ India Large Cap Financials EW (INR)");
  assert.equal(indexCode("CW|USD|G"), "GQ-CW-USD-GLOBAL");
  assert.equal(indexCode("EW|LCL|C:India|S:Financials|K:Large"), "GQ-EW-LCL-C-IND-FINA-LARGE");
  assert.match(indexDescription("CW|USD|C:India|T:Technology"), /Capitalisation-weighted index of eligible stocks listed in India.*technology names only.*market capitalisation/);
  assert.match(indexDescription("EW|USD|R:Europe"), /same weight/);
});
