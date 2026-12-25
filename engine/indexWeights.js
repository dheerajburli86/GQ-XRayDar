// Official index weights, read from NSE Indices' month-end tables. Pure.
export const INDEX_WEIGHTS_VERSION = 1;
const txt = (c) => String(c ?? "").replace(/\s+/g, " ").trim(), num = (c) => { const t = txt(c).replace(/[,%]/g, ""); return /^-?\d*\.?\d+$/.test(t) ? +t : null; };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** The month ends before `now`, newest first: { tag: "Nov2026", end: "2026-11-30" } */
export function lastMonths(now, n = 2) { const out = []; for (let i = 1; i <= n; i++) { const e = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 0)); out.push({ tag: `${MON[e.getUTCMonth()]}${e.getUTCFullYear()}`, end: e.toISOString().slice(0, 10) }); } return out; }
/** One spelling for an index name in a file, a stock list and our own list */
export const indexKey = (s) => txt(s).toLowerCase().replace(/^ind_/, "").replace(/\.(csv|xlsx?)$/, "").replace(/\b(index|list)\b|list$/g, " ").replace(/&/g, "and").replace(/[^a-z0-9]/g, "").replace(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(20)?\d\d$/, "").replace(/^cnx/, "nifty");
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
