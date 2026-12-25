// The basis and the date of a fundamental figure, said the same way wherever one is shown (tracker 17.3-01). Only what is stored is said: the feed
// behind the screens does not state whether a company filed for the group or for itself alone, so that is said too, not guessed.
import { FIELD } from "../../engine/fields.js";
const READS = { promoterPct: "Shareholding pattern filed with NSE", promoterChgQ: "Shareholding pattern filed with NSE", promoterChgY: "Shareholding pattern filed with NSE", pledgePct: "Pledge disclosures filed with NSE", pledgeChg: "Pledge disclosures filed with NSE",
  usRevPct: "Company's own sales split, latest year", chinaRevPct: "Company's own sales split, latest year", europeRevPct: "Company's own sales split, latest year", topProductPct: "Company's own sales split, latest year" };
const LATEST = new Set(["resSalesYoY", "resProfitYoY"]), BALANCE = new Set(["debtToEquity", "totalDebt", "equityBook", "cashHeld", "currentRatio"]), SELF = new Set(["fundAsOf", "resQuarter", "resDate", "resDays"]);
export const isFundamental = (key) => FIELD[key]?.group === "Fundamentals" && !SELF.has(key);
/** flat = a screen row's figures. -> one plain line, or null when the field is not a statement figure */
export function figureBasis(key, flat) {
  if (!isFundamental(key)) return null;
  if (READS[key]) return READS[key];
  if (LATEST.has(key)) return flat?.resQuarter ? `Result filed with NSE for ${flat.resQuarter}${flat.resDate ? `, filed ${flat.resDate}` : ""}` : null;
  const to = flat?.fundAsOf; if (!to) return null;
  return BALANCE.has(key) ? `Latest balance sheet up to ${to}, as reported` : `Results up to ${to}, as reported`;
}
export const TABLE_BASIS = "Fundamental figures are as the company reported them: the last four quarters where filed, else the latest year. Point at a figure for its date. The data feed does not say whether a figure is for the whole group or the company alone; the Financial analysis tab of a stock does.";
