// GRIR = Graphical Representation of IMB Runs (spec "GQ XRayDar: Native GRIR Automation", 13 Dec 2026).
// Pure maths and text for one GRIR page: TORD* targets and stars, returns, PFRF stars, the Y-vs-HY drop test and
// the exact box contents drawn on the Weekly chart. The drawing itself is engine/grirRender.js (canvas 2D, any canvas).
// IMB = GQuants' system for finding multibaggers early; THE IPT = the stock's FIRST quarterly trigger, every later
// quarterly trigger is an IPOTS. Nothing here is a forecast: it lays out numbers the payload or the price history hold.
import { aggregate, emaStrict } from "./indicators.js";
import { periodKey } from "./calendar.js";
import { MMA_SHORT } from "./analyst.js";

export const GRIR_VERSION = "1.0.0";

// 5.1: the 30% CAGR 5-year target drives the stars; 40% / 50% are shown for context only.
export const TORD_FACTORS = { 30: 1.3 ** 5, 40: 1.4 ** 5, 50: 1.5 ** 5 }; // 3.71293, 5.37824, 7.59375

/** 5.2: lower % achieved = more stars (more upside left). pct in percent (52.3). */
export function tordStars(pct) {
  if (!Number.isFinite(pct)) return null;
  return pct < 20 ? 5 : pct < 30 ? 4 : pct < 40 ? 3 : pct < 50 ? 2 : 1;
}

/** 6: PFRF slabs on the (possibly capped) consolidated score out of 100. */
export function pfrfStars(score) {
  if (!Number.isFinite(score)) return null;
  return score >= 90 ? 5 : score >= 85 ? 4 : score >= 80 ? 3 : score >= 75 ? 2 : 1;
}

const r2 = (x) => Math.round(x * 100) / 100;
const r1 = (x) => Math.round(x * 10) / 10;

/** TORD* figures from THE IPT price and the latest close. Percentages in percent, rounded as the spec shows them. */
export function tordCalc(iptPrice, latestClose) {
  if (!(iptPrice > 0) || !(latestClose > 0)) return null;
  const out = {};
  for (const k of [30, 40, 50]) {
    const target = r2(iptPrice * TORD_FACTORS[k]);
    out[`target_${k}`] = target;
    out[`achieved_${k}_pct`] = r1((latestClose / target) * 100);
  }
  out.stars = tordStars((latestClose / (iptPrice * TORD_FACTORS[30])) * 100);
  return out;
}

/** Whole days between two ISO dates (string arithmetic through UTC, never local time). */
export function daysBetween(a, b) {
  const t = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((t(b) - t(a)) / 86400000);
}

/** Return since THE IPT (multiple, % and annualised CAGR) and since RBP Strong. */
export function returnCalc({ iptPrice, iptDate, latest, latestDate, rbpStrong }) {
  const out = { return_since_ipt: null, return_since_rbp_strong_pct: null };
  if (iptPrice > 0 && latest > 0) {
    const m = latest / iptPrice, days = iptDate && latestDate ? daysBetween(iptDate, latestDate) : null;
    out.return_since_ipt = { multiple: r2(m), pct: r1((m - 1) * 100), days, cagr_pct: days > 0 ? r1((m ** (365 / days) - 1) * 100) : null };
  }
  if (rbpStrong?.price > 0 && latest > 0) out.return_since_rbp_strong_pct = r1((latest / rbpStrong.price - 1) * 100);
  return out;
}

/** Index of the candle of timeframe tf that holds `date` (or the last candle before it), on aggregated bars. */
export function barIndexAt(agg, date, tf) {
  if (!date || !agg?.time?.length) return -1;
  const key = periodKey(date, tf);
  let k = -1;
  for (let i = 0; i < agg.time.length; i++) {
    const ki = agg.key ? agg.key[i] : periodKey(agg.time[i], tf);
    if (ki === key) return i;
    if (agg.time[i] <= date) k = i;
  }
  return k;
}

/**
 * 3.2 Drop test for one timeframe: the chart stays when its yellow averages (EMA 3-15) are formed at THE IPT bar.
 * (a) at least 15 candles up to and including THE IPT candle; (b) at least 3 yellow lines have a value there.
 */
export function dropTest(daily, iptDate, tf, shortPeriods = MMA_SHORT) {
  const agg = aggregate({ ...daily, volume: daily.volume || daily.close.map(() => 0) }, tf);
  const k = barIndexAt(agg, iptDate, tf);
  if (k < 0) return { bars_to_ipt: 0, yellow_lines: 0, keep: false };
  const yellow = shortPeriods.filter((p) => emaStrict(agg.close.slice(0, k + 1), p)[k] != null).length;
  const bars = k + 1;
  return { bars_to_ipt: bars, yellow_lines: yellow, keep: bars >= 15 && yellow >= 3 };
}

/** The four GRIR timeframes: W, M, Q plus Y when Y passes the drop test, else HY ("H"). Never both. */
export function chooseTimeframes(daily, iptDate) {
  const y = dropTest(daily, iptDate, "Y");
  const drop = { Y: y };
  if (y.keep) { drop.HY = { used: false }; return { charts: ["W", "M", "Q", "Y"], drop_test: drop }; }
  const h = dropTest(daily, iptDate, "H");
  drop.HY = { ...h, used: true };
  return { charts: ["W", "M", "Q", "HY"], drop_test: drop, warnings: h.keep ? [] : ["HY also fails the yellow-averages test at THE IPT bar; it is shown because Y fails too"] };
}

// ---------------- text -----------------------------------------------------------------------------------------------
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-05-05" -> "5 May 2026"; short = "5 May". */
export const fmtDate = (d, short = false) => (d ? `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]}${short ? "" : ` ${d.slice(0, 4)}`}` : "");
/** "2026-05-05T16:16:00+05:30" -> "5 May 2026, 16:16 IST" (the clock time is read as written, in IST). */
export function fmtFiled(ts) {
  if (!ts) return "";
  const d = String(ts).slice(0, 10), m = String(ts).match(/T(\d\d):(\d\d)/);
  return m ? `${fmtDate(d)}, ${m[1]}:${m[2]} IST` : fmtDate(d);
}
export const money = (v, ccy = "INR") => (Number.isFinite(v) ? `${ccy === "INR" ? "₹" : ccy === "USD" ? "$" : `${ccy} `}${v.toLocaleString(ccy === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—");
const sgn = (v, d = 1) => (Number.isFinite(v) ? `${v >= 0 ? "+" : ""}${Number.isInteger(v) ? v : v.toFixed(d)}%` : "—");
const pct1 = (v) => (Number.isFinite(v) ? `${v.toFixed(1)}%` : "—");

/** "1½", "½", "1", "2" for a star count in halves. */
export function halfStars(x) {
  if (!Number.isFinite(x)) return "";
  const w = Math.floor(x + 1e-9), h = x - w >= 0.5 - 1e-9;
  return `${w || !h ? w : ""}${h ? "½" : ""}`;
}

// A line is a list of segments: {t: text, k: "text" | "star" | "big"}; colour comes from the box unless a segment has c.
const T = (t, extra) => ({ t, k: "text", ...extra });
const S = (t) => ({ t, k: "star" });
const R = (n) => ({ t: "", k: "rocket", n });
// Rocket count (0-3) shown after a strong figure, as in the approved Coforge reference (spec 4.5). The spec text does not
// define the thresholds: these are ASSUMED from the reference (31/66/117% = 3, margin +4.2pt = 2, +6pt = 3) and can be
// overridden per figure in the payload (the_ipt.rockets / ipots[].rockets). Decoration only, never a score.
export const rocketsForGrowth = (pct) => (!Number.isFinite(pct) ? 0 : pct >= 25 ? 3 : pct >= 15 ? 2 : pct >= 5 ? 1 : 0);
export const rocketsForMargin = (a) => (Array.isArray(a) && a.length === 2 && Number.isFinite(a[0]) && Number.isFinite(a[1]) ? (a[0] - a[1] >= 5 ? 3 : a[0] - a[1] >= 2 ? 2 : a[0] > a[1] ? 1 : 0) : 0);
export const rocketsForReturn = (pct) => (!Number.isFinite(pct) ? 0 : pct >= 40 ? 3 : pct >= 20 ? 2 : pct >= 5 ? 1 : 0);
const withR = (line, n) => (n > 0 ? [...line, R(Math.min(3, Math.round(n)))] : line);
const stars5 = (n) => `${"★".repeat(n)}${"☆".repeat(Math.max(0, 5 - n))}`;

export const GRIR_COLOURS = { green: "#39FF14", blue: "#1E90FF", lavender: "#C8A2FF", orange: "#FF8C00", gold: "#C89B1C", red: "#FF4D4D" };

/** Every box drawn on the Weekly chart, as lines of segments. The renderer places and sizes them. */
export function boxContents(stock, calc, ccy = "INR") {
  const ipt = stock.the_ipt || {}, t = calc.tord, rk = ipt.rockets || {};
  const boxes = {};
  if (t) {
    boxes.tord = { colour: GRIR_COLOURS.lavender, lines: [
      [T("TORD* grade: "), S(stars5(t.stars)), T(` ${t.stars}/5`)],
      [T(`30% CAGR: ${money(t.target_30, ccy)} | achieved ${pct1(t.achieved_30_pct)}`)],
      [T(`40% CAGR: ${money(t.target_40, ccy)} | achieved ${pct1(t.achieved_40_pct)}`)],
      [T(`50% CAGR: ${money(t.target_50, ccy)} | achieved ${pct1(t.achieved_50_pct)}`)],
    ] };
  }
  if (ipt.quarter) boxes.iptLabel = { colour: GRIR_COLOURS.green, big: true, lines: [[T(`THE IPT: ${ipt.quarter}`)]] };
  const left = [
    [T(`THE IPT: ${ipt.quarter || "—"}${ipt.period ? ` (${ipt.period})` : ""}`)],
    ipt.filed_at && [T(`Filed ${fmtFiled(ipt.filed_at)}`)],
    Number.isFinite(ipt.sales_yoy_pct) && withR([T(`Sales ${sgn(ipt.sales_yoy_pct)} YoY`)], rk.sales ?? rocketsForGrowth(ipt.sales_yoy_pct)),
    Number.isFinite(ipt.ebitda_yoy_pct) && withR([T(`EBITDA ${sgn(ipt.ebitda_yoy_pct)} YoY`)], rk.ebitda ?? rocketsForGrowth(ipt.ebitda_yoy_pct)),
    Number.isFinite(ipt.pat_yoy_pct) && withR([T(`PAT ${sgn(ipt.pat_yoy_pct)} YoY`)], rk.pat ?? rocketsForGrowth(ipt.pat_yoy_pct)),
    ipt.rbp_strong && (ipt.rbp_strong.psc_session != null || ipt.rbp_strong.lead_pts != null) && [T(`RBP Strong: PSC session ${ipt.rbp_strong.psc_session ?? "—"}, lead ${Number.isFinite(ipt.rbp_strong.lead_pts) ? `${ipt.rbp_strong.lead_pts >= 0 ? "+" : ""}${ipt.rbp_strong.lead_pts}` : "—"}`)],
    ipt.status && [T(`Status: ${ipt.status}`)],
  ].filter(Boolean);
  const mg = (a) => (Array.isArray(a) && a.length === 2 ? `${pct1(a[0])} vs ${pct1(a[1])}` : null);
  const right = [
    Number.isFinite(ipt.grade) && [T("IPT grade: "), S(stars5(Math.round(ipt.grade))), T(` ${ipt.grade}/5`)],
    ipt.ipt_price > 0 && [T(`Price at IPT ${money(ipt.ipt_price, ccy)}${ipt.ipt_price_date ? ` (${fmtDate(ipt.ipt_price_date)})` : ""}`)],
    ipt.rbp_weak?.price > 0 && [T(`RBP Weak ${money(ipt.rbp_weak.price, ccy)}${ipt.rbp_weak.date ? ` (${fmtDate(ipt.rbp_weak.date, true)})` : ""}`)],
    ipt.rbp_strong?.price > 0 && [T(`RBP Strong ${money(ipt.rbp_strong.price, ccy)}${ipt.rbp_strong.date ? ` (${fmtDate(ipt.rbp_strong.date, true)})` : ""}`)],
    mg(ipt.ebitda_margin_pct) && withR([T(`EBITDA margin ${mg(ipt.ebitda_margin_pct)}`)], rk.ebitda_margin ?? rocketsForMargin(ipt.ebitda_margin_pct)),
    mg(ipt.pat_margin_pct) && withR([T(`PAT margin ${mg(ipt.pat_margin_pct)}`)], rk.pat_margin ?? rocketsForMargin(ipt.pat_margin_pct)),
  ].filter(Boolean);
  const ts = ipt.test_stars || {};
  const testNames = [["sales_yoy", "Sales YoY"], ["qoq", "QoQ"], ["ebitda_m", "EBITDA m"], ["pat_m", "PAT m"], ["pat_gt_sales", "PAT>Sales"], ["ipots", "IPOTS"]];
  const test = [];
  testNames.filter(([k]) => Number.isFinite(ts[k])).forEach(([k, name], i) => { if (i) test.push(T(" | ")); test.push(T(`${name} ${halfStars(ts[k])}`), S("★")); });
  boxes.ipt = { colour: GRIR_COLOURS.green, lh: 24, columns: [left, right], footer: test.length ? [test] : [] };

  const rs = ipt.rbp_strong, latest = calc.latest;
  if (rs?.price > 0 && latest) {
    boxes.ret = { colour: GRIR_COLOURS.blue, lh: 24, columns: [
      [[T("Return since RBP Strong")], withR([T(`Return ${sgn(calc.returns.return_since_rbp_strong_pct)}`)], rk.return ?? rocketsForReturn(calc.returns.return_since_rbp_strong_pct))],
      [[T(`RBP Strong ${money(rs.price, ccy)}${rs.date ? ` (${fmtDate(rs.date)})` : ""}`)], [T(`Latest ${money(latest.price, ccy)} (${fmtDate(latest.date)})`)]],
    ] };
  }
  boxes.ipots = (stock.ipots || []).map((p) => ({ colour: GRIR_COLOURS.green, lh: 24, quarter: p.quarter, filed: p.filed, lines: [
    [T(`IPOTS ${p.quarter}${p.filed ? ` | filed ${fmtDate(p.filed)}` : ""}`)],
    [...withR([T(`Sales ${sgn(p.sales_yoy_pct)} YoY`)], p.rockets ?? rocketsForGrowth(p.sales_yoy_pct)), ...(Number.isFinite(p.stars) ? [T(` | ${halfStars(p.stars)}`), S("★")] : [])],
  ] }));
  const pf = stock.pfrf;
  if (pf && Number.isFinite(pf.score)) {
    const st = calc.pfrfStars;
    const lines = [
      [T(`PFRF${pf.version ? ` (${pf.version})` : ""}${pf.basis === "standalone" || pf.basis === "SA" ? " SA" : ""}: `), T(pf.score.toFixed(2), { k: "big" }), T(" / 100")],
      [S(stars5(st)), T(` ${st}/5`), ...(Number.isFinite(pf.usable_weight_pct) ? [T(` | Usable weight ${pct1(pf.usable_weight_pct)}`)] : [])],
      ...(Array.isArray(pf.red_flags) ? pf.red_flags.slice(0, 3).map((f) => [T(`⚑ ${f}`, { c: GRIR_COLOURS.red })]) : []),
    ];
    boxes.pfrf = { colour: GRIR_COLOURS.orange, lines, optionalFrom: 2 };
  }
  return boxes;
}

/** Validate one stock of the payload; returns { ok, errors, warnings }. */
export function checkStock(s) {
  const errors = [], warnings = [];
  if (!s || typeof s !== "object") return { ok: false, errors: ["stock entry is not an object"], warnings };
  if (!s.isin && !s.nse_symbol && !s.bse_code && !s.instrument_id) errors.push("give isin, nse_symbol, bse_code or instrument_id");
  const ipt = s.the_ipt;
  if (!ipt) errors.push("the_ipt is missing");
  else {
    if (!ipt.quarter) errors.push("the_ipt.quarter is missing");
    if (!(ipt.ipt_price > 0) && !ipt.ipt_price_date) errors.push("the_ipt.ipt_price or the_ipt.ipt_price_date is needed");
    if (!ipt.ipt_price_date && !ipt.filed_at) warnings.push("the_ipt.ipt_price_date missing: THE IPT bar is placed by the filing date");
  }
  if (s.pfrf && Number.isFinite(s.pfrf.stars) && Number.isFinite(s.pfrf.score) && pfrfStars(s.pfrf.score) !== s.pfrf.stars) {
    warnings.push(`PFRF stars in the payload (${s.pfrf.stars}) differ from the slab for ${s.pfrf.score} (${pfrfStars(s.pfrf.score)}); the slab is used`);
  }
  if (s.basis && s.basis !== "consolidated") warnings.push(`QFR basis is ${s.basis}: marked SA`);
  return { ok: !errors.length, errors, warnings };
}

/** Rows of the consolidated QFR table: one column per period, ₹ crore. */
export const QFR_ROWS = [["sales", "Sales"], ["ebitda", "EBITDA"], ["ebitda_margin_pct", "EBITDA margin %"], ["pat", "PAT"], ["pat_margin_pct", "PAT margin %"], ["eps", "EPS"]];
export function qfrTable(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const keys = QFR_ROWS.filter(([k]) => rows.some((r) => Number.isFinite(r[k])));
  const extra = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => k !== "period" && !QFR_ROWS.some(([q]) => q === k) && rows.some((r) => Number.isFinite(r[k])));
  const all = [...keys, ...extra.map((k) => [k, k.replace(/_/g, " ").replace(/\bpct\b/, "%").replace(/^./, (c) => c.toUpperCase())])];
  const fmt = (k, v) => (!Number.isFinite(v) ? "—" : /pct|%/.test(k) ? `${v.toFixed(2)}%` : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  return { head: ["(₹ crore)", ...rows.map((r) => String(r.period || ""))], body: all.map(([k, label]) => [label, ...rows.map((r) => fmt(k, r[k]))]) };
}

/** The per-stock answer of the export API (8.3), apart from the files. */
export function stockResult(stock, calc, tfs) {
  return {
    nse_symbol: stock.nse_symbol || null, isin: stock.isin || null, instrument_id: calc.instrumentId || null,
    charts: tfs.charts, drop_test: tfs.drop_test,
    tord: calc.tord, return_since_ipt: calc.returns.return_since_ipt ? { multiple: calc.returns.return_since_ipt.multiple, pct: calc.returns.return_since_ipt.pct, days: calc.returns.return_since_ipt.days, cagr_pct: calc.returns.return_since_ipt.cagr_pct } : null,
    return_since_rbp_strong_pct: calc.returns.return_since_rbp_strong_pct,
    pfrf_stars: calc.pfrfStars, latest_close: calc.latest, ipt_price: calc.iptPrice,
    description: calc.description ? { source: calc.description.source, verified: !!calc.description.verified_by } : null,
    qfr_basis: calc.qfrBasis || null, warnings: calc.warnings || [],
  };
}

/**
 * Fill THE IPT box figures the payload left out from the QFR rows themselves: Sales / EBITDA / PAT YoY and the two margins of THE IPT
 * quarter against the same quarter a year earlier, and one IPOTS label (Sales YoY) per later quarterly column. Only what the rows
 * show; filing date, RBP, grade, stars and PFRF are never guessed. Returns { the_ipt, ipots, used } (used = list of fields filled).
 */
export function deriveFromQfr(stock, rows) {
  const ipt = stock.the_ipt || {}, out = { the_ipt: {}, ipots: null, used: [] };
  if (!Array.isArray(rows) || !ipt.quarter) return out;
  const key = (p) => String(p || "").trim().toUpperCase();
  const by = new Map(rows.map((r) => [key(r.period), r]));
  const prior = (q) => { const m = key(q).match(/^Q([1-4]) FY(\d\d)$/); return m ? `Q${m[1]} FY${String(+m[2] - 1).padStart(2, "0")}` : null; };
  const yoy = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 && a > 0 ? r1((a / b - 1) * 100) : null);
  const cur = by.get(key(ipt.quarter)), old = by.get(prior(ipt.quarter));
  if (cur && old) {
    const set = (k, v) => { if (v != null && !Number.isFinite(ipt[k])) { out.the_ipt[k] = v; out.used.push(k); } };
    set("sales_yoy_pct", yoy(cur.sales, old.sales)); set("ebitda_yoy_pct", yoy(cur.ebitda, old.ebitda)); set("pat_yoy_pct", yoy(cur.pat, old.pat));
    if (!ipt.ebitda_margin_pct && Number.isFinite(cur.ebitda_margin_pct) && Number.isFinite(old.ebitda_margin_pct)) { out.the_ipt.ebitda_margin_pct = [r1(cur.ebitda_margin_pct), r1(old.ebitda_margin_pct)]; out.used.push("ebitda_margin_pct"); }
    if (!ipt.pat_margin_pct && Number.isFinite(cur.pat_margin_pct) && Number.isFinite(old.pat_margin_pct)) { out.the_ipt.pat_margin_pct = [r1(cur.pat_margin_pct), r1(old.pat_margin_pct)]; out.used.push("pat_margin_pct"); }
  }
  // an IPOTS label the payload gave without its Sales YoY gets it from the QFR rows
  const given = (stock.ipots || []).map((p) => {
    if (Number.isFinite(p.sales_yoy_pct)) return p;
    const cur = by.get(key(p.quarter)), old = by.get(prior(p.quarter)), v = cur && old ? yoy(cur.sales, old.sales) : null;
    if (v == null) return p;
    if (!out.used.includes("ipots_sales")) out.used.push("ipots_sales");
    return { ...p, sales_yoy_pct: v };
  });
  if (given.length) out.ipotsAll = given;
  if (!(stock.ipots || []).length) {
    const q = key(ipt.quarter).match(/^Q([1-4]) FY(\d\d)$/);
    if (q) {
      const ord = (p) => { const m = key(p).match(/^Q([1-4]) FY(\d\d)$/); return m ? +m[2] * 4 + +m[1] : null; }, base = +q[2] * 4 + +q[1];
      const later = rows.filter((r) => ord(r.period) > base).sort((a, b) => ord(a.period) - ord(b.period));
      const list = later.map((r) => { const o = by.get(prior(r.period)); const v = o ? yoy(r.sales, o.sales) : null; return v == null ? null : { quarter: r.period, sales_yoy_pct: v }; }).filter(Boolean);
      if (list.length) { out.ipots = list; out.used.push("ipots"); }
    }
  }
  return out;
}
