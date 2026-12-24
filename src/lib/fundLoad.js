// Loads a company's statements in the shape engine/fundCharts.js uses (CMIE Prowess for India, the heatmap's FMP rows elsewhere).
// Shared by the fundamentals charts, the red-flag checklist, the verdict cards and the formula series.
import { api, SERVER_ON } from "./server.js";
import * as F from "../../engine/fundCharts.js";

export async function loadStatements(d, sec) {
  if (!sec) return null;
  if (sec.country === "India") { if (!SERVER_ON) return null; const r = await api("GET", `/api/financials/${encodeURIComponent(sec.id)}`); return r?.tables ? F.fromProwess(r.tables) : null; }
  const f = await d.api.fundamentals?.(sec.id); return f ? F.fromFmp(f) : null;
}
/** India only: the CMIE shareholding table ({columns, rows}) from the same /api/financials answer, else null. */
export async function loadHolding(sec) {
  if (!sec || sec.country !== "India" || !SERVER_ON) return null;
  const r = await api("GET", `/api/financials/${encodeURIComponent(sec.id)}`);
  return r?.prowess?.holding || null;
}
/** India: the CMIE dividend table ({columns, rows}). United States: [{date, perShare}] from the data provider, or null. */
export async function loadDividends(sec) {
  if (!sec || !SERVER_ON) return null;
  if (sec.country !== "India") { if (sec.country !== "United States") return null; /* the same ticker can be another company elsewhere */ const s = sec.symbol, r = await api("GET", `/api/fmp/dividends?sym=${encodeURIComponent(s)}`); return r?.rows?.length ? r.rows : null; }
  const r = await api("GET", `/api/financials/${encodeURIComponent(sec.id)}`);
  return r?.prowess?.dividends || null;
}
