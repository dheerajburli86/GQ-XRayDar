// The rupee value of an order inside the document a company filed (tracker 19.EQ-17). Only an amount written beside words such as "order value" or
// "consideration" is taken, and the words are kept as proof; anything else is left unknown rather than guessed. Pure.
import { rupeesIn } from "./filingRank.js";
const NEAR = /(?:order|contract|project|letter of (?:award|intent|acceptance)|work order|purchase order)[^.]{0,60}?(?:value|worth|valued|amount|size|cost)|(?:broad )?consideration|size of the order|value of (?:the )?(?:order|contract|project)|aggregat\w* (?:value|amount)|(?:worth|valued at|amounting to|for (?:a|an) (?:total |aggregate )?(?:value|amount|sum) of)/gi;
const NOT = /turnover|net ?worth|paid.?up|market cap|order book|revenue of|penalt|threshold|materiality/i;
export function orderAmount(doc) {
  const t = String(doc || "").replace(/\s+/g, " "); let best = null;
  for (const m of t.matchAll(NEAR)) {
    const piece = t.slice(m.index, m.index + m[0].length + 140), hit = piece.match(/(?:₹|\bRs\b\.?|\bINR\b|\bRupees\b)\s*[0-9][0-9,]*(?:\.[0-9]+)?\s*(?:\/-)?[\s-]*(?:crores?|crs?|lakhs?|lacs?|million|mn|billion|bn)?\b/i); if (!hit) continue;
    const said = piece.slice(0, hit.index + hit[0].length); if (NOT.test(said) || /[.;]\s+[A-Z]/.test(said.slice(m[0].length).replace(/Rs\./g, "Rs"))) continue;
    const v = rupeesIn(hit[0]); if (v != null && (best == null || v > best.amount)) best = { amount: v, quote: t.slice(Math.max(0, m.index - 40), m.index + said.length + 30).trim().slice(0, 260) };
  }
  return best;
}
