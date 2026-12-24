// Screener criteria grouped the way TradingView's "+" menu groups them (Shankar Sir, Dec 2026), with every criterion
// tagged fundamental or technical so the two can be told apart at a glance (light green vs light blue).
import { FIELDS } from "../../engine/fields.js";
import { isGlocomRestricted } from "./audience.js";

const F = (keys) => new Set(keys);
const FUND = {
  Valuation: F(["pe", "capUsd", "capInrCr", "capInrMn"]),
  Growth: F(["revenueGrowthYoY", "revenueGrowthAccel", "epsGrowthYoY", "operatingMarginChange", "fundImproving", "resSalesYoY", "resProfitYoY", "resQuarter", "resDate", "resDays"]),
  Profitability: F(["grossMargin", "operatingMargin", "netMargin", "roe", "roa", "fcfMargin"]),
  "Balance sheet & size": F(["debtToEquity", "currentRatio", "totalDebt", "equityBook", "cashHeld", "revenueTTM", "netIncomeTTM", "operatingIncomeTTM", "fcfTTM", "epsTTM", "fundAsOf"]),
  "Statement scores": F(["piotroski", "altmanZ", "beneishM"]),
  "Where sales come from": F(["usRevPct", "chinaRevPct", "europeRevPct", "topProductPct"]),
  "Promoter holding & pledge": F(["promoterPct", "promoterChgQ", "promoterChgY", "pledgePct", "pledgeChg"]),
};
/** [category, kind, test(field)] in menu order. */
export const SCREEN_CATEGORIES = [
  ["Valuation", "fa", (f) => FUND.Valuation.has(f.key)],
  ["Growth", "fa", (f) => FUND.Growth.has(f.key)],
  ["Profitability", "fa", (f) => FUND.Profitability.has(f.key)],
  ["Balance sheet & size", "fa", (f) => FUND["Balance sheet & size"].has(f.key)],
  ["Statement scores", "fa", (f) => FUND["Statement scores"].has(f.key)],
  ["Where sales come from", "fa", (f) => FUND["Where sales come from"].has(f.key)],
  ["Promoter holding & pledge", "fa", (f) => FUND["Promoter holding & pledge"].has(f.key)],
  ["Research flags (IMB / ETI, Weight Watcher)", "fa", (f) => f.group === "IMB / ETI" || f.group === "Weight Watcher"],
  ["Momentum & oscillators", "ta", (f) => f.group === "Momentum" || f.group === "Technical rating"],
  ["Price levels & trends", "ta", (f) => f.group === "Price levels" || f.group === "Trend & MMA" || f.group === "Patterns"],
  ["Returns", "ta", (f) => f.group === "Returns"],
  ["Relative strength & GLOCOM", "ta", (f) => f.group === "Relative strength" || f.group === "Weinstein stage" || f.group === "GLOCOM"],
  ["Volume & volatility", "ta", (f) => f.group === "Volume & liquidity" || f.group === "Volatility"],
  ["Scores", "ta", (f) => f.group === "Scores"],
  ["Classification & identity", "id", (f) => f.group === "Identity" && !FUND.Valuation.has(f.key)],
];
const SKIP = new Set(["symbol", "name"]);
/** Category of a field key: { name, kind } (kind fa | ta | id). */
export function categoryOf(key) {
  const f = FIELDS.find((x) => x.key === key);
  if (!f) return { name: "Other", kind: "id" };
  for (const [name, kind, t] of SCREEN_CATEGORIES) if (t(f)) return { name, kind };
  return { name: "Other", kind: f.group === "Fundamentals" ? "fa" : "ta" };
}
/** Fields of one category, grouped by their original group (for an optgroup menu). */
export function fieldsIn(category) {
  const c = SCREEN_CATEGORIES.find(([n]) => n === category);
  const out = new Map();
  for (const f of FIELDS) {
    if (SKIP.has(f.key) || isGlocomRestricted(f)) continue;
    if (c ? !c[2](f) : categoryOf(f.key).name !== "Other") continue;
    if (!out.has(f.group)) out.set(f.group, []);
    out.get(f.group).push(f);
  }
  return out;
}
