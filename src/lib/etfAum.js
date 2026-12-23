// ETF assets under management, shown wherever a stock's market cap is shown. India: AMFI's average assets for the quarter, in rupees (tas_etf_aum);
// everything else: tas_etf_info (info.aum, FMP, USD).
import { fmtCapOf } from "./format.js";
import { fmtMoney } from "../../engine/format.js";

let AUM = new Map(), IND = new Map();
export const setEtfAum = (r) => {
  const { other = [], india = [] } = Array.isArray(r) ? { other: r } : r || {};
  AUM = new Map(other.filter((x) => x && x.symbol && Number.isFinite(+x.aum) && +x.aum > 0).map((x) => [x.symbol, +x.aum]));
  IND = new Map(india.filter((x) => x && x.symbol && +x.aum_cr > 0).map((x) => [x.symbol, x]));
};
export const indiaAum = (sec) => (sec?.assetClass === "ETF" && sec.country === "India" ? IND.get(sec.symbol) ?? null : null);
/** USD, for sorting and tile size. */
export const etfAumOf = (sec) => (sec?.assetClass !== "ETF" ? null : sec.country === "India" ? indiaAum(sec)?.aum_usd ?? null : AUM.get(sec.symbol) ?? null);
/** Text: India in rupees crore, others in dollars. */
export function aumText(sec) {
  const i = indiaAum(sec); if (i) return `₹${(+i.aum_cr).toLocaleString("en-IN", { maximumFractionDigits: i.aum_cr < 100 ? 2 : 0 })} Cr`;
  const a = etfAumOf(sec); return a != null ? fmtMoney(a) : "—";
}
/** The size of an instrument: AUM for an ETF, market cap for a stock. A fund with no AUM on file says so, never a cap. */
export function sizeText(sec) {
  if (sec?.assetClass === "ETF") return `AUM ${aumText(sec)}`;
  if (sec?.assetClass && sec.assetClass !== "Stock") return "—";
  return fmtCapOf(sec);
}
/** The number behind sizeText, for sorting. */
export const sizeValue = (sec) => (sec?.assetClass === "ETF" ? etfAumOf(sec) : sec?.capUsdNow ?? sec?.capUsd ?? null);
