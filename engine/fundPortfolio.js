// A mutual fund's month-end portfolio, read from the file the fund house publishes (SEBI's common layout: name, ISIN, industry or rating, quantity,
// value, % of net assets). Only rows with an ISIN are kept; nothing is filled in. Pure.
export const FUND_PORTFOLIO_VERSION = 7;
const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/, txt = (c) => String(c ?? "").replace(/\s+/g, " ").trim();
const num = (c) => { if (typeof c === "number") return c; const t = txt(c).replace(/[,%₹]/g, "").replace(/[$^#@*]+$/, ""); return /^-?\d*\.?\d+$/.test(t) ? +t : null; };
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** "30th November, 2026", "November 30, 2026", "30-Nov-26" -> "2026-11-30" */
export function dateIn(s) {
  const t = txt(s).replace(/[_%]+/g, " ").toLowerCase();
  let m = /(\d{1,2})(?:st|nd|rd|th)?[\s-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,.-]*(20\d\d|\d\d)(?!\d)/.exec(t), d, mo, y;
  if (m) [, d, mo, y] = m; else { m = /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s-]*(\d{1,2})(?:st|nd|rd|th)?[\s,.-]+(20\d\d)/.exec(t); if (!m) return null; [, mo, d, y] = m; }
  y = +y < 100 ? 2000 + +y : +y; return +d >= 1 && +d <= 31 ? `${y}-${String(MON[mo]).padStart(2, "0")}-${String(+d).padStart(2, "0")}` : null;
}
/** A title without the description behind it: "X Fund (An open ended scheme investing in ...)" -> "X Fund" */
const bareTitle = (l) => l.replace(/\s*[([]?\s*(?:\b(?:an?|the)\s+)?\b(?:open|close)[- ]*ended\b[\s\S]*$/i, "").replace(/[\s([-]+$/, "").trim();
const isTitle = (c) => { const x = txt(c), b = bareTitle(x); return b.length > 6 && b.length < 160 && /\b(fund|etf|fof|plan)\b/i.test(x) && !/mutual fund[\s).]*$|investment manager|^(grand )?total\b|^scheme code/i.test(x); };
const isHead = (r) => r.some((c) => /^isin\b/i.test(txt(c))) && r.some((c) => /%|percent/i.test(txt(c)) && /net|nav|aum|asset/i.test(txt(c)));
const schemeLine = (r) => { const t = r.map(txt).filter(Boolean); return t.length <= 3 && t.some((c) => /^scheme(?: name)?\s*[:-]/i.test(c)) ? t.join(" ").replace(/^scheme(?: name)?\s*[:-]\s*/i, "") : null; };
/** A sheet that holds several schemes, one under the other -> one sheet for each: by a scheme column, a heading row that comes again, or a "SCHEME: name" line.
 *  A sheet with one scheme comes back as it is. */
export function splitSchemes(rows) {
  const heads = rows.flatMap((r, i) => (isHead(r) ? [i] : [])); if (!heads.length) return [rows];
  const head = rows[heads[0]], col = head.findIndex((c) => /^scheme(?:[ _]?name)?$/i.test(txt(c)));
  if (col >= 0) { const by = new Map(); for (const r of rows.slice(heads[0] + 1)) { const n = txt(r[col]); if (!n || /^(grand )?total\b/i.test(n)) continue; if (!by.has(n)) by.set(n, [[`Scheme: ${n}`], head]); by.get(n).push(r); } if (by.size > 1) return [...by.values()]; }
  if (heads.length > 1) {
    const iIsin = (h) => rows[h].findIndex((c) => /^isin\b/i.test(txt(c))), start = heads.map((h, k) => { if (!k) return 0; let i = h - 1; while (i > heads[k - 1] && !ISIN.test(txt(rows[i][iIsin(heads[k - 1])]).toUpperCase())) i--; return i + 1; });
    const parts = heads.map((h, k) => { // the title nearest to the heading is this scheme's; what stands above it can be the notes of the one before
      let t = h - 1; while (t >= start[k] && !rows[t].some(isTitle)) t--; const named = t >= start[k];
      return { named, rows: [...(k && named ? rows.slice(t, h) : rows.slice(start[k], h)), ...rows.slice(h, start[k + 1] ?? rows.length)] };
    });
    const out = []; for (const [k, x] of parts.entries()) if (!k || x.named) out.push(x.rows); else out[out.length - 1] = out.at(-1).concat(x.rows); // a second table with no scheme name above it belongs to the scheme before
    return out.length > 1 ? out : [rows];
  }
  const marks = rows.flatMap((r, i) => (i > heads[0] - 6 && schemeLine(r) ? [i] : [])); if (marks.length < 2) return [rows];
  return marks.map((m, k) => [[`Scheme: ${schemeLine(rows[m])}`], ...rows.slice(0, heads[0]).filter((r) => r.some((c) => dateIn(c))), head, ...rows.slice(m + 1, marks[k + 1] ?? rows.length).filter((r) => r !== head)]);
}
/** One sheet -> { scheme, date, rows: [{ isin, name, industry, weight, valueCr }], total } or null when it is not a portfolio */
export function readPortfolioSheet(rows, { sheet = "" } = {}) {
  const h = rows.findIndex((r) => r.some((c) => /^isin\b/i.test(txt(c))) && r.some((c) => /%|percent/i.test(txt(c)) && /net|nav|aum|asset/i.test(txt(c))));
  if (h < 0) return null;
  const head = rows[h].map(txt), col = (re) => head.findIndex((c) => re.test(c)), iIsin = col(/^isin\b/i), iPct = head.findIndex((c) => /%|percent/i.test(c) && /net|nav|aum|asset/i.test(c)), iName = col(/name|instrument|issuer|security/i), iInd = col(/industry|rating|sector/i), iVal = col(/(market|fair).*value|value.*(lakh|lac|crore|cr)/i);
  const above = rows.slice(0, h).map((r) => r.map(txt).filter(Boolean)), lines = above.flat();
  // "PORTFOLIO STATEMENT OF EDELWEISS LIQUID FUND AS ON NOVEMBER 30, 2026": the name stands between the words
  const stated = lines.map((l) => /\bportfolio(?: statement)? of\s+(.{6,140}?)\s+as on\b/i.exec(l)?.[1]?.replace(/^edel\b/i, "Edelweiss").replace(/\bfnd$/i, "Fund").trim()).find((l) => l && !/mutual fund$/i.test(l));
  const scheme = stated || lines.map((l) => bareTitle(l).replace(/^(scheme name|name of the scheme|scheme)\s*[:-]\s*/i, "").replace(/^[A-Z]{2}\d{2}-/, "")).find((l) => /\b(fund|etf|scheme|fof|plan)\b/i.test(l) && !/mutual fund[\s).]*$/i.test(l) && !/investment manager|asset management|registered office|^back to|^(grand )?total\b|^scheme code/i.test(l) && !/^(monthly |half yearly |portfolio|statement|\(an open)/i.test(l) && l.length > 6 && l.length < 160 && !/open[- ]ended/i.test(l.slice(0, 25)));
  const date = lines.map(dateIn).find(Boolean) || null, out = new Map();
  for (const r of rows.slice(h + 1)) {
    if (out.size && r.some((c) => /^(grand total|(total )?net assets?)\b[^a-z]*$/i.test(txt(c)))) break; // what follows is notes and side tables, not the portfolio
    const isin = txt(r[iIsin]).toUpperCase(); if (!ISIN.test(isin)) continue;
    const w = num(r[iPct]); if (w == null || w < 0 || w > 101) continue; // a minus is a short future on a share the fund also holds, listed under the same ISIN
    const v = iVal >= 0 ? num(r[iVal]) : null, had = out.get(isin);
    if (had) { had.weight += w; if (v != null) had.value = (had.value || 0) + v; } else out.set(isin, { isin, name: txt(r[iName >= 0 && iName !== iIsin ? iName : 0]).slice(0, 160) || isin, industry: iInd >= 0 ? txt(r[iInd]).slice(0, 80) || null : null, weight: w, value: v });
  }
  if (!out.size) return null;
  const list = [...out.values()], sum = list.reduce((a, x) => a + x.weight, 0);
  const k = sum <= 1.6 ? 100 : 1, perCr = iVal >= 0 && /crore|\bcr\b/i.test(head[iVal]) ? 1 : 100; // weights kept as a fraction in some files; values are in lakhs unless the heading says crore
  return { scheme: scheme ? scheme.replace(/\s*\((an|a)\s+(open|close)[\s\S]*$/i, "").replace(/\s*[-–]?\s*(monthly )?portfolio.*$/i, "").trim() : txt(sheet), date, rows: list.map((x) => ({ isin: x.isin, name: x.name, industry: x.industry, weight: +(x.weight * k).toFixed(4), valueCr: x.value == null ? null : +(x.value / perCr).toFixed(4) })), total: +(sum * k).toFixed(2) };
}
const STOP = /\b(formerly.*|erstwhile.*|direct|regular|growth|plan|option|the|india|indian|scheme|mutual)\b/g;
/** One spelling for a scheme name, so a portfolio finds its fund: "DSP Flexi Cap Fund" and "DSP Flexicap Fund" agree */
export const schemeKey = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/\(.*?\)/g, " ").replace(STOP, " ").replace(/[^a-z0-9]/g, "").replace(/exchangetradedfund/g, "etf").replace(/fund(?=$)/, "").replace(/fundof(?:fund)?s?$/, "fof");
/** Stocks and bonds two funds both hold: the smaller weight of each, added up */
export function fundOverlap(a, b) {
  const m = new Map(a.map((x) => [x.isin, x])), both = [];
  for (const x of b) { const y = m.get(x.isin); if (y && x.weight > 0 && y.weight > 0) both.push({ isin: x.isin, name: y.name || x.name, a: y.weight, b: x.weight, both: Math.min(x.weight, y.weight) }); }
  return { pct: both.reduce((t, x) => t + x.both, 0), both: both.sort((x, y) => y.both - x.both) };
}
