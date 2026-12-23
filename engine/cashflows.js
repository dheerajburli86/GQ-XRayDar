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

const isCash = (t) => t?.type === "cash_in" || t?.type === "cash_out" || t?.type === "fee";
/** Every currency the cash rows were entered in (`base` for rows without one). */
export const cashCurrencies = (txs, base) => [...new Set((txs || []).filter(isCash).map((t) => t.ccy || base))];

/**
 * The portfolio's currency changes from `from` to `to`: every deposit, withdrawal and fee is re-stated in the new currency at the rate of
 * ITS OWN date, always from the amount originally entered, so changing back gives the old figures exactly. (Before, the number kept its
 * value and only the label changed: a 1,00,000 rupee deposit became 1,00,000 dollars.) fxAt(ccy, date) = `to` per one unit of ccy.
 * Rates a person typed are remembered per currency (`rates`). Returns {txs, missing}: when a rate is missing nothing should be saved.
 */
export function restateCash(txs, from, to, fxAt) {
  const missing = new Set();
  if (from === to) return { txs: txs || [], missing: [] };
  const out = (txs || []).map((t) => {
    if (!isCash(t)) return t;
    const ccy = t.ccy || from, orig = t.ccy ? t.orig : t.amount;
    const rates = { ...(t.rates || {}), ...(ccy !== from && t.rate > 0 ? { [from]: t.rate } : {}) };
    const r = ccy === to ? 1 : rates[to] ?? fxAt?.(ccy, t.date);
    if (!(r > 0)) { missing.add(ccy); return t; }
    const n = { ...t, amount: +(orig * r).toFixed(4), ccy, orig, rate: r };
    if (Object.keys(rates).length) n.rates = rates;
    if (ccy === to) { delete n.ccy; delete n.orig; delete n.rate; }
    return n;
  });
  return { txs: out, missing: [...missing] };
}

/** Deposits and withdrawals added up in each currency they were made in, and in the base currency. */
export function cashTotals(txs, base) {
  const by = new Map(); let inBase = 0, outBase = 0;
  for (const t of txs || []) {
    if (t.type !== "cash_in" && t.type !== "cash_out") continue;
    const c = t.ccy || base, a = t.ccy ? t.orig : t.amount;
    if (!by.has(c)) by.set(c, { currency: c, in: 0, out: 0, inBase: 0, outBase: 0 });
    const g = by.get(c);
    if (t.type === "cash_in") { g.in += a; g.inBase += t.amount; inBase += t.amount; } else { g.out += a; g.outBase += t.amount; outBase += t.amount; }
  }
  return { byCurrency: [...by.values()].sort((x, y) => y.inBase + y.outBase - x.inBase - x.outBase), inBase, outBase, netBase: inBase - outBase };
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
 * With `portfolios` [{id, name, base, existing, fxAt}] a row goes to the portfolio it names (a blank name = `portfolioName`) and an unknown
 * name is rejected; without it a row for another portfolio is rejected. A row without a rate takes fxAt for its date and says so (`rateFrom`).
 */
export function parseCashFlows(text, { base = "INR", portfolioName = null, existing = [], fxAt = null, dayFirst = true, portfolios = null } = {}) {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { accepted: [], rejected: [], error: "the file is empty" };
  const sep = (lines[0].match(/\t/g) || []).length > (lines[0].match(/,/g) || []).length ? "\t" : (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ";" : ",";
  const heads = splitCsvLine(lines[0], sep).map((h) => h.toLowerCase().trim());
  const col = {};
  for (const [k, names] of Object.entries(HEAD)) col[k] = heads.findIndex((h) => names.includes(h));
  const missing = ["date", "type", "amount"].filter((k) => col[k] < 0);
  if (missing.length) return { accepted: [], rejected: [], error: `missing column: ${missing.join(", ")}` };
  const accepted = [], rejected = [], seenBy = new Map();
  const lc = (x) => String(x ?? "").trim().toLowerCase(), own = { id: null, name: portfolioName, base, existing, fxAt };
  for (let i = 1; i < lines.length; i++) {
    const c = splitCsvLine(lines[i], sep), get = (k) => (col[k] >= 0 ? String(c[col[k]] ?? "").trim() : "");
    const fail = (why) => rejected.push({ row: i + 1, line: lines[i], why });
    const pf = get("portfolio");
    const same = portfolios ? portfolios.filter((p) => lc(p.name) === lc(pf || portfolioName)) : [];
    if (portfolios && !same.length) { fail(`no portfolio is called “${pf || portfolioName}”`); continue; }
    if (same.length > 1) { fail(`${same.length} portfolios are called “${pf || portfolioName}”: rename one first`); continue; }
    if (!portfolios && pf && portfolioName && lc(pf) !== lc(portfolioName)) { fail(`portfolio “${pf}” is not “${portfolioName}”`); continue; }
    const P = portfolios ? same[0] : own, pBase = (P.base || "INR").toUpperCase();
    if (!seenBy.has(P)) seenBy.set(P, [...(P.existing || [])]);
    const seen = seenBy.get(P);
    const date = parseDate(get("date"), { dayFirst });
    if (!date) { fail(`date “${get("date")}” not understood`); continue; }
    const type = TYPES[get("type").toLowerCase()];
    if (!type) { fail(`type “${get("type")}” must be Deposit or Withdrawal`); continue; }
    const num = (s) => (s === "" ? null : +String(s).replace(/[₹$€£,\s]/g, ""));
    const amount = num(get("amount"));
    if (amount == null || !Number.isFinite(amount)) { fail(`amount “${get("amount")}” is not a number`); continue; }
    const ccy = (get("ccy") || pBase).toUpperCase();
    let rate = num(get("rate")), rateFrom = rate ? "file" : null;
    if (ccy !== pBase && !(rate > 0) && P.fxAt) { const r = P.fxAt(ccy, date); if (r > 0) { rate = r; rateFrom = "stored rate for that date"; } }
    const m = makeCashTx({ date, type, amount: Math.abs(amount), ccy, base: pBase, rate, note: get("note") });
    if (m.error) { fail(m.error); continue; }
    if (seen.some((t) => sameTx(t, m.tx))) { fail("duplicate: the same date, type, amount, currency and remark is already there"); continue; }
    seen.push(m.tx);
    accepted.push({ ...m.tx, ...(rateFrom && m.tx.ccy ? { rateFrom } : {}), row: i + 1, ...(portfolios ? { pfId: P.id, pfName: P.name, pfBase: pBase } : {}) });
  }
  return { accepted, rejected };
}

/** The error report as CSV text. */
export function rejectedCsv(rejected) {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  return ["row,reason,original line", ...rejected.map((r) => `${r.row},${q(r.why)},${q(r.line)}`)].join("\n");
}
export const cashTemplateCsv = (base = "INR") => `Transaction Date,Portfolio Name,Transaction Type,Currency,Amount,Exchange Rate,Remarks\n2026-12-01,My Portfolio,Deposit,${base},100000,,Opening\n2026-12-05,My Portfolio,Deposit,USD,1000,${base === "USD" ? "" : "84.5"},Wire\n2026-12-10,My Portfolio,Withdrawal,${base},5000,,\n`;
