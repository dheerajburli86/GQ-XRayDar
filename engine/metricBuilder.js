// Own metrics from company accounts: a formula over yearly or quarterly figures, worked out for each period and each company. Nothing is evaluated as code:
// the formula is read into numbers, names and four operations, and a period with a missing figure stays empty. Pure.
export const METRIC_BUILDER_VERSION = 1;
const num = (v) => typeof v === "number" && Number.isFinite(v);
/** name -> [statement key, what it is, yearly only?] */
export const METRIC_ITEMS = {
  sales: ["revenue", "Sales"], grossprofit: ["grossProfit", "Gross profit (US and global)", 1], opprofit: ["opProfit", "Operating profit"], ebitda: ["ebitda", "EBITDA (US and global)", 1], pbt: ["pbt", "Profit before tax", 1], netprofit: ["netProfit", "Net profit"], otherincome: ["otherIncome", "Other income", 1], interest: ["interest", "Interest paid", 1],
  eps: ["eps", "Profit per share (US and global)"], cfo: ["cfo", "Cash from operations", 1], fcf: ["fcf", "Free cash flow", 1], capex: ["capex", "Capital spending", 1], dividends: ["dividends", "Dividends paid", 1], equity: ["equity", "Shareholders' funds", 1], debt: ["debt", "Borrowings", 1], assets: ["assets", "Total assets", 1], cash: ["cash", "Cash and bank", 1], receivables: ["receivables", "Money customers owe", 1],
  // read from the company's own quarterly filing (India)
  nii: ["k:nii", "Net interest income (banks)", 2], gnpa: ["k:gnpa", "Gross bad loans, share of loans (banks)", 2], nnpa: ["k:nnpa", "Net bad loans, share of loans (banks)", 2], cet1: ["k:cet1", "Core capital ratio (banks)", 2], costincome: ["k:ci", "Cost to income (banks)", 2], materials: ["k:mat", "Raw materials, share of sales", 2], staff: ["k:emp", "Staff cost, share of sales", 2], premium: ["k:gwp", "Premium written (insurers)", 2], combined: ["k:cor", "Combined ratio (insurers)", 2], topline1: ["s:0", "Sales of the largest business line", 2], topline2: ["s:1", "Sales of the second business line", 2],
};
export const METRIC_FUNCS = { growth: "change on the period before, %", cagr: "yearly growth over n periods, %: cagr(sales, 5)", avg: "average of the last n periods: avg(netprofit, 3)", prev: "the period before: prev(assets)", sum: "sum of the last n periods: sum(fcf, 5)", yoy: "quarters: change on the same quarter a year ago, %" };
export const READY = [["Return on equity %", "netprofit / equity * 100"], ["Cash turned from profit %", "cfo / netprofit * 100"], ["Free cash flow margin %", "fcf / sales * 100"], ["Capital spending, share of sales %", "capex / sales * 100"], ["Return on capital %", "(pbt + interest) / (equity + debt) * 100"], ["Days to collect money", "receivables / sales * 365"], ["Debt less cash, years of cash flow", "(debt - cash) / cfo"], ["Sales growth, 5 years a year %", "cagr(sales, 5)"], ["Asset turn", "sales / avg(assets, 2)"], ["Dividend paid out of profit %", "dividends / netprofit * 100"]];
function tokens(src) {
  const out = [], re = /\s*(?:(\d+\.?\d*|\.\d+)|([a-z_][a-z0-9_]*)|([-+*/(),]))/gy; let i = 0; const s = String(src || "").toLowerCase();
  while (i < s.length) { if (/^\s*$/.test(s.slice(i))) break; re.lastIndex = i; const m = re.exec(s); if (!m) throw new Error(`"${s.slice(i, i + 10).trim()}" cannot be read. Use names, numbers and + - * / ( ).`); i = re.lastIndex; out.push(m[1] ? { n: +m[1] } : m[2] ? { w: m[2] } : { o: m[3] }); }
  return out;
}
/** Formula text -> tree, or a plain error. */
export function parseMetric(src) {
  const t = tokens(src); let p = 0; if (!t.length) throw new Error("Write a formula first."); if (t.length > 120) throw new Error("The formula is too long.");
  const op = (...x) => t[p]?.o && x.includes(t[p].o), need = (x) => { if (!op(x)) throw new Error(`"${x}" is missing.`); p++; };
  const atom = () => {
    const x = t[p++]; if (!x) throw new Error("The formula ends too early."); if (x.n != null) return { n: x.n }; if (x.o === "-") return { neg: atom() }; if (x.o === "(") { const e = add(); need(")"); return e; }
    if (x.w) { if (op("(")) { if (!Object.hasOwn(METRIC_FUNCS, x.w)) throw new Error(`"${x.w}" is not a function here.`); p++; const a = add(); let k = null; if (op(",")) { p++; const y = t[p++]; if (y?.n == null || y.n < 1 || y.n > 40) throw new Error(`${x.w}() needs a number of periods.`); k = Math.round(y.n); } need(")"); if (["cagr", "avg", "sum"].includes(x.w) && !k) throw new Error(`${x.w}() needs a number of periods, as in ${x.w}(sales, 3).`); return { f: x.w, a, k }; }
      if (!Object.hasOwn(METRIC_ITEMS, x.w)) throw new Error(`"${x.w}" is not a figure here. Pick one from the list.`); return { v: x.w }; }
    throw new Error(`"${x.o}" is in the wrong place.`);
  };
  const mul = () => { let l = atom(); while (op("*", "/")) { const o = t[p++].o; l = { o, l, r: atom() }; } return l; }, add = () => { let l = mul(); while (op("+", "-")) { const o = t[p++].o; l = { o, l, r: mul() }; } return l; };
  const e = add(); if (p < t.length) throw new Error(`"${t[p].o || t[p].w || t[p].n}" is in the wrong place.`); return e;
}
export const namesIn = (e) => (e.v ? [e.v] : [e.l, e.r, e.a, e.neg].filter(Boolean).flatMap(namesIn)).filter((x, i, a) => a.indexOf(x) === i);
/** cols: { sales: [..], ... } of one length n -> values a period. A missing figure, or a division by zero, leaves the period empty. */
export function evalMetric(e, cols, n, { perYear = 1 } = {}) {
  const go = (x) => {
    if (x.n != null) return new Array(n).fill(x.n); if (x.v) return Array.from({ length: n }, (_, i) => (num(cols[x.v]?.[i]) ? cols[x.v][i] : null)); if (x.neg) return go(x.neg).map((v) => (v == null ? null : -v));
    if (x.f) { const a = go(x.a), back = (i, k) => (i - k >= 0 ? a[i - k] : null), pc = (c, b) => (c == null || b == null || b === 0 ? null : ((c - b) / Math.abs(b)) * 100), win = (i, k) => { const w = a.slice(i - k + 1, i + 1); return i - k + 1 >= 0 && w.every((v) => v != null) ? w : null; };
      return a.map((c, i) => { if (x.f === "prev") return back(i, x.k || 1); if (x.f === "growth") return pc(c, back(i, x.k || 1)); if (x.f === "yoy") return pc(c, back(i, perYear)); if (x.f === "cagr") { const b = back(i, x.k); return c > 0 && b > 0 ? ((c / b) ** (perYear / x.k) - 1) * 100 : null; } const w = win(i, x.k); if (!w) return null; const s = w.reduce((q, v) => q + v, 0); return x.f === "sum" ? s : s / x.k; }); }
    const l = go(x.l), r = go(x.r); return l.map((a, i) => { const b = r[i]; if (a == null || b == null) return null; const v = x.o === "+" ? a + b : x.o === "-" ? a - b : x.o === "*" ? a * b : b === 0 ? null : a / b; return num(v) ? v : null; });
  };
  return go(e);
}
/** fs = statement shape of engine/fundCharts.js; kpis = [{qe, rows:[{key,value}]}], segs = [{qe, segments}] newest first (India). -> {periods, cols, missing} */
export function metricColumns(fs, basis, names, { kpis = [], segs = [] } = {}) {
  const q = basis === "quarter", src = q ? fs?.quarterly : fs?.annual, filed = [...new Set([...kpis, ...segs].map((x) => x.qe))].sort(), filing = names.some((n) => /^[ks]:/.test(METRIC_ITEMS[n]?.[0] || ""));
  // figures out of the filings are quarterly only; the statements are cut to the same quarters
  const periods = filing ? (q ? filed : []) : (src?.periods || []).filter((p) => /^\d{4}-\d\d/.test(p)), at = new Map((src?.periods || []).map((p, i) => [String(p).slice(0, 7), i])), cols = {}, missing = [];
  for (const n of names) { const [k] = METRIC_ITEMS[n]; let v;
    if (k.startsWith("k:")) v = periods.map((p) => kpis.find((x) => x.qe === p)?.rows?.find((r) => r.key === k.slice(2))?.value ?? null);
    else if (k.startsWith("s:")) { const top = segs[0]?.segments?.[+k.slice(2)]?.name; v = periods.map((p) => segs.find((x) => x.qe === p)?.segments?.find((s) => s.name === top)?.revenue ?? null); }
    else v = periods.map((p) => src?.m?.[k]?.[at.get(String(p).slice(0, 7))] ?? null);
    cols[n] = v; if (!v.some((x) => x != null)) missing.push(n); }
  return { periods, cols, missing };
}
