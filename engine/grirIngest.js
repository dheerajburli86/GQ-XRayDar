// GRIR document receiver (owner, 17 Dec 2026: "people upload their portfolio documents and the GRIR receiver reads them").
// Pure, rule-based reading of an uploaded sheet or PDF into GRIR payload entries (engine/grir.js shape). No external LLM:
// every value is matched by a label or column heading from the tables below, parsed by fixed rules, and reported back
// (found / missing) so the person sees exactly what was read before anything is drawn. A label that is not recognised is
// listed, never guessed. Used in the browser (preview) and on the server (files). Nothing here touches a database.
import { checkStock, pfrfStars } from "./grir.js";

export const GRIR_INGEST_VERSION = "1.0.0";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "");

// field -> accepted headings / labels (compared after norm(): letters and digits only). First field to claim a heading wins.
export const FIELDS = {
  isin: ["isin", "isincode"],
  nse_symbol: ["nsesymbol", "symbol", "ticker", "nse", "scrip", "scripname", "tradingsymbol", "nsecode", "stocksymbol"],
  bse_code: ["bsecode", "bse", "bsescripcode", "scripcode", "bsescrip"],
  company_name: ["company", "companyname", "name", "stock", "stockname", "securityname"],
  basis: ["basis", "statementbasis", "consolidatedstandalone", "resultbasis"],
  quarter: ["quarter", "iptquarter", "theiptquarter", "qtr", "resultquarter", "iptqtr"],
  period: ["period", "iptperiod", "quarterperiod"],
  filed_at: ["filedat", "filed", "filingdate", "filingdatetime", "resultdate", "announcementdate", "datefiled", "iptfiled", "iptfilingdate"],
  ipt_price: ["iptprice", "theiptprice", "priceatipt", "iptcmp", "ipt", "iptrate", "theipt", "iptclose"],
  ipt_price_date: ["iptdate", "iptpricedate", "theiptdate", "dateofipt", "iptpricedt"],
  grade: ["iptgrade", "grade", "iptscore", "iptstars", "theiptgrade", "iptrating", "iptgradeout5"],
  sales_yoy_pct: ["salesyoy", "salesyoygrowth", "salesgrowth", "revenueyoy", "salesyoypct", "salesyoyofcent", "salesgrowthyoy", "revenuegrowthyoy"],
  ebitda_yoy_pct: ["ebitdayoy", "ebitdayoygrowth", "ebitdagrowth", "ebitdayoypct", "ebitdagrowthyoy", "opyoy"],
  pat_yoy_pct: ["patyoy", "patyoygrowth", "patgrowth", "patyoypct", "profitgrowthyoy", "netprofityoy", "patgrowthyoy"],
  ebitda_margin_now: ["ebitdamargin", "ebitdam", "opm", "ebitdamarginnow", "ebitdamarginpct", "ebitdamargincurrent"],
  ebitda_margin_prev: ["ebitdamarginprev", "ebitdamarginyearago", "ebitdamarginly", "ebitdamarginpy", "ebitdamarginprevious", "ebitdamarginlastyear"],
  pat_margin_now: ["patmargin", "patm", "npm", "patmarginnow", "patmarginpct", "patmargincurrent", "netmargin"],
  pat_margin_prev: ["patmarginprev", "patmarginyearago", "patmarginly", "patmarginpy", "patmarginprevious", "patmarginlastyear"],
  rbp_weak_price: ["rbpweak", "rbpweakprice", "weakrbp", "rbpweakprc"],
  rbp_weak_date: ["rbpweakdate", "weakrbpdate"],
  rbp_strong_price: ["rbpstrong", "rbpstrongprice", "strongrbp", "rbpstrongprc"],
  rbp_strong_date: ["rbpstrongdate", "strongrbpdate"],
  psc_session: ["pscsession", "psc", "pscsessionno", "pscday"],
  lead_pts: ["leadpts", "leadpoints", "lead", "leadpt"],
  status: ["status", "iptstatus", "teststatus", "iptoutcome"],
  ipots: ["ipots", "ipotsdetail", "ipotlist", "laterquarters", "ipotsquarters"],
  ipots_score: ["ipotsscore", "ipotsstars", "ipotstotal"],
  pfrf_score: ["pfrf", "pfrfscore", "pfrfv16", "pfrfv", "pfrfmarks", "pfrfpoints"],
  pfrf_stars: ["pfrfstars", "pfrfrating"],
  latest_price: ["latestclose", "latestprice", "cmp", "ltp", "close", "lastprice", "currentprice", "latestcloseprice"],
  latest_date: ["latestdate", "asof", "pricedate", "closedate", "latestclosedate", "cmpdate"],
};
const LOOKUP = (() => { const m = new Map(); for (const [f, list] of Object.entries(FIELDS)) for (const h of list) if (!m.has(h)) m.set(h, f); return m; })();
// Headings often carry a unit or a model version: "IPT Price (Rs)", "RBP Strong (Rs)", "PFRF V16 Score". Try the plain form, then without
// the version tag, then without a trailing unit, then both.
const UNIT_TAIL = /(rs|inr|rupees|rupee|rscr)$/;
const noVersion = (k) => k.replace(/v\d+/g, "");
export function fieldOf(heading) {
  const k = norm(heading); if (!k) return null;
  for (const c of [k, noVersion(k), k.replace(UNIT_TAIL, ""), noVersion(k).replace(UNIT_TAIL, "")]) { const f = LOOKUP.get(c); if (f) return f; }
  return null;
}
/** Columns the sheet carries that the system works out itself (never read, never reported as unknown). */
const IGNORED = new Set(["", "sno", "srno", "slno", "no", "changefromipt", "30cagrtarget", "cagrtarget", "oftord", "tord", "tordstars", "tordstar", "pfrfstars5", "rank", "weight", "qty", "quantity", "avgcost", "invested", "currentvalue", "pl", "pnl"]);
const isIgnored = (c) => { const k = norm(c).replace(/^\d+/, (m) => m); return IGNORED.has(k) || IGNORED.has(k.replace(/^\d+/, "")); };

const DATE_FIELDS = new Set(["filed_at", "ipt_price_date", "rbp_weak_date", "rbp_strong_date", "latest_date"]);
const NUM_FIELDS = new Set(["ipt_price", "grade", "sales_yoy_pct", "ebitda_yoy_pct", "pat_yoy_pct", "rbp_weak_price", "rbp_strong_price", "psc_session", "lead_pts", "ipots_score", "pfrf_score", "pfrf_stars", "latest_price"]);
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

/** A number from text: strips currency, commas, %, stars; (12.5) is negative. null when there is no number. */
export function num(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim();
  if (!s || /^(-|—|–|na|n\/a|nil|none|null)$/i.test(s)) return null;
  const neg = /^\(.*\)$/.test(s);
  s = s.replace(/[₹$€£,%★*\s]|rs\.?|inr|usd|crore|cr\b/gi, "").replace(/^\((.*)\)$/, "$1");
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

const pad = (n) => String(n).padStart(2, "0");
const okYmd = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
/** An ISO date (yyyy-mm-dd) from the usual forms: 2026-05-05, 05/05/2026, 5-May-26, 5 May 2026, May 5, 2026, an Excel serial. null otherwise. */
export function parseDate(v) {
  if (v == null || v === "") return null;
  if (v instanceof Date) return Number.isNaN(+v) ? null : v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 30000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m && okYmd(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; if (okYmd(y, +m[2], +m[1])) return `${y}-${pad(m[2])}-${pad(m[1])}`; }
  m = s.match(/^(\d{1,2})[\s\-/.]*([A-Za-z]{3,9})[\s\-/.,]*(\d{2,4})/);
  if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()], y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; if (mo && okYmd(y, mo, +m[1])) return `${y}-${pad(mo)}-${pad(m[1])}`; }
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m) { const mo = MONTHS[m[1].slice(0, 3).toLowerCase()]; if (mo && okYmd(+m[3], mo, +m[2])) return `${m[3]}-${pad(mo)}-${pad(m[2])}`; }
  return null;
}

/** "Q4 FY26" from Q4FY26, Q4 FY2026, Q4-FY26, FY26 Q4. null when it is not a quarter label. */
export function quarterLabel(v) {
  const s = String(v ?? "").toUpperCase();
  let m = s.match(/Q\s*([1-4])\s*[-_/ ]*\s*FY\s*'?(\d{2,4})/);
  if (!m) { const m2 = s.match(/FY\s*'?(\d{2,4})\s*[-_/ ]*\s*Q\s*([1-4])/); if (m2) m = [null, m2[2], m2[1]]; }
  if (!m) return null;
  return `Q${m[1]} FY${String(m[2]).slice(-2)}`;
}

/** Two numbers from "19.7 / 15.5", "19.7 (15.5)", "19.7, 15.5" -> [19.7, 15.5]; one number -> [n]. */
function twoNums(v) {
  const found = String(v ?? "").match(/-?\d+(?:\.\d+)?/g);
  return found ? found.slice(0, 2).map(Number) : [];
}

/** IPOTS (every quarterly trigger after THE IPT) from text like "Q1 FY27: 49.9% 1★; Q2 FY27: 54.8% 1★ (23-Oct-2026)". */
export function parseIpots(text) {
  const out = [];
  const s = String(text ?? "");
  const parts = s.split(/(?=\bQ\s*[1-4]\s*[-_/ ]*FY\s*'?\d{2,4}\b)/i).map((x) => x.trim()).filter(Boolean);
  for (const p of parts) {
    const q = quarterLabel(p); if (!q) continue;
    const rest = p.replace(/\bQ\s*[1-4]\s*[-_/ ]*FY\s*'?\d{2,4}\b/i, "");
    const star = rest.match(/(\d(?:\.\d)?)\s*(?:★|\*|stars?\b)/i);
    const dateMatch = rest.match(/\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[\s-][A-Za-z]{3,9}[\s-,]*\d{2,4}/);
    const withoutDate = dateMatch ? rest.replace(dateMatch[0], " ") : rest;
    const withoutStar = star ? withoutDate.replace(star[0], " ") : withoutDate;
    const yoy = withoutStar.match(/-?\d+(?:\.\d+)?\s*%/) || withoutStar.match(/-?\d+(?:\.\d+)?/);
    const e = { quarter: q };
    const d = dateMatch ? parseDate(dateMatch[0]) : null;
    if (d) e.filed = d;
    if (yoy) e.sales_yoy_pct = parseFloat(yoy[0]);
    if (star) e.stars = parseFloat(star[1]);
    out.push(e);
  }
  return out;
}

/** raw = { field: text } -> one GRIR payload stock. Only fields that were found are set. */
export function buildStock(raw0) {
  let raw = raw0;
  const g = (k) => (raw[k] == null || String(raw[k]).trim() === "" ? null : raw[k]);
  const n = (k) => num(g(k));
  const d = (k) => parseDate(g(k));
  const s = {};
  const isin = g("isin") && String(g("isin")).toUpperCase().match(/[A-Z]{2}[A-Z0-9]{9}[0-9]/)?.[0];
  if (isin) s.isin = isin;
  const sym = g("nse_symbol") ? String(g("nse_symbol")).trim().toUpperCase().replace(/^(NSE|BSE)[:\s]+/, "").replace(/\.(NS|BO)$/, "") : null;
  if (sym && /^\d{5,6}$/.test(sym)) { if (!g("bse_code")) raw = { ...raw, bse_code: sym }; } // a symbol column that holds a number is a BSE scrip code
  else if (sym) s.nse_symbol = sym;
  if (g("bse_code") && /^\d{5,6}$/.test(String(g("bse_code")).trim())) s.bse_code = String(g("bse_code")).trim();
  if (g("company_name")) s.company_name = String(g("company_name")).trim();
  s.basis = /stand/i.test(String(g("basis") || "")) ? "standalone" : "consolidated";
  const ipt = {};
  const q = quarterLabel(g("quarter")); if (q) ipt.quarter = q; else if (g("quarter")) ipt.quarter = String(g("quarter")).trim();
  if (g("period")) ipt.period = String(g("period")).trim();
  const fa = g("filed_at") ? (String(g("filed_at")).includes("T") ? String(g("filed_at")).trim() : d("filed_at")) : null; if (fa) ipt.filed_at = fa;
  if (n("ipt_price") != null) ipt.ipt_price = n("ipt_price");
  if (d("ipt_price_date")) ipt.ipt_price_date = d("ipt_price_date");
  else if (fa) ipt.ipt_price_date = String(fa).slice(0, 10); // the filing day stands in until a price date is given; the server warns
  if (n("grade") != null) ipt.grade = n("grade");
  for (const k of ["sales_yoy_pct", "ebitda_yoy_pct", "pat_yoy_pct"]) if (n(k) != null) ipt[k] = n(k);
  for (const [key, now, prev] of [["ebitda_margin_pct", "ebitda_margin_now", "ebitda_margin_prev"], ["pat_margin_pct", "pat_margin_now", "pat_margin_prev"]]) {
    let a = twoNums(g(now)); const b = g(prev) ? twoNums(g(prev)) : [];
    if (a.length === 2) ipt[key] = a; else if (a.length === 1 && b.length) ipt[key] = [a[0], b[0]]; else if (a.length === 1) ipt[key] = [a[0], null];
  }
  const rb = (p, dt) => { const price = n(p); if (price == null) return null; const o = { price }; if (d(dt)) o.date = d(dt); return o; };
  const weak = rb("rbp_weak_price", "rbp_weak_date"); if (weak) ipt.rbp_weak = weak;
  const strong = rb("rbp_strong_price", "rbp_strong_date");
  if (strong) { if (n("psc_session") != null) strong.psc_session = n("psc_session"); if (n("lead_pts") != null) strong.lead_pts = n("lead_pts"); ipt.rbp_strong = strong; }
  if (g("status")) ipt.status = String(g("status")).trim();
  if (Object.keys(ipt).length) s.the_ipt = ipt;
  if (g("ipots")) { const l = parseIpots(g("ipots")); if (l.length) s.ipots = l; }
  if (n("ipots_score") != null) s.ipots_score = n("ipots_score");
  if (n("pfrf_score") != null) { const score = n("pfrf_score"); s.pfrf = { score, stars: pfrfStars(score), basis: s.basis }; }
  else if (n("pfrf_stars") != null) s.pfrf = { score: null, stars: n("pfrf_stars"), basis: s.basis };
  if (n("latest_price") != null) { s.latest_close = { price: n("latest_price") }; if (d("latest_date")) s.latest_close.date = d("latest_date"); }
  return s;
}

const hasIdentity = (r) => r.isin || r.nse_symbol || r.bse_code || r.company_name;

/** A grid of cells (rows of arrays) -> stocks. Finds the heading row itself (first 40 rows, at least 3 known headings). */
export function fromRows(rows) {
  const grid = (rows || []).map((r) => (Array.isArray(r) ? r : []));
  let hi = -1, map = null;
  for (let i = 0; i < Math.min(grid.length, 40); i++) {
    const m = grid[i].map((c) => fieldOf(c));
    const known = new Set(m.filter(Boolean));
    if (known.size >= 3 && [...known].some((k) => ["isin", "nse_symbol", "bse_code", "company_name"].includes(k))) { hi = i; map = m; break; }
  }
  if (hi < 0) return null;
  const unknown = grid[hi].filter((c, j) => String(c ?? "").trim() && !map[j] && !isIgnored(c)).map(String);
  const stocks = [];
  for (let i = hi + 1; i < grid.length; i++) {
    const raw = {};
    grid[i].forEach((c, j) => { const f = map[j]; if (f && raw[f] == null && c != null && String(c).trim() !== "") raw[f] = c; });
    if (!hasIdentity(raw)) continue;
    // a repeated heading row or a totals line carries no data
    if (fieldOf(raw.nse_symbol) || /^(total|average|avg|summary)/i.test(String(raw.company_name || raw.nse_symbol || ""))) continue;
    stocks.push(buildStock(raw));
  }
  return { stocks, unknown, headingRow: hi + 1 };
}

/** Free text (a PDF's text layer, a pasted note) -> stocks. A table-like text is tried first; otherwise "label: value" lines per company. */
export function fromText(text) {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\u00a0/g, " ").trimEnd());
  // 1) table-like: split every line on tabs, pipes or runs of 2+ spaces and look for a heading row
  const grid = lines.map((l) => l.split(/\t|\s*\|\s*|\s{2,}/).map((c) => c.trim()).filter((c, i, a) => c !== "" || a.length === 1));
  const t = fromRows(grid);
  if (t && t.stocks.length) return { ...t, format: "table" };
  // 2) label: value blocks, one per company; a block starts at the line holding an ISIN (the line before it names the company)
  const isinAt = lines.map((l, i) => (/\bIN[A-Z0-9]{9}\d\b/.test(l) ? i : -1)).filter((i) => i >= 0);
  const blocks = [];
  if (isinAt.length) {
    isinAt.forEach((at, k) => {
      let start = at;
      const prev = lines[at - 1];
      if (at > 0 && prev && prev.trim() && !/[:=]/.test(prev) && prev.length < 80 && !isinAt.includes(at - 1)) start = at - 1;
      const end = k + 1 < isinAt.length ? (lines[isinAt[k + 1] - 1] && !/[:=]/.test(lines[isinAt[k + 1] - 1]) && lines[isinAt[k + 1] - 1].length < 80 ? isinAt[k + 1] - 1 : isinAt[k + 1]) : lines.length;
      blocks.push(lines.slice(start, end));
    });
  } else blocks.push(lines);
  const unknown = new Set(), stocks = [];
  for (const b of blocks) {
    const raw = {};
    for (const l of b) {
      const m = l.match(/^\s*([A-Za-z][A-Za-z0-9 /&().%'’-]{0,44}?)\s*(?:[:=]|\s-\s|\s–\s|\s{2,}|\t)\s*(.+)$/);
      if (!m) { const iso = l.match(/\bIN[A-Z0-9]{9}\d\b/); if (iso && !raw.isin) raw.isin = iso[0]; continue; }
      const f = fieldOf(m[1]);
      if (!f) { unknown.add(m[1].trim()); continue; }
      if (raw[f] == null) raw[f] = m[2].trim();
    }
    const iso = b.join(" ").match(/\bIN[A-Z0-9]{9}\d\b/); if (iso && !raw.isin) raw.isin = iso[0];
    if (!raw.company_name && b.length && b[0].trim() && !/[:=]/.test(b[0]) && !/\bIN[A-Z0-9]{9}\d\b/.test(b[0]) && b[0].length < 80) raw.company_name = b[0].trim();
    if (!raw.company_name && b.length && /\bIN[A-Z0-9]{9}\d\b/.test(b[0]) && !/[:=]/.test(b[0])) { const nm = b[0].replace(/\bIN[A-Z0-9]{9}\d\b/, "").replace(/[-–|,()]+/g, " ").trim(); if (nm) raw.company_name = nm; }
    if (hasIdentity(raw) && Object.keys(raw).length >= 3) stocks.push(buildStock(raw));
  }
  return { stocks, unknown: [...unknown], format: "text" };
}

const stockKey = (s) => s.isin || s.nse_symbol || s.bse_code || (s.company_name || "").toLowerCase();
/** Same company in two files: fill the blanks of the first from the second (never overwrite a value that is already there). */
export function mergeStocks(list) {
  const by = new Map();
  for (const s of list) {
    const k = stockKey(s); if (!k) continue;
    const alt = [...by.keys()].find((x) => x !== k && ((s.isin && by.get(x).isin === s.isin) || (s.nse_symbol && by.get(x).nse_symbol === s.nse_symbol)));
    const key = by.has(k) ? k : alt || k;
    if (!by.has(key)) { by.set(key, s); continue; }
    const a = by.get(key);
    for (const [f, v] of Object.entries(s)) {
      if (f === "the_ipt" || f === "pfrf" || f === "latest_close") a[f] = { ...v, ...(a[f] || {}) };
      else if (a[f] == null || (Array.isArray(a[f]) && !a[f].length)) a[f] = v;
    }
  }
  return [...by.values()];
}

/** What was read for each stock, what is still missing, and whether GRIR can be drawn from it as it stands. */
export function reportFor(stocks) {
  return stocks.map((s) => {
    const chk = checkStock(s);
    const found = [];
    if (s.isin) found.push("ISIN"); if (s.nse_symbol) found.push("symbol"); if (s.the_ipt?.quarter) found.push("THE IPT quarter");
    if (s.the_ipt?.ipt_price > 0) found.push("THE IPT price"); if (s.the_ipt?.ipt_price_date) found.push("THE IPT date"); if (s.the_ipt?.grade != null) found.push("IPT grade");
    if (s.the_ipt?.rbp_strong) found.push("RBP strong"); if (s.the_ipt?.rbp_weak) found.push("RBP weak"); if (s.ipots?.length) found.push(`${s.ipots.length} IPOTS`);
    if (s.pfrf?.score != null || s.pfrf?.stars != null) found.push("PFRF"); if (s.latest_close?.price) found.push("latest close");
    const notes = [...chk.warnings];
    if (!s.pfrf) notes.push("no PFRF score: the PFRF box is left out");
    if (!s.latest_close) notes.push("no latest close in the file: the stored close is used");
    if (!s.the_ipt?.rbp_strong) notes.push("no RBP strong: that marker is left out of the Weekly chart");
    return { symbol: s.nse_symbol || s.isin || s.company_name || "(unnamed)", name: s.company_name || "", ok: chk.ok, missing: chk.errors, notes, found };
  });
}

/** The CSV layout people can fill in: one row per company, plain headings, one worked example. */
export const TEMPLATE_HEADINGS = ["ISIN", "NSE Symbol", "Company", "Basis", "IPT Quarter", "IPT Period", "IPT Filed", "IPT Price", "IPT Date", "IPT Grade", "Sales YoY %", "EBITDA YoY %", "PAT YoY %", "EBITDA Margin %", "EBITDA Margin Prev %", "PAT Margin %", "PAT Margin Prev %", "RBP Weak", "RBP Weak Date", "RBP Strong", "RBP Strong Date", "PSC Session", "Lead Pts", "Status", "IPOTS", "PFRF Score", "Latest Close", "Latest Date"];
export const TEMPLATE_EXAMPLE = ["INE591G01025", "COFORGE", "Coforge", "consolidated", "Q4 FY26", "Jan-Mar 2026", "2026-05-05", "1168.80", "2026-05-05", "5", "31", "66", "117", "19.7", "15.5", "15.0", "9.0", "1280.40", "2026-05-06", "1422.80", "2026-05-26", "15", "12.1", "Passed-seasoned", "Q1 FY27: 49.9% 1★; Q2 FY27: 54.8% 1★", "88.62", "2268.50", "2026-12-08"];
export const templateCsv = () => `${TEMPLATE_HEADINGS.join(",")}\n${TEMPLATE_EXAMPLE.map((c) => (/[,"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")}\n`;

/** Minimal CSV reader (quotes, commas, semicolons or tabs). */
export function parseCsv(text) {
  const t = String(text ?? "").replace(/^\uFEFF/, "");
  const first = t.split(/\n/, 1)[0] || "";
  const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? "\t" : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
