// The figures that matter for a bank, a lender or an insurer, read from the company's own quarterly result file at NSE (XBRL). Pure.
export const SECTOR_KPI_VERSION = 1;
const one = (xml, tag) => { const m = xml.match(new RegExp(`<(?:[A-Za-z-]+:)?${tag} [^>]*contextRef="(?:OneD|OneI)"[^>]*>\\s*(-?[\\d.]+(?:E-?\\d+)?)\\s*<`)); return m ? +m[1] : null; };
const div = (a, b) => (a != null && b > 0 ? a / b : null), sub = (a, b) => (a == null || b == null ? null : a - b);
// some companies file a ratio of 2.75 as 0.0275, or 0.61% as 0.61: each is brought to the size it must have
const share = (v) => (v == null ? null : v > 1.5 ? v / 100 : v), times = (v) => (v == null ? null : v < 0.3 ? v * 100 : v > 30 ? v / 100 : v);
/** kind: tas_result.kind; assets: total assets in ₹ crore when the filing has a balance sheet. -> [{key, label, value, unit, good}] */
export function sectorKpis(xml, kind, { assets = null } = {}) {
  const g = (t) => one(xml, t), out = [], add = (key, label, value, unit, good, note) => { if (value != null && Number.isFinite(value)) out.push({ key, label, value, unit, good, note }); };
  if (kind === "BANKING") {
    const nii = sub(g("InterestEarned"), g("InterestExpended")), oi = g("OtherIncome"), gn = g("GrossNonPerformingAssets"), nn = g("NonPerformingAssets"), pp = g("OperatingProfitBeforeProvisionAndContingencies"), all = g("Assets") > 0 ? g("Assets") / 1e7 : assets;
    add("nii", "Net interest income", nii == null ? null : nii / 1e7, "cr", 1, "Interest earned less interest paid");
    add("nim", "Net interest income, % of all assets (yearly rate)", div(nii == null ? null : (nii / 1e7) * 4, all), "%", 1, "Close to the margin (NIM) banks quote, which uses only interest-earning assets, so this reads a little lower");
    add("ci", "Cost to income", div(g("OperatingExpenses"), nii == null || oi == null ? null : nii + oi), "%", -1, "Running costs for each rupee of income");
    add("gnpa", "Gross bad loans (GNPA)", share(g("PercentageOfGrossNpa")) || null, "%", -1, "Loans not being repaid, as a share of all loans"); add("nnpa", "Net bad loans (NNPA)", share(g("PercentageOfNpa")) || null, "%", -1, "Bad loans left after money already set aside");
    add("pcr", "Bad loans already provided for", gn > 0 && nn != null ? 1 - nn / gn : null, "%", 1, "Share of bad loans the bank has set money aside for");
    add("credit", "Provisions, % of profit before them", div(g("ProvisionsOtherThanTaxAndContingencies"), pp), "%", -1, "How much of the profit goes to cover bad loans"); add("cet1", "Core capital (CET1)", share(g("CET1Ratio")) || null, "%", 1, "The bank's own money against its risky assets"); add("roa", "Return on assets for the quarter", share(g("ReturnOnAssets")) || null, "%", 1, "As filed: one quarter, not a yearly rate. Zero in a filing means it was left out");
  } else if (kind === "INDAS" || kind === "NONINDAS") {
    const s = g("RevenueFromOperations"), pc = (v) => (s > 0 && v != null ? v / s : null), mat = g("CostOfMaterialsConsumed"), buy = g("PurchasesOfStockInTrade"), inv = g("ChangesInInventoriesOfFinishedGoodsWorkInProgressAndStockInTrade");
    if (!((mat || 0) + (buy || 0) > 0)) return out; // a service company has no materials: nothing to show
    add("mat", "Raw materials and goods bought, % of sales", pc((mat || 0) + (buy || 0) + (inv || 0)), "%", -1, "Materials used plus goods bought to resell, adjusted for stock left over");
    add("matcr", "Raw materials used", mat > 0 ? mat / 1e7 : null, "cr", 0); add("emp", "Staff cost, % of sales", pc(g("EmployeeBenefitExpense")), "%", -1); add("oth", "Other running costs, % of sales", pc(g("OtherExpenses")), "%", -1, "Power, freight, rent, selling and the rest");
  } else if (kind === "GI") {
    add("gwp", "Premium written", g("GrossPremiumsWritten") == null ? null : g("GrossPremiumsWritten") / 1e7, "cr", 1); add("cor", "Combined ratio", share(g("CombinedRatio")), "%", -1, "Claims and costs against premium; under 100% means the insurance itself makes money"); add("icr", "Claims ratio", share(g("IncurredClaimRatio")), "%", -1); add("eom", "Costs ratio", share(g("ExpensesOfManagementRatio")), "%", -1); add("ret", "Risk kept, not passed on", share(g("NetRetentionRatio")), "%", 0); add("solv", "Solvency (at least 1.5 is required)", times(g("SolvencyRatio")), "x", 1);
  } else if (kind === "LI") {
    add("solv", "Solvency (at least 1.5 is required)", times(g("SolvencyRatio")), "x", 1); add("eom", "Costs ratio", share(g("ExpensesOfManagementRatio")), "%", -1); add("cons", "Conservation ratio", share(g("ConservationRatio")), "%", 1, "Renewal premium against last year's premium: how many customers stay");
  }
  return out;
}
export const KPI_KINDS = ["BANKING", "GI", "LI", "INDAS", "NONINDAS"];
