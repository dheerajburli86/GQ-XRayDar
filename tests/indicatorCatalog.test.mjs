import test from "node:test";
import assert from "node:assert/strict";
import { AREAS, LIST_PRESETS } from "../engine/indicatorCatalog.js";
import { STUDIES } from "../engine/studies.js";
import { FIELD, OPS } from "../engine/fields.js";

const studies = new Set(STUDIES.map((s) => s.key));

test("every indicator of the list points at a real study or field", () => {
  for (const a of AREAS) for (const i of a.items) {
    assert.ok(i.study || i.builtin || i.fields.length || (i.pages || []).length, i.name);
    if (i.study) assert.ok(studies.has(i.study), `${i.name}: study ${i.study}`);
    for (const f of i.fields) assert.ok(FIELD[f], `${i.name}: field ${f}`);
  }
});

test("the list has all seven sections and 80 indicators", () => {
  assert.equal(AREAS.length, 7);
  assert.equal(AREAS.reduce((n, a) => n + a.items.length, 0), 80);
});

test("every ready screen uses real fields and operators", () => {
  for (const p of LIST_PRESETS) for (const c of p.conditions) {
    const f = FIELD[c.field];
    assert.ok(f, c.field);
    assert.ok((OPS[f.type] || []).includes(c.op), `${c.field} ${c.op} (${f.type})`);
  }
});
