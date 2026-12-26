import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { lists } from "../scripts/gen_backend_lists.mjs";

test("the Python backend hides the same GLOCOM columns as the engine (else run: node scripts/gen_backend_lists.mjs)", () => {
  assert.equal(fs.readFileSync("backend/app/glocom_positions.json", "utf8"), lists());
});

test("every table the page reads is on the backend's list", () => {
  const py = fs.readFileSync("backend/app/data.py", "utf8"), missing = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : /\.jsx?$/.test(e.name) ? [`${d}/${e.name}`] : []));
  for (const f of walk("src")) {
    const s = fs.readFileSync(f, "utf8");
    if (/createClient\(/.test(s) && !/dataClient\.js$|lib\/server\.js$/.test(f)) missing.push(`${f} opens its own connection`);
    for (const m of s.matchAll(/\b(?:from|rpc|all|allById)\("((?:tas|india|etf|price)_[a-z_]+|instruments|fundamentals)"/g)) if (!new RegExp(`\\b${m[1]}\\b`).test(py)) missing.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual(missing, []);
});
