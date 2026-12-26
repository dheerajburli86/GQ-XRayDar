// Naming of the house (in-house) indices, in ONE place (owner's list item 40, 2026-12-04).
//   Name:  "GQ <market> [<cap> Cap] [<sector>] [<tech group>] <CW|EW> (<currency>)"   e.g. "GQ India Large Cap Financials CW (INR)"
//   Code:  "GQ-<CW|EW>-<USD|LCL>-<C-ISO3 | R-REGION | M-MARKET | GLOBAL>[-<SECTOR>][-<CAP>][-<TECH>]"   e.g. "GQ-CW-LCL-C-IND-FINA-LARGE"
//   CW = capitalisation-weighted, EW = equal-weighted. The index KEY ("CW|LCL|C:India|S:Financials|K:Large") never changes:
//   it is what every stored series, alert and saved view points at; only the label shown to people is revised.
// Tests: tests/indexNomenclature.test.mjs.
import { parseIndexKey, scopeName, levelOf, LEVEL_LABEL } from "./indexEngine.js";

const FAMILY = { CW: "Capitalisation-weighted", EW: "Equal-weighted" };
const slug = (s) => String(s).toUpperCase().replace(/&/g, "AND").replace(/[^A-Z0-9]+/g, " ").trim().split(" ").map((w) => (w.length > 4 ? w.slice(0, 4) : w)).join("");
const ISO3 = { Argentina: "ARG", Australia: "AUS", Austria: "AUT", Belgium: "BEL", Brazil: "BRA", Canada: "CAN", Chile: "CHL", China: "CHN", "Czech Republic": "CZE", Denmark: "DNK", Finland: "FIN", France: "FRA", Germany: "DEU", Greece: "GRC", "Hong Kong": "HKG", Iceland: "ISL", India: "IND", Indonesia: "IDN", Ireland: "IRL", Israel: "ISR", Italy: "ITA", Japan: "JPN", Malaysia: "MYS", Mexico: "MEX", Netherlands: "NLD", "New Zealand": "NZL", Norway: "NOR", Poland: "POL", Portugal: "PRT", Singapore: "SGP", "South Africa": "ZAF", "South Korea": "KOR", Spain: "ESP", Sweden: "SWE", Switzerland: "CHE", Taiwan: "TWN", Thailand: "THA", Turkey: "TUR", "United Kingdom": "GBR", "United States": "USA" };

/** Display name of an index from its key; `currencyCode` is the local currency for LCL series. */
export function indexFullName(key, currencyCode = null) {
  const p = parseIndexKey(key);
  const ccy = p.ccy === "LCL" ? currencyCode || "local currency" : "USD";
  return `GQ ${scopeName(p.scopeKey)} ${p.family} (${ccy})`;
}

export function indexCode(key) {
  const p = parseIndexKey(key);
  const scope = p.scopeType === "G" ? "GLOBAL" : p.scopeType === "C" ? `C-${ISO3[p.scopeValue] || slug(p.scopeValue)}` : `${p.scopeType}-${slug(p.scopeValue)}`;
  return ["GQ", p.family, p.ccy, scope, p.sector && slug(p.sector), p.wb && `W${slug(p.wb)}`, p.flat && `A${p.flat.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}`, p.industry && `I${slug(p.industry)}`, p.cap && p.cap.toUpperCase(), p.tech && slug(p.tech)].filter(Boolean).join("-");
}

/** One-sentence description of what the index holds and how it is weighted. */
export function indexDescription(key) {
  const p = parseIndexKey(key);
  const where = p.scopeType === "G" ? "all eligible stocks worldwide" : p.scopeType === "C" ? `eligible stocks listed in ${p.scopeValue}` : p.scopeType === "R" ? `eligible stocks of the ${p.scopeValue} region` : `eligible stocks of ${p.scopeValue} (market classification)`;
  const parts = [`${FAMILY[p.family]} index of ${where}`];
  if (p.sector) parts.push(`in the ${p.sector} sector`);
  if (p.wb) parts.push(`${p.industry ? `in the ${p.industry} industry of` : "in"} the ${p.wb} sector of the owner's India classification file (a stock the file lists in several places is in each; only stocks the file itself lists)`);
  if (p.flat) parts.push(`limited to the ${p.flat} industry of the owner's India classification file, whatever sector the file puts it under (each stock once)`);
  if (p.industry && !p.wb) parts.push(`limited to the ${p.industry} industry group`);
  if (p.cap) parts.push(`limited to the ${p.cap.toLowerCase()}-cap size segment`);
  if (p.tech) parts.push(`${p.tech === "Technology" ? "technology" : "non-technology"} names only`);
  const w = p.family === "CW" ? "Each stock is weighted by its (estimated, constant-share) market capitalisation" : "Every stock carries the same weight at each rebalance";
  return `${parts.join(", ")}. ${w}; ${p.ccy === "LCL" ? "returns in the local currency" : "returns in US dollars"}. Eligibility: flat USD 250M minimum cap${p.flat || (p.wb && p.industry) ? "; while fewer than 3 stocks pass it, every listed stock of this industry with a market cap is used" : ""}; rebalanced as the methodology states.`;
}

export const describeLevel = (key) => LEVEL_LABEL[levelOf(parseIndexKey(key).scopeKey)];
