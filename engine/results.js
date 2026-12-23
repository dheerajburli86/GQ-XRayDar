// Quarterly result cards for Indian companies (tracker 1.8-02 / 1.8-03), from the figures the company filed with NSE (tas_result, Rs crore):
// growth on the year and on the quarter, margins, a one-line reading and the points worth a look. Rules are fixed and printed; no opinion.
export const RESULTS_VERSION = 1;
const ok = (v) => typeof v === "number" && Number.isFinite(v);
const LENDER = /^(BANKING|NBFC)/, INSURER = /^(LI|GI|IF_INS|INS)/;
export const kindOf = (k) => (LENDER.test(k || "") ? "lender" : INSURER.test(k || "") ? "insurer" : "company");
/** % change; from a loss the base is its size, and a change of sign is named instead of a percentage. */
export const change = (a, b) => (!ok(a) || !ok(b) || b === 0 ? null : ((a - b) / Math.abs(b)) * 100);

/** Operating profit before depreciation, interest, other income, exceptional items and tax. Lenders: profit before provisions where filed. */
export function operatingProfit(q, kind = "company") {
  if (!q) return null;
  if (kind === "lender") return ok(q.opb) ? q.opb : ok(q.pbt) && ok(q.prov) ? q.pbt + q.prov : null;
  if (kind === "insurer") return null;
  const base = ok(q.pbe) ? q.pbe : ok(q.pbt) ? q.pbt - (q.exc || 0) : null;
  return base == null ? null : base + (q.int || 0) + (q.dep || 0) - (q.oi || 0);
}
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);

/** row = one entry of tas_results_since: {q, y (a year ago), p (quarter before), kind, ...}. */
export function resultCard(row) {
  const kind = kindOf(row.kind), { q = {}, y, p } = row;
  const op = operatingProfit(q, kind), opY = operatingProfit(y, kind), opP = operatingProfit(p, kind);
  const pat = q.own ?? q.pat ?? null, patY = y ? y.own ?? y.pat ?? null : null, patP = p ? p.own ?? p.pat ?? null : null;
  const m = (a, b) => (ok(a) && b > 0 ? (a / b) * 100 : null);
  const c = {
    kind, revenue: q.rev ?? null, op, pat, eps: q.eps ?? null, revYoY: r1(change(q.rev, y?.rev)), revQoQ: r1(change(q.rev, p?.rev)), opYoY: r1(change(op, opY)), opQoQ: r1(change(op, opP)), patYoY: r1(change(pat, patY)), patQoQ: r1(change(pat, patP)),
    opm: r1(m(op, q.rev)), opmY: r1(m(opY, y?.rev)), npm: r1(m(pat, q.rev)), npmY: r1(m(patY, y?.rev)), patY, patP, revY: y?.rev ?? null,
  };
  c.verdict = verdictOf(c); c.points = pointsOf(row, c);
  return c;
}
/** A description of what happened, not a view on the share. tone: up | down | mixed | none. */
export function verdictOf({ pat, patY, revYoY, patYoY }) {
  if (pat == null) return { label: "Profit not filed", tone: "none" };
  if (patY == null) return { label: pat < 0 ? "Loss" : "Profit", tone: pat < 0 ? "down" : "none", note: "No filing from a year ago to compare with" };
  if (pat < 0 && patY >= 0) return { label: "Turned to a loss", tone: "down" };
  if (pat >= 0 && patY < 0) return { label: "Turned to a profit", tone: "up" };
  if (pat < 0) return pat > patY ? { label: "Loss got smaller", tone: "mixed" } : { label: "Loss got bigger", tone: "down" };
  if (revYoY == null) return { label: patYoY >= 0 ? "Profit up" : "Profit down", tone: patYoY >= 0 ? "up" : "down" };
  if (revYoY >= 10 && patYoY >= 15) return { label: "Strong growth", tone: "up" };
  if (revYoY >= 0 && patYoY >= 0) return { label: "Growing", tone: "up" };
  if (revYoY >= 0) return { label: "Sales up, profit down", tone: "mixed" };
  if (patYoY >= 0) return { label: "Sales down, profit up", tone: "mixed" };
  return { label: "Sales and profit down", tone: "down" };
}
const cr = (v) => `₹${Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(1)} Cr`;
/** What stands out in the numbers. */
export function pointsOf(row, c) {
  const { q = {}, y } = row, out = [];
  if (c.opm != null && c.opmY != null && Math.abs(c.opm - c.opmY) >= 1) out.push(`${c.kind === "lender" ? "Profit before provisions" : "Operating margin"} ${c.opm > c.opmY ? "up" : "down"} from ${c.opmY}% to ${c.opm}% of ${c.kind === "lender" ? "income" : "sales"}`);
  if (ok(q.exc) && ok(q.pbt) && Math.abs(q.exc) >= 0.1 * Math.abs(q.pbt) && Math.abs(q.exc) >= 0.5) out.push(`One-off item of ${cr(q.exc)} in the profit`);
  if (c.kind === "company" && ok(q.oi) && q.pbt > 0 && q.oi >= 0.3 * q.pbt) out.push(`Other income is ${Math.round((q.oi / q.pbt) * 100)}% of profit before tax`);
  if (ok(q.tax) && q.pbt > 0) { const t = (q.tax / q.pbt) * 100; if (t < 10 || t > 40) out.push(`${t < 10 ? "Low" : "High"} tax: ${Math.round(t)}% of profit before tax`); }
  if (c.kind === "company" && ok(q.int) && ok(y?.int) && y.int > 1 && q.int >= 1.3 * y.int) out.push(`Interest cost up ${Math.round((q.int / y.int - 1) * 100)}% on the year`);
  if (ok(q.gnpa) && ok(y?.gnpa)) { const k = q.gnpa < 0.3 && y.gnpa < 0.3 ? 100 : 1; out.push(`Gross bad loans ${(q.gnpa * k).toFixed(2)}% (a year ago ${(y.gnpa * k).toFixed(2)}%)`); }
  if (c.kind === "lender" && ok(q.prov) && ok(y?.prov) && y.prov > 1 && Math.abs(q.prov / y.prov - 1) >= 0.25) out.push(`Provisions ${q.prov > y.prov ? "up" : "down"} ${Math.round(Math.abs(q.prov / y.prov - 1) * 100)}% on the year`);
  if (c.revQoQ != null && c.patQoQ != null) out.push(`Against the quarter before: ${c.kind === "lender" ? "income" : "sales"} ${sg(c.revQoQ)}, profit ${sg(c.patQoQ)}`);
  if (row.rev) out.push("Revised filing"); if (row.m && row.m !== 3) out.push(`Covers ${row.m} months`);
  return out;
}
const sg = (v) => `${v > 0 ? "+" : ""}${v}%`;
export const QTR = (qe) => { const [Y, M] = String(qe).split("-").map(Number), fy = M >= 4 ? Y + 1 : Y; return `Q${M >= 4 ? Math.ceil((M - 3) / 3) : 4} FY${String(fy).slice(2)}`; };
export const resultText = (row) => { const c = resultCard(row); return `${QTR(row.qe)} result: ${c.verdict.label}. ${c.kind === "lender" ? "Income" : "Sales"} ${c.revenue == null ? "—" : cr(c.revenue)}${c.revYoY == null ? "" : ` (${sg(c.revYoY)} on the year)`}, profit ${c.pat == null ? "—" : cr(c.pat)}${c.patYoY == null || c.patY < 0 || c.pat < 0 ? "" : ` (${sg(c.patYoY)})`}`; };
