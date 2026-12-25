// Index weights: NSE Indices' month-end tables and PDFs, holdings of funds that copy an index, and what follows from them. Pure.
import { BSE_CODE, BSE_BROAD, BSE_SECTORS, BSE_CHECK, BSE_MEMBERS_FROM, BSE_MEMBERS_UNTIL } from "./reference/bseMembers.js";
export const INDEX_WEIGHTS_VERSION = 2;
const txt = (c) => String(c ?? "").replace(/\s+/g, " ").trim(), num = (c) => { const t = txt(c).replace(/[,%]/g, ""); return /^-?\d*\.?\d+$/.test(t) ? +t : null; };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The month ends before `now`, newest first: { tag: "Nov2026", end: "2026-11-30" } */
export function lastMonths(now, n = 2) { const out = []; for (let i = 1; i <= n; i++) { const e = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 0)); out.push({ tag: `${MON[e.getUTCMonth()]}${e.getUTCFullYear()}`, end: e.toISOString().slice(0, 10) }); } return out; }
/** One spelling for an index name in a file, a stock list and our own list */
const rawKey = (s) => txt(s).toLowerCase().replace(/^ind_/, "").replace(/\.(csv|xlsx?)$/, "").replace(/\b(index|list)\b|list$/g, " ").replace(/&/g, "and").replace(/[^a-z0-9]/g, "").replace(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(20)?\d\d$/, "").replace(/^cnx/, "nifty");
// the same index under a short or older name
const SAME = { nifty: "nifty50", niftyfinance: "niftyfinancialservices", niftyfinservice: "niftyfinancialservices", niftyinfra: "niftyinfrastructure", niftyconsumption: "niftyindiaconsumption", sensex: "bsesensex", niftycapitalmarket: "niftycapitalmarkets" };
export const indexKey = (s) => { const k = rawKey(s); return SAME[k] || k; };
/** One table -> { index, rows: [{ symbol, name, industry, weight }] } or null when it is not a weights table */
export function weightTable(rows, { file = "", sheet = "" } = {}) {
  const h = rows.findIndex((r) => r.some((c) => /symbol/i.test(txt(c))) && r.some((c) => /weight/i.test(txt(c)))); if (h < 0) return null;
  const head = rows[h].map(txt), at = (re) => head.findIndex((c) => re.test(c)), iS = at(/symbol/i), iW = at(/weight/i), iN = at(/security|company|name/i), iI = at(/industry|sector/i), out = new Map();
  for (const r of rows.slice(h + 1)) { const s = txt(r[iS]).toUpperCase(), w = num(r[iW]); if (!/^[A-Z0-9&-]{1,25}$/.test(s) || w == null || w < 0 || /^TOTAL$/.test(s)) continue; out.set(s, { symbol: s, name: iN >= 0 ? txt(r[iN]) || null : null, industry: iI >= 0 ? txt(r[iI]) || null : null, weight: w }); }
  const list = [...out.values()], sum = list.reduce((a, x) => a + x.weight, 0); if (list.length < 5 || !(sum > 0)) return null;
  const k = sum < 1.6 ? 100 : 1; if (Math.abs(sum * k - 100) > 3) return null; // a table whose weights do not add up to 100 is not one we understand
  const title = rows.slice(0, h).flat().map(txt).find((t) => /nifty/i.test(t) && t.length < 90), base = file.split("/").pop().replace(/\.(csv|xlsx?)$/i, "").replace(/[_-]+/g, " ").replace(/\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(20)?\d\d\s*$/i, "").trim();
  return { index: title || (/nifty/i.test(sheet) ? txt(sheet) : base), rows: list.map((x) => ({ ...x, weight: +(x.weight * k).toFixed(4) })) };
}
/** Sector weights of an index under any sector naming: sectorOf(symbol) -> name or null */
export function sectorWeights(rows, sectorOf) { const m = new Map(); for (const r of rows) { const s = sectorOf(r.symbol) || r.industry || "Other"; m.set(s, (m.get(s) || 0) + r.weight); } return [...m].map(([sector, weight]) => ({ sector, weight })).sort((a, b) => b.weight - a.weight); }

const SECTORS = ["Automobile and Auto Components", "Capital Goods", "Chemicals", "Construction Materials", "Construction", "Consumer Durables", "Consumer Services", "Diversified", "Fast Moving Consumer Goods", "Financial Services", "Forest Materials", "Healthcare", "Information Technology", "Media, Entertainment & Publication", "Metals & Mining", "Oil, Gas & Consumable Fuels", "Power", "Realty", "Services", "Telecommunication", "Textiles", "Utilities"];
/** NSE's month-end PDF as text with its lines kept -> { index, date, rows } or null. A line is: symbol, name, industry, close, index market value, weight. */
export function weightPdf(text) {
  const lines = String(text || "").split("\n").map(txt), head = lines.find((l) => /^constituents of\s+/i.test(l)); if (!head) return null;
  const out = new Map(); let date = null;
  for (const l of lines) {
    if (!date) { const m = /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (20\d\d)$/.exec(l); if (m) date = `${m[3]}-${String(MON.indexOf(m[1].slice(0, 3)) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`; }
    const m = /^([A-Z0-9][A-Z0-9&-]*)\s+(.+?)\s+([\d,]+\.\d+)\s+([\d,]+)\s+(\d{1,3}\.\d+)$/.exec(l); if (!m) continue;
    const industry = SECTORS.filter((x) => m[2].toLowerCase().endsWith(x.toLowerCase())).sort((a, b) => b.length - a.length)[0] || null, name = industry ? m[2].slice(0, -industry.length).trim() : m[2];
    out.set(m[1], { symbol: m[1], name: name || null, industry, weight: +m[5] });
  }
  const rows = [...out.values()], sum = rows.reduce((a, x) => a + x.weight, 0);
  return rows.length < 5 || Math.abs(sum - 100) > 1 ? null : { index: head.replace(/^constituents of\s+/i, "").replace(/^NIFTY\b/, "Nifty"), date, rows };
}
const HOUSE = /^(nippon india|dsp|hdfc|tata|groww|baroda bnp paribas|sbi|helios|parag parikh|icici prudential|uti|motilal oswal|kotak|axis|bandhan|mirae asset|aditya birla sun life)\s+/i;
// funds whose name is not the name of their index
const NAMED = { "etf nifty 50 bees": "Nifty 50", "etf nifty bank bees": "Nifty Bank", "etf nifty psu bank bees": "Nifty PSU Bank", "etf nifty next 50 junior bees": "Nifty Next 50", "etf nifty infrastructure bees": "Nifty Infrastructure", "etf nifty 50 shariah bees": "Nifty50 Shariah", "etf nifty dividend opportunities 50": "Nifty Dividend Opportunities 50" };
/** The index a fund copies, read from its name: "DSP BSE Sensex Next 30 ETF" -> "BSE Sensex Next 30"; null for any other fund. */
export function fundIndex(scheme) {
  const s = txt(scheme); if (!/\b(index fund|etf|bees)\b/i.test(s) || !/\b(bse|nifty\s?\d*|sensex)/i.test(s) || /\bfof\b|fund of fund|g-?sec|gilt|sdl|crisil|liquid|1d rate|arbitrage|debt|hybrid|\b\d\d:\d\d\b.*bond/i.test(s)) return null;
  const bare = s.replace(HOUSE, ""), named = NAMED[bare.toLowerCase()]; if (named) return named;
  const n = bare.replace(/\b(exchange traded fund|index fund|etf|plan|bees)\b/gi, " ").replace(/^[\s-]+|[\s-]+$/g, "").replace(/\s+-\s+/g, " ").replace(/\s+/g, " ").trim();
  if (!/^(bse|nifty|sensex)/i.test(n) || n.length < 5) return null;
  const KEEP = /^(BSE|SENSEX|PSU|CPSE|IT|FMCG|FPI|ESG|EV|MNC|IPO|TMC|II)$/; // "REALTY" is shouting, "PSU" is a name
  return n.replace(/^sensex/i, "BSE SENSEX").replace(/[A-Za-z]{2,}/g, (w) => (KEEP.test(w.toUpperCase()) ? w.toUpperCase() : /^[A-Z]+$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w)).replace(/^nifty/i, "Nifty").replace(/^(Nifty) ?(?=\d)/, "$1 ").replace(/\bQlty\b/i, "Quality").replace(/^Nifty 50 Shariah/, "Nifty50 Shariah");
}
const scale = (rows) => { const t = rows.reduce((a, x) => a + x.weight, 0); return rows.map((x) => ({ ...x, weight: +((x.weight * 100) / t).toFixed(4) })).sort((a, b) => b.weight - a.weight); };
/** A fund's holdings as index weights: shares only, cash left out, made to add up to 100. Null when the fund is not nearly all shares. */
export function weightsFromFund(holdings) {
  const eq = holdings.filter((h) => /^INE/.test(h.isin) && h.weight > 0), t = eq.reduce((a, x) => a + x.weight, 0);
  return eq.length < 5 || t < 97 || t > 104 ? null : scale(eq.map((h) => ({ symbol: h.symbol || h.isin, scrip: h.scrip ?? BSE_CODE[h.isin.slice(0, 9)] ?? null, name: h.name || null, industry: h.industry || null, weight: h.weight })));
}
/** Indices inside the BSE 500. They weigh companies by freely traded shares as the BSE 500 does, so their weights follow from its weights: exactly for the
 *  size indices, and only as an estimate for the sector ones (BSE may cap a company there). Uses the member lists only while they are in force. */
export function bseInside(rows500, date) {
  if (!date || date < BSE_MEMBERS_FROM || date > BSE_MEMBERS_UNTIL) return [];
  const by = new Map(rows500.filter((r) => r.scrip).map((r) => [+r.scrip, r])), out = [];
  for (const [set, kind] of [[BSE_BROAD, "derived"], [BSE_SECTORS, "estimate"], [BSE_CHECK, "check"]]) for (const [index, codes] of Object.entries(set)) {
    const has = codes.map((c) => by.get(c)).filter(Boolean); if (has.length < 5 || has.length < codes.length * 0.97) continue;
    out.push({ index, kind, rows: scale(has), missing: codes.length - has.length });
  }
  return out;
}
/** Largest gap between two sets of weights for the same index, in points */
export function weightGap(a, b) { const m = new Map(a.map((x) => [symbolKey(x.symbol), x.weight])); let g = 0; for (const x of b) g = Math.max(g, Math.abs(x.weight - (m.get(symbolKey(x.symbol)) ?? 0))); return g; }
/** One spelling of a trading symbol: "BAJAJ-AUTO", "BAJAJ_AUTO" and "BAJAJ-AUTO-BE" are one company */
export const symbolKey = (x) => String(x || "").toUpperCase().replace(/-(EQ|BE|BZ|ST|SM)$/, "").replace(/[_-]/g, "");
