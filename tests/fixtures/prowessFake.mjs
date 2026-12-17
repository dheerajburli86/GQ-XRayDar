// A small Prowess-shaped company: 6 March year ends, quarterly results every quarter (Rs million in the export).
export function fakeRaw() {
  const annual = [], quarterly = [];
  for (let fy = 2021; fy <= 2026; fy++) {
    const k = fy - 2020, sales = 1000 * k, pat = 100 * k;
    annual.push({ period_end: `${fy}-03-31`, months: 12, data: {
      profit_after_tax_pat: pat * 10, income_from_non_financial_operations: sales * 10, total_income: sales * 10, shareholders_funds: 5000 * k, total_assets: 9000 * k,
      borrowings_old_sch_vi: 1000 * k, receivables_old_sch_vi: 1200 * k, inventories_old_sch_vi: 300 * k, current_assets_old_sch_vi: 6000 * k, current_liabilities_provisions: 3000 * k,
      cash_outflow_due_to_purchase_of_fixed_assets: -200 * k, net_cash_flow_from_operating_activities: 800 * k, cash_outflow_due_to_dividend_paid: -30 * k, net_fixed_assets: 3000 * k } });
    for (const [m, d] of [["06", "30"], ["09", "30"], ["12", "31"], ["03", "31"]]) {
      const y = m === "03" ? fy : fy - 1, q = { period_end: `${y}-${m}-${d}`, months: 3, data: {
        net_sales: (sales * 10) / 4, pbdit_net_of_p_e_oi: (sales * 2) / 4 * 10 * 0.2 * 5 / 5, pbit_net_of_p_e: 1, pbit_net_of_p_e_oi: 1, interest_expenses: 5 * k, depreciation: 20 * k, pbt: (pat * 13) / 4, total_tax_provision: (pat * 3) / 4,
        net_profit_net_profit_after_share_of_profit_loss_of_associat: (pat * 10) / 4, salaries_and_wages: (sales * 10 * 0.3) / 4 } };
      q.data.pbit_net_of_p_e = q.data.pbt + q.data.interest_expenses; q.data.pbit_net_of_p_e_oi = q.data.pbit_net_of_p_e - 10;
      quarterly.push(q);
    }
  }
  quarterly.sort((a, b) => b.period_end.localeCompare(a.period_end)); annual.sort((a, b) => b.period_end.localeCompare(a.period_end));
  return { annual, quarterly, company: { name: "X Ltd", master: { "Incorporation year": "1992", "NSE Listing date of equity shares": "30-Aug-04", "BSE Listing date of equity shares": "30-Aug-04", "NSE Basic Industry classification": "Computers - Software & Consulting" } },
    holding: [2021, 2022, 2023, 2024, 2025, 2026].map((y) => ({ as_of: `${y}-03-31`, total_shares: 334500000, promoter_shares: 0 })), face_value: { paid_up_value: 10 }, fv_events: [] };
}

