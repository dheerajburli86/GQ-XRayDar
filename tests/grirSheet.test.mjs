import { test } from "node:test";
import assert from "node:assert/strict";
import { investorSheet, sharesAt } from "../engine/grirSheet.js";

import { fakeRaw } from "./fixtures/prowessFake.mjs";

test("investor sheet: five charts, the yearly ratios and the half-yearly table come from the statements", () => {
  const sh = investorSheet(fakeRaw(), { price: 2268.5, capLocal: 1005030000000 });
  assert.ok(sh);
  assert.equal(sh.charts.years.length, 5);
  assert.deepEqual(Object.keys(sh.charts).filter((k) => k !== "years").sort(), ["capex", "eps", "margins", "roeRoce", "salesEbitdaPat"]);
  const s = sh.charts.salesEbitdaPat.series[0].values;
  assert.ok(s.every((v) => v > 0) && s[4] > s[0]);
  assert.equal(sh.tables.half.head.length, 3);
  assert.match(sh.tables.half.head[1], /^H\d-FY\d\d$/);
  assert.ok(sh.tables.half.rows.some((r) => r[0] === "Profit After Tax"));
  assert.equal(sh.tables.ratios.head[0], "Particulars");
  assert.equal(sh.tables.ratios.head.length, 3);
  const rep = Object.fromEntries(sh.tables.report.rows);
  assert.equal(rep["Incorporation/Listing"], "1992 / 2004");
  assert.equal(rep["CMP"], "Rs. 2,268.50");
  assert.equal(rep["Market Cap."], "Rs. 1,00,503.00 Cr");
  assert.equal(rep["Exchanges Listed"], "NSE, BSE");
  assert.equal(rep["Promoters Holding"], "0.00%");
});

test("investor sheet leaves out what the export does not carry, and returns null without statements", () => {
  const raw = fakeRaw(); raw.holding = [];
  const sh = investorSheet(raw, { price: 100 });
  assert.equal(Object.fromEntries(sh.tables.report.rows)["Market Cap."], undefined);
  assert.equal(Object.fromEntries(sh.tables.report.rows)["Promoters Holding"], undefined);
  assert.equal(investorSheet(null), null);
  assert.equal(sharesAt({ holding: [{ as_of: "2026-01-01", total_shares: 5 }] }, "2026-03-31"), 5);
  assert.equal(sharesAt({ holding: [{ as_of: "2025-01-01", total_shares: 5 }] }, "2026-03-31"), null);
});
