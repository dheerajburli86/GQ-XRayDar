import test from "node:test";
import assert from "node:assert/strict";
import { parseScope, levelOf, scopeName, parseIndexKey } from "../engine/indexEngine.js";
import { indexFullName, indexCode, indexDescription } from "../engine/indexNomenclature.js";

test("an industry-group index key parses, has its own level and a readable name", () => {
  const k = "CW|LCL|C:India|S:Bank|I:Private Banks";
  const p = parseIndexKey(k);
  assert.equal(p.industry, "Private Banks"); assert.equal(p.sector, "Bank"); assert.equal(p.scopeType, "C");
  assert.equal(levelOf("C:India|S:Bank|I:Private Banks"), "1i");
  assert.equal(scopeName("C:India|S:Bank|I:Private Banks"), "India Bank Private Banks");
  assert.equal(indexFullName(k, "INR"), "GQ India Bank Private Banks CW (INR)");
  assert.match(indexCode(k), /^GQ-CW-LCL-C-IND-BANK-IPRIVBANK$/);
  assert.match(indexDescription(k), /industry group/);
});
test("sector and size keys keep their levels", () => {
  assert.equal(levelOf("C:India|S:Bank|K:Large"), "1"); assert.equal(levelOf("C:India|S:Bank"), "1s"); assert.equal(parseScope("C:India|K:Mid").industry, null);
});
