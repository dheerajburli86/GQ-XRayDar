import test from "node:test";
import assert from "node:assert/strict";
import { categoryOf, fieldsIn, SCREEN_CATEGORIES } from "../src/lib/screenerCategories.js";
import { FIELDS } from "../engine/fields.js";
test("every screenable field lands in a category, fundamentals marked fa and technicals ta", () => {
  assert.equal(categoryOf("pe").kind, "fa");
  assert.equal(categoryOf("roe").name, "Profitability");
  assert.equal(categoryOf("rsiD").kind, "ta");
  const counted = SCREEN_CATEGORIES.reduce((a, [n]) => a + [...fieldsIn(n).values()].flat().length, 0);
  const other = [...fieldsIn("Other").values()].flat().length;
  assert.equal(counted + other, FIELDS.filter((f) => !["symbol", "name"].includes(f.key)).length);
  assert.equal(other, 0);
});
