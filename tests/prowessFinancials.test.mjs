import test from "node:test";
import assert from "node:assert/strict";
import { buildFinancials, equityCapitalAt, monthsBack } from "../engine/prowessFinancials.js";

// Rs million. Four quarters of FY25 (Apr 2024 - Mar 2025) that add up to the audited annual profit.
const q = (end, sales, pat) => ({ period_end: end, months: 3, data: { net_sales: sales, pbt: pat * 1.25, net_profit_net_profit_after_share_of_profit_loss_of_associat: pat, pbdit_net_of_p_e_oi: sales * 0.3, pbit_net_of_p_e: sales * 0.25, pbit_net_of_p_e_oi: sales * 0.24, interest_expenses: 10, depreciation: 20, total_tax_provision: pat * 0.25 } });
const raw = {
  company: { name: "Test Ltd", master: { "ISIN code": "INE000A01010", "NSE symbol": "TEST" } },
  annual: [{ period_end: "2025-03-31", months: 12, data: { profit_after_tax_pat: 400, income_from_non_financial_operations: 4000, total_assets: 5000, shareholders_funds: 3000, borrowings_old_sch_vi: 500, net_cash_flow_from_operating_activities: 600 } }],
  quarterly: [q("2025-03-31", 1000, 100), q("2024-12-31", 1000, 100), q("2024-09-30", 1000, 100), q("2024-06-30", 1000, 100)],
  holding: [{ as_of: "2025-03-31", promoter_shares: 600, total_shares: 1000 }],
  dividends: [{ ex_date: "2024-08-01", exchange: "NSE", kind: "Final", per_share_rs: 2, rate_pct: 20 }, { ex_date: "2024-08-01", exchange: "BSE", kind: "Final", per_share_rs: 2, rate_pct: 20 }],
  face_value: { face_value: 2, paid_up_value: 2 }, fv_events: [], shares: [],
};

test("annual P&L is built from the four quarters and shown in crore", () => {
  const f = buildFinancials(raw);
  const rows = Object.fromEntries(f.tables.pnl_annual.rows.map(r => [r.label, r.values]));
  assert.equal(rows["Sales"].at(-1), "400");                // 4 x 1000 million = 4,000 million = 400 crore
  assert.equal(rows["Net Profit"].at(-1), "40.00");   // rows that stay under 100 crore keep two decimals
});
test("NSE and BSE dividend rows merge into one", () => {
  const f = buildFinancials(raw);
  assert.equal(f.prowess.dividends.rows.length, 1);
  assert.match(f.prowess.dividends.rows[0].at(-1), /NSE/);
});
test("promoter holding percentage", () => {
  const f = buildFinancials(raw);
  assert.equal(f.prowess.holding.rows.find(r => r.label === "Promoter holding %").values[0], "60.00%");
});
test("equity capital = shares x paid-up value, in crore", () => {
  assert.equal(equityCapitalAt({ ...raw, holding: [{ as_of: "2025-03-31", total_shares: 1e8 }] }, "2025-03-31"), 20);
});
test("empty input gives null, month arithmetic holds", () => {
  assert.equal(buildFinancials(null), null);
  assert.equal(monthsBack("2025-03-31", 3), "2024-12-31");
});

test("CMIE summary statements pass through to prowess.summaries, blanks stay null, own peer row marked", () => {
  const r = { company: { name: "Valiant Communications Ltd." }, annual: [], quarterly: [],
    summaries: [
      { kind: "income", title: "Income", basis: "INDAS", columns: ["Mar 2025", "Mar 2026"], rows: [{ label: "Total income", level: 0, values: ["51.6", null] }] },
      { kind: "peer_cashflow", title: "Peers", columns: ["Year"], rows: [{ label: "Valiant Communications Ltd.", level: 0, values: ["31 Mar 2026"] }] },
      { kind: "cashflow", title: "empty", columns: ["Mar 2026"], rows: [] },
    ] };
  const x = buildFinancials(r).prowess;
  assert.equal(x.summaries.length, 2);
  assert.equal(x.summaries[0].rows[0].values[1], null);
  assert.equal(x.summaries[1].self, "Valiant Communications Ltd.");
});
