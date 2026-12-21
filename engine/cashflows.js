// Deposits and withdrawals in any currency (Improvements list 45a / 45b).
// The ledger works in the portfolio's base currency, so a cash transaction keeps `amount` = base-currency money (what every
// calculation reads) AND the original: `ccy`, `orig` (amount in that currency) and `rate` (base units per one unit of ccy).
// A transaction without `ccy` is in the base currency, as before.
import { parseDate, splitCsvLine } from "./portfolio.js";

export const CASH_CURRENCIES = ["INR", "USD", "EUR", "GBP", "JPY", "SGD", "AED", "HKD", "AUD", "CAD", "CHF"];

/** One cash transaction. rate = base units per 1 unit of ccy; same currency needs no rate. Returns {tx} or {error}. */
export function makeCashTx({ date, type, amount, ccy, base, rate, note, id }) {
  const a = +amount;
  if (!date) return { error: "no date" };
  if (type !== "cash_in" && type !== "cash_out") return { error: "type must be Deposit or Withdrawal" };
  if (!(a > 0)) return { error: "amount must be above 0" };
  const c = String(ccy || base || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(c)) return { error: `unknown currency “${ccy}”` };
  const same = c === String(base).toUpperCase();
  const r = same ? 1 : +rate;
  if (!same && !(r > 0)) return { error: `no exchange rate for ${c} to ${base}` };
  const tx = { ...(id ? { id } : {}), date, type, amount: +(a * r).toFixed(4), note: note || (type === "cash_in" ? "deposit" : "withdrawal") };
  if (!same) { tx.ccy = c; tx.orig = a; tx.rate = r; }
  return { tx };
}

const HEAD = {
  date: ["date", "transaction date", "txn date", "value date"],
  portfolio: ["portfolio", "portfolio name", "account"],
  type: ["type", "transaction type", "txn type", "side", "kind"],
  ccy: ["currency", "ccy", "cur"],
  amount: ["amount", "value", "sum"],
  rate: ["exchange rate", "fx rate", "rate", "fx"],
  note: ["remarks", "remark", "reference", "ref", "note", "notes", "narration"],
};
const TYPES = { deposit: "cash_in", "cash in": "cash_in", cash_in: "cash_in", in: "cash_in", credit: "cash_in", withdrawal: "cash_out", withdraw: "cash_out", "cash out": "cash_out", cash_out: "cash_out", out: "cash_out", debit: "cash_out" };
const sameTx = (a, b) => a.date === b.date && a.type === b.type && Math.abs(a.amount - b.amount) < 0.005 && (a.ccy || "") === (b.ccy || "") && (a.note || "") === (b.note || "");

/**
 * Read a CSV (Excel sheets are saved as CSV text first) of deposits and withdrawals.
 * Nothing is saved here: `accepted` rows can be imported, `rejected` rows carry the reason and the original line number.
 * opts: { base, portfolioName, existing (the portfolio's txs), fxAt(ccy, date) -> base per unit | null, dayFirst }
 * A row for another portfolio is rejected (named); a row without a rate takes fxAt for its date and says so (`rateFrom`).
 */
export function parseCashFlows(text, { base = "INR", portfolioName = null, existing = [], fxAt = null, dayFirst = true } = {}) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { accepted: [], rejected: [], error: "the file is empty" };
  const sep = (lines[0].match(/\t/g) || []).length > (lines[0].match(/,/g) || []).length ? "\t" : (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
  const heads = splitCsvLine(lines[0], sep).map((h) => h.toLowerCase().trim());
  const col = {};
  for (const [k, names] of Object.entries(HEAD)) col[k] = heads.findIndex((h) => names.includes(h));
  const missing = ["date", "type", "amount"].filter((k) => col[k] < 0);
  if (missing.length) return { accepted: [], rejected: [], error: `missing column: ${missing.join(", ")}` };
  const accepted = [], rejected = [], seen = [...existing];
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsvLine(lines[i], sep), get = (k) => (col[k] >= 0 ? String(c[col[k]] ?? "").trim() : "");
    const fail = (why) => rejected.push({ row: i + 1, line: lines[i], why });
    const pf = get("portfolio");
    if (pf && portfolioName && pf.toLowerCase() !== String(portfolioName).toLowerCase()) { fail(`portfolio “${pf}” is not “${portfolioName}”`); continue; }
    const date = parseDate(get("date"), { dayFirst });
    if (!date) { fail(`date “${get("date")}” not understood`); continue; }
    const type = TYPES[get("type").toLowerCase()];
    if (!type) { fail(`type “${get("type")}” must be Deposit or Withdrawal`); continue; }
    const num = (s) => (s === "" ? null : +String(s).replace(/[₹$€£,\s]/g, ""));
    const amount = num(get("amount"));
    if (amount == null || !Number.isFinite(amount)) { fail(`amount “${get("amount")}” is not a number`); continue; }
    const ccy = (get("ccy") || base).toUpperCase();
    let rate = num(get("rate")), rateFrom = rate ? "file" : null;
    if (ccy !== base.toUpperCase() && !(rate > 0) && fxAt) { const r = fxAt(ccy, date); if (r > 0) { rate = r; rateFrom = "stored rate for that date"; } }
    const m = makeCashTx({ date, type, amount: Math.abs(amount), ccy, base, rate, note: get("note") });
    if (m.error) { fail(m.error); continue; }
    if (seen.some((t) => sameTx(t, m.tx))) { fail("duplicate: the same date, type, amount, currency and remark is already there"); continue; }
    seen.push(m.tx);
    accepted.push({ ...m.tx, ...(rateFrom && m.tx.ccy ? { rateFrom } : {}), row: i + 1 });
  }
  return { accepted, rejected };
}

/** The error report as CSV text. */
export function rejectedCsv(rejected) {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  return ["row,reason,original line", ...rejected.map((r) => `${r.row},${q(r.why)},${q(r.line)}`)].join("\n");
}
export const cashTemplateCsv = (base = "INR") => `Transaction Date,Portfolio Name,Transaction Type,Currency,Amount,Exchange Rate,Remarks\n2026-12-01,My Portfolio,Deposit,${base},100000,,Opening\n2026-12-05,My Portfolio,Deposit,USD,1000,${base === "USD" ? "" : "84.5"},Wire\n2026-12-10,My Portfolio,Withdrawal,${base},5000,,\n`;
