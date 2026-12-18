// Accounting policy, chart of accounts and the ten product-owner decisions of the blueprint (section 18).
// EVERY value here is a PROPOSED DEFAULT chosen so the backend can be built and tested. Finance / the product owner must confirm
// each one before real money is booked on it; changing one means bumping POLICY_VERSION so old postings stay explainable.
export const POLICY_VERSION = "pms-policy-1.0.0-default";

/** account class -> normal balance side */
export const CLASS_SIDE = { ASSET: "D", LIABILITY: "C", CAPITAL: "C", INCOME: "C", EXPENSE: "D", PNL: "C" };

/** Chart of accounts. `dim` = the dimension a line on this account must carry. */
export const CHART = [
  { code: "1100", name: "Cash", cls: "ASSET", dim: "cash_account_id" },
  { code: "1110", name: "Margin Collateral (restricted cash)", cls: "ASSET", dim: "cash_account_id" },
  { code: "1200", name: "Investments at Cost", cls: "ASSET", dim: "instrument_id" },
  { code: "1290", name: "Investment Valuation Adjustment", cls: "ASSET", dim: "instrument_id" },
  { code: "1300", name: "Derivative Fair Value (asset)", cls: "ASSET", dim: "instrument_id" },
  { code: "1400", name: "Trade Receivable (unsettled sales)", cls: "ASSET", dim: "instrument_id" },
  { code: "1410", name: "Income Receivable", cls: "ASSET", dim: null },
  { code: "1420", name: "Other Receivables", cls: "ASSET", dim: null },
  { code: "2100", name: "Trade Payable (unsettled purchases)", cls: "LIABILITY", dim: "instrument_id" },
  { code: "2200", name: "Fees Payable", cls: "LIABILITY", dim: null },
  { code: "2300", name: "Tax Payable", cls: "LIABILITY", dim: null },
  { code: "2400", name: "Accrued Expenses", cls: "LIABILITY", dim: null },
  { code: "2600", name: "Short Position Liability (at sale proceeds)", cls: "LIABILITY", dim: "instrument_id" },
  { code: "2500", name: "Derivative Fair Value (liability)", cls: "LIABILITY", dim: "instrument_id" },
  { code: "3100", name: "Investor Capital Contributed", cls: "CAPITAL", dim: null },
  { code: "3200", name: "Investor Redemptions and Distributions", cls: "CAPITAL", dim: null },
  { code: "3900", name: "Retained Earnings (period close)", cls: "CAPITAL", dim: null },
  { code: "4100", name: "Dividend Income", cls: "INCOME", dim: null },
  { code: "4200", name: "Interest Income", cls: "INCOME", dim: null },
  { code: "4300", name: "Other Income", cls: "INCOME", dim: null },
  { code: "5100", name: "Brokerage and Transaction Costs", cls: "EXPENSE", dim: null },
  { code: "5200", name: "Transaction Taxes", cls: "EXPENSE", dim: null },
  { code: "5300", name: "Custody and Administration", cls: "EXPENSE", dim: null },
  { code: "5400", name: "Management Fees", cls: "EXPENSE", dim: null },
  { code: "5500", name: "Withholding Tax", cls: "EXPENSE", dim: null },
  { code: "5900", name: "Rounding Difference", cls: "EXPENSE", dim: null },
  { code: "6100", name: "Realised Gain / Loss on Securities", cls: "PNL", dim: "instrument_id" },
  { code: "6200", name: "Realised FX Gain / Loss", cls: "PNL", dim: null },
  { code: "6300", name: "Unrealised Valuation Gain / Loss", cls: "PNL", dim: "instrument_id" },
  { code: "6400", name: "Realised Derivative P&L", cls: "PNL", dim: "instrument_id" },
  { code: "6500", name: "Unrealised FX Revaluation", cls: "PNL", dim: null },
];
export const ACCOUNT = Object.fromEntries(CHART.map((a) => [a.code, a]));

export const CHARGE_TYPES = ["BROKERAGE", "EXCHANGE", "SEBI", "STAMP", "STT", "GST", "DP", "CUSTODY", "OTHER"];
/** which expense account a non-capitalised charge goes to */
export const CHARGE_ACCOUNT = { STT: "5200", STAMP: "5200", GST: "5200", CUSTODY: "5300", DP: "5300" };

export const POLICY = {
  version: POLICY_VERSION,
  baseCurrency: "INR",
  accounting: {
    basis: "TRADE_DATE", // positions and payables are recognised on trade date, cash moves on settlement date
    capitaliseBuyCosts: true, // purchase charges go into security cost; sale charges reduce proceeds
    roundingToleranceMinorUnits: 2, // a journal out of balance by <= this many base minor units gets a 5900 rounding line
  },
  costBasis: { method: "FIFO", allowed: ["FIFO", "WAVG"], allowShort: true },
  tolerance: { grossAbs: "0.05", grossRelBps: "1" }, // quantity x price x multiplier vs stated gross: max(abs, rel x gross)
  availableCash: {
    ruleId: "SETTLED_ONLY", version: "1.0.0",
    includeUnsettledReceivables: false, // unsettled sale proceeds are NOT available unless the broker rule says so
    deductUnsettledPayables: true, deductBlocked: true, deductMargin: true, reserve: "0",
  },
  fx: {
    convention: "BASE_PER_FOREIGN", // rate = units of base currency per ONE unit of foreign currency
    hierarchy: ["TRANSACTION", "BROKER", "WM_CLOSE", "PROVIDER_CLOSE", "PROVIDER_MID"],
    maxAgeDays: 4, outlierMovePct: 10, crossToleranceBps: 50,
  },
  performance: { flowTiming: "END_OF_DAY", xirrDayCount: 365, annualisationDays: 365, riskFreeAnnual: 0 },
  derivatives: { mark: "OFFICIAL_SETTLEMENT", theoreticalAsOfficial: false, margin: "BROKER_STATEMENT", variationMarginDaily: true },
  prices: { hierarchy: ["OFFICIAL_CLOSE", "EVALUATED", "NAV", "LAST_TRADED", "MANUAL_FAIR_VALUE"], maxAgeDays: 4, outlierMovePct: 25, staleIsBlocking: true },
  risk: { lookback: 252, perYear: 252, confidence: [0.95, 0.99], horizons: [1, 10], limits: { maxPosition: 0.1, maxTop5: 0.45, maxSector: 0.3, minHoldings: 15, maxCash: 0.1, maxDrawdown: 0.2 } },
  approval: { makerChecker: true, selfApproval: false, navApproval: true, importBatchApproval: "BATCH", closeCadence: "MANUAL", periodCloseSecondApprover: false },
  nav: { movementWarnPct: 5, materialReconBreaks: 1 },
  settlement: { defaultDays: 2, rules: { EQUITY: 1, ETF: 1, BOND: 1, MF: 1, FUT: 0, OPT: 0, FX: 2 } },
};

/** The ten decisions of blueprint section 18, each with the default used here, the approver and what depends on it. */
export const DECISIONS = [
  { id: 1, key: "chart_of_accounts", title: "Chart of accounts and debit / credit rules", approver: "Finance / product owner",
    impact: "Ledger postings, NAV and P&L", default: "The 30-account chart in engine/pmsbe/defaults.js; the posting matrix in ledger.js (purchase: Dr Investments, Cr Trade Payable; settlement: Dr Trade Payable, Cr Cash).", status: "PROPOSED_DEFAULT" },
  { id: 2, key: "recognition_basis", title: "Trade-date vs settlement-date accounting", approver: "Finance",
    impact: "Recognition of positions, payables and cash", default: "Trade date for positions and payables / receivables; cash moves on the settlement date.", status: "CONFIRMED", confirmed_by: "Sir, 2026-12-18", note: "Confirmed: trade-date accounting." },
  { id: 3, key: "cost_basis", title: "Cost basis and transaction-cost treatment", approver: "Finance / tax",
    impact: "Lots, realised and unrealised P&L", default: "FIFO lots (weighted average selectable per portfolio). Purchase costs are capitalised into cost; sale costs reduce proceeds. Tax-lot basis may differ and is not assumed.", status: "CONFIRMED", confirmed_by: "Sir, 2026-12-18", note: "Confirmed: FIFO always; charges added to the cost of a purchase. Sir also wants short selling allowed: NOT built yet." },
  { id: 4, key: "available_cash", title: "Available-cash formula per broker", approver: "Operations / dealing",
    impact: "Buying power and cash forecast", default: "SETTLED_ONLY: settled cash less unsettled payables, blocked funds, margin and reserve. Unsettled sale proceeds are excluded unless a broker rule includes them.", status: "PROPOSED_DEFAULT" },
  { id: 5, key: "fx_source", title: "FX source and rate convention", approver: "Finance / market data",
    impact: "Base-currency NAV and FX P&L", default: "Base currency per ONE foreign unit. Source order: transaction rate, broker, WM close, provider close, provider mid. Stale after 4 calendar days.", status: "PROPOSED_DEFAULT" },
  { id: 6, key: "twrr_flow_timing", title: "TWRR flow timing and XIRR policy", approver: "Investment / performance",
    impact: "Reported investment performance", default: "End-of-day flows (r = (NAV end - flow) / NAV begin - 1). Beginning-of-day and valuation-at-flow sub-periods are supported. XIRR on actual/365, separate from TWRR.", status: "PROPOSED_DEFAULT" },
  { id: 7, key: "derivative_valuation", title: "Derivative valuation and margin source", approver: "Risk / finance",
    impact: "Derivative NAV, risk and cash", default: "Official settlement price is the mark; futures variation margin settles daily in cash; model values are shown for Greeks only and are never an accounting mark. Margin comes from the broker statement.", status: "PROPOSED_DEFAULT" },
  { id: 8, key: "price_hierarchy", title: "Price hierarchy and stale-price threshold", approver: "Finance / valuation",
    impact: "Valuation and NAV approval", default: "Official close, evaluated price, fund NAV, last traded, approved manual fair value. A price older than 4 calendar days blocks the NAV run.", status: "CONFIRMED", confirmed_by: "Sir, 2026-12-18", note: "Confirmed: a stale price blocks NAV approval." },
  { id: 9, key: "risk_methodology", title: "Risk methodology and limits", approver: "Risk",
    impact: "VaR, ES, stress and alerts", default: "Historical and parametric VaR / ES at 95% and 99%, 1 and 10 days, 252-day lookback, risk-free 0. Limits as in POLICY.risk.limits.", status: "PROPOSED_DEFAULT" },
  { id: 10, key: "approval_and_close", title: "Approval thresholds and period close", approver: "Operations / compliance",
    impact: "Workflow, audit and close control", default: "Maker-checker on every manual transaction, every import batch and every NAV run; no self-approval. Monthly period close, then lock.", status: "PROPOSED_DEFAULT" },
];
