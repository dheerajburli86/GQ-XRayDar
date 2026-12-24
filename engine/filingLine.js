// The line of a filed result a figure came from. NSE publishes each result as a web document of tables; this reads the rows and finds the ones that
// carry a stored figure, by its label AND its value, so a figure that is not in the document is never pointed at. Pure.
export const FILING_LINE_VERSION = 1;
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (h) => h.replace(/<[^>]*>/g, " ").replace(/&(#\d+|#x[\da-f]+|\w+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(Math.min(0x10ffff, /^#x/i.test(e) ? parseInt(e.slice(2), 16) : +e.slice(1)) || 32) : ENT[e.toLowerCase()] ?? " ")).replace(/\s+/g, " ").trim();
/** "73,18,800.00" -> 7318800, "(1,900.00)" -> -1900; anything else -> null */
export const cellNumber = (t) => { const m = /^\(?\s*(-?[\d,]+(?:\.\d+)?)\s*\)?$/.exec(t || ""); if (!m || !/\d/.test(m[1])) return null; const v = +m[1].replace(/,/g, ""); return /^\(/.test(t) ? -v : v; };
/** html -> { unit, rows: [[text, ...], ...] } (text only, no markup leaves here) */
export function filingRows(html, max = 1500) {
  const body = String(html).replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " "), rows = [];
  for (const tr of body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) { const c = [...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((x) => plain(x[1]).slice(0, 400)); if (c.some(Boolean)) rows.push(c); if (rows.length >= max) break; }
  return { unit: /Amount in \(([^)<]{2,20})\)/i.exec(body)?.[1]?.trim() || null, rows };
}
const PER_CR = { lakhs: 100, lakh: 100, crores: 1, crore: 1, millions: 10, million: 10, thousands: 1e4, billions: 0.01, actual: 1e7, rupees: 1e7 };
const LABEL = { rev: /revenue from operations|interest earned|^total interest|total income from operations|net premium|premium earned|revenue/i, inc: /^total income/i, oi: /^other income/i, exp: /^total expenses/i, int: /finance costs?|interest expended/i, dep: /depreciation/i, pbe: /before exceptional/i, pbt: /profit.*before tax/i, exc: /^exceptional items/i, tax: /^total tax|tax expenses?/i, pat: /profit.*for (?:the )?period|net profit/i, own: /owners of (?:the )?parent|attributable to (?:the )?(?:owners|equity)|profit.*for (?:the )?period|net profit/i, eps: /basic earnings|basic eps|earnings? .*per .*share|basic/i, opb: /operating profit before provision/i, prov: /provisions? \(?other than tax/i };
/** q: the stored figures (₹ crore, EPS in ₹). -> { key: { row, col } } for each figure found in the document */
export function filingLines(doc, q) {
  const { rows, unit } = doc, nums = rows.map((r) => r.map(cellNumber)), stated = PER_CR[(unit || "").toLowerCase().replace(/^in |^rs\.? ?(in )?/g, "")];
  const find = (key, k) => { const v = q[key]; if (v == null || !LABEL[key] || (v === 0 && key !== "exc")) return null; const tol = key === "eps" ? 0.0051 : Math.max(0.51, 0) * k, want = key === "eps" ? v : v * k;
    for (let i = 0; i < rows.length; i++) { const lab = rows[i].filter((_, j) => nums[i][j] == null).sort((a, b) => b.length - a.length)[0] || ""; if (!LABEL[key].test(lab)) continue; const col = nums[i].findIndex((n, j) => n != null && j > 0 && Math.abs(n - want) <= tol); if (col >= 0) return { row: i, col }; } return null; };
  // the unit is stated in the document; when it is not, the one that explains most of the figures is used
  let best = null; for (const k of stated ? [stated] : [100, 1, 10, 1e7, 1e4]) { const hit = Object.fromEntries(Object.keys(LABEL).map((key) => [key, find(key, k)]).filter((x) => x[1])); if (!best || Object.keys(hit).length > Object.keys(best).length) best = hit; }
  return best;
}
/** Which lines stand behind a figure of the result card. Operating profit is worked out, so it points at its parts. */
export const BEHIND = { sales: ["rev"], op: ["opb", "pbe", "int", "dep", "oi"], profit: ["own", "pat"], eps: ["eps"] };
export function linesBehind(lines, what) { const l = (BEHIND[what] || []).map((k) => lines[k]).filter(Boolean); return what === "op" ? (lines.opb ? [lines.opb] : l) : l.slice(0, 1); }
