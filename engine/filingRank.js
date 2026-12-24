// Reads what a filing says beyond its kind (tracker 1.8-01, 19.EQ-16, 19.EQ-17, 19.TJ-18): the rupee value written in it, whether it is about new
// capacity, and a High / Medium / Low mark by fixed rules. The mark is about how rare or large the event is, never about good or bad.
export const FILING_RANK_VERSION = 1;
const NUM = "([0-9][0-9,]*(?:\\.[0-9]+)?)", CUR = "(?:₹|\\bRs\\b\\.?|\\bINR\\b|\\bRupees\\b)";
const UNIT = { crore: 1, crores: 1, cr: 1, crs: 1, lakh: 0.01, lakhs: 0.01, lac: 0.01, lacs: 0.01, million: 0.1, mn: 0.1, billion: 100, bn: 100 };

/** Largest rupee amount written in the text, in crore; null when none is. A bare number without a rupee sign is never read. */
export function rupeesIn(text = "") {
  let best = null;
  for (const m of String(text).matchAll(new RegExp(`${CUR}\\s*${NUM}\\s*(?:/-)?[\\s-]*(crores?|crs?|lakhs?|lacs?|million|mn|billion|bn)?\\b`, "gi"))) {
    const n = Number(m[1].replace(/,/g, "")), u = m[2]?.toLowerCase(), v = u ? n * UNIT[u] : n / 1e7;
    if (Number.isFinite(v) && v > 0 && (u || n >= 1e5) && (best == null || v > best)) best = v;
  }
  return best == null ? null : Math.round(best * 100) / 100;
}
export const isCapex = (text = "") => /\bcapex\b|capital expenditure|additional (?:\w+ ){0,2}capacity|commissioning of|capacity (?:addition|expansion|enhancement)|(?:expansion|addition|enhancement) of (?:\w+ ){0,3}capacity|green.?field|brown.?field|new (?:manufacturing )?(?:plant|factory|facility|unit)\b|commencement of (?:commercial )?(?:production|operations)|commercial production/i.test(text);
const AUTHORITY = /adjudicat|(?:assessment|demand|penalty|tax|gst) order|show.?cause|order[^.]{0,50}\b(?:tribunal|high court|supreme court|commissioner)\b/i;
/** An "order" from a tax office or a court is not an order won. */
export const kindOfFiling = (r) => (r.cat === "Order won" && AUTHORITY.test(r.text || "") && !/letter of (?:award|acceptance|intent)|purchase order|work order|bagg/i.test(r.text || "") ? "Risk / legal" : r.cat);

const HIGH = new Set(["Buyback", "Open offer", "Delisting", "Merger / demerger", "Insolvency"]);
const MEDIUM = new Set(["Large holding change", "New shares / fund raising", "Bonus / split", "Acquisition", "Sale / closure", "Order won", "Risk / legal", "Results / board meeting"]);
/** capCr = market cap in crore (null when not known). */
export function impactOf(r, capCr = null) {
  const cat = kindOfFiling(r), text = r.text || "", value = rupeesIn(text), share = value != null && capCr > 0 ? value / capCr : null;
  const out = (level, why) => ({ level, why, value, share, cat });
  if (HIGH.has(cat)) return out("High", "Rare event for a company");
  if (/downgrad|(?<!\b(?:no|non|without|any)[\s-]{1,3})\bdefault(?:ed)?\b|\bfraud\b|resignation of (?:the )?(?:statutory )?auditor/i.test(text)) return out("High", "Downgrade, default, fraud or an auditor leaving");
  if (share != null && share >= 0.05 && ["Order won", "Acquisition", "Sale / closure", "New shares / fund raising", "Business update"].includes(cat)) return out("High", "The amount is 5% or more of the company's market value");
  if (MEDIUM.has(cat) || isCapex(text)) return out("Medium", isCapex(text) ? "New capacity or spending" : "Can change the numbers");
  return out("Low", "Routine");
}
