// ETF assets under management, loaded once from tas_etf_info (info.aum, USD) and shown wherever a stock's market cap is shown.
import { fmtCapOf } from "./format.js";
import { fmtMoney } from "../../engine/format.js";

let AUM = new Map();
export const setEtfAum = (rows) => { AUM = new Map((rows || []).filter((r) => r && r.symbol && Number.isFinite(+r.aum) && +r.aum > 0).map((r) => [r.symbol, +r.aum])); };
/** India ETFs show no AUM (owner, 2026-12-04): the only figure on file was FMP's (37 of 289 funds) and Kite Connect publishes none. */
export const aumAllowed = (sec) => sec?.country !== "India";
export const etfAumOf = (sec) => (sec?.assetClass === "ETF" && aumAllowed(sec) ? AUM.get(sec.symbol) ?? null : null);
/** The size of an instrument: AUM for an ETF, market cap for a stock. A fund with no AUM on file says so, never a cap. */
export function sizeText(sec) {
  if (sec?.assetClass === "ETF") { const a = etfAumOf(sec); return a != null ? `AUM ${fmtMoney(a)}` : "AUM —"; }
  if (sec?.assetClass && sec.assetClass !== "Stock") return "—";
  return fmtCapOf(sec);
}
/** The number behind sizeText, for sorting. */
export const sizeValue = (sec) => (sec?.assetClass === "ETF" ? etfAumOf(sec) : sec?.capUsdNow ?? sec?.capUsd ?? null);
