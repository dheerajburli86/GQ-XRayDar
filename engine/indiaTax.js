// Trading charges, capital-gains tax and TDS on an Indian-equity portfolio, by who the client is (Alok Sir's two documents, 29 Dec 2026:
// "Stock Trading Expenses" and "India Stock Market Taxation", and his request to add the TDS rules for NRI and foreign clients).
// Pure. Every rate carries its dates, so an old trade keeps its old rate. Three things of the documents are corrected here, each checked on 29 Dec 2026:
//  - a buyback is a capital gain again since 1 Apr 2026 (Finance Act 2026), not a dividend;
//  - nothing is withheld on a registered FPI's capital gains (section 393(4), the old 196D(2)); only its dividends carry TDS;
//  - interest can no longer be deducted from dividend income from FY 2026-27.
// An estimate for planning, never a tax return: the page says so.
import { cleanTxs, moreThanMonths, indianFy } from "./portfolio.js";
import { etfType } from "./etfType.js";

export const INDIA_TAX_VERSION = "1.0";
const n = (v) => (v === "" || v == null || !Number.isFinite(+v) ? null : +v), pos = (v) => Math.max(0, v), sumOf = (o) => Object.values(o).reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- who the client is
export const STATUSES = [
  { key: "res_ind", code: "RES-IND", label: "Resident Indian", text: "A person who lives in India for tax.", res: true, form: "ind", senior: true, rebate: true, preset: "discount" },
  { key: "res_huf", code: "RES-HUF", label: "Resident HUF", text: "A Hindu Undivided Family.", res: true, form: "ind", preset: "discount" },
  { key: "nri_pis", code: "NRI-PIS", label: "NRI, PIS route", text: "The bank reports each trade and deducts the TDS.", form: "ind", preset: "nri_pis", by: "your PIS bank" },
  { key: "nri_nonpis", code: "NRI-NONPIS", label: "NRI, non-PIS route", text: "The broker deducts the TDS.", form: "ind", preset: "nri_nonpis", by: "your broker" },
  { key: "for_ind", code: "FOR-IND", label: "Foreign individual", text: "A foreign person who is not an NRI.", form: "ind", preset: "statutory", by: "the broker or custodian" },
  { key: "for_comp", code: "FOR-COMP", label: "Foreign company", text: "A company of another country, not registered as an FPI.", form: "co", preset: "statutory", by: "the broker or custodian" },
  { key: "fpi_corp", code: "FPI-CORP", label: "FPI, company", text: "A registered foreign portfolio investor that is a company.", form: "co", fpi: true, preset: "statutory", by: "the paying company" },
  { key: "fpi_non", code: "FPI-NONCORP", label: "FPI, not a company", text: "A registered FPI that is a trust, a fund or a person.", form: "ind", fpi: true, preset: "statutory", by: "the paying company" },
];
export const statusOf = (client) => STATUSES.find((s) => s.key === client?.status) || null;

// ---------------------------------------------------------------- charges
/** Charges fixed by law or by the exchange, equity cash market. Fractions of the trade value. */
export const CHARGE_RATES = [
  { head: "stt", what: "STT, delivery (buy and sell)", rate: 0.001, from: "2004-10-01", key: "sttDelivery" },
  { head: "stt", what: "STT, intraday (sell)", rate: 0.00025, from: "2004-10-01", key: "sttIntraday" },
  { head: "stt", what: "STT, equity ETF delivery (sell)", rate: 0.00001, from: "2004-10-01", key: "sttEtf" },
  { head: "stamp", what: "Stamp duty, delivery (buy)", rate: 0.00015, from: "2020-07-01", key: "stampDelivery" },
  { head: "stamp", what: "Stamp duty, intraday (buy)", rate: 0.00003, from: "2020-07-01", key: "stampIntraday" },
  { head: "txn", what: "NSE transaction charge (IPFT included)", rate: 0.0000322, from: "2020-07-01", to: "2024-09-30", key: "txnNSE" },
  { head: "txn", what: "NSE transaction charge (IPFT included)", rate: 0.0000307, from: "2024-10-01", key: "txnNSE" },
  { head: "txn", what: "BSE transaction charge (main groups)", rate: 0.0000375, from: "2020-07-01", to: "2026-12-31", key: "txnBSE" },
  { head: "txn", what: "BSE transaction charge (main groups)", rate: 0.00003, from: "2027-01-01", key: "txnBSE" },
  { head: "sebi", what: "SEBI turnover fee (Rs 10 a crore)", rate: 0.000001, from: "2020-07-01", key: "sebi" },
  { head: "gst", what: "GST on brokerage, exchange, SEBI and DP charges", rate: 0.18, from: "2017-07-01", key: "gst" },
];
const rateOn = (key, date) => { const l = CHARGE_RATES.filter((r) => r.key === key); return (l.find((r) => date >= r.from && (!r.to || date <= r.to)) || l[0]).rate; };
export const HEADS = [["brokerage", "EXP001", "Brokerage"], ["stt", "EXP002", "STT"], ["stamp", "EXP003", "Stamp duty"], ["txn", "EXP004", "Exchange transaction charges"], ["sebi", "EXP005", "SEBI turnover fee"], ["gst", "EXP007", "GST"], ["dp", "EXP011", "DP charges"], ["pis", "EXP013", "PIS bank, per contract note"]];

/** Broker side: starting values only; every number can be changed by the client. pct = % of value, max = most per order in rupees (blank = no limit). */
export const PRESETS = {
  discount: { label: "Discount broker (delivery free)", delPct: 0, delMax: "", intraPct: 0.03, intraMax: 20, dp: 13, pisNote: 0, amc: 0, pisYear: 0, custodyBps: 0, otherYear: 0 },
  full: { label: "Full-service broker (example)", delPct: 0.5, delMax: "", intraPct: 0.05, intraMax: "", dp: 15, pisNote: 0, amc: 500, pisYear: 0, custodyBps: 0, otherYear: 0 },
  nri_pis: { label: "NRI, PIS (example tariff)", delPct: 0.5, delMax: 200, intraPct: 0.5, intraMax: 200, dp: 13, pisNote: 50, amc: 500, pisYear: 1000, custodyBps: 0, otherYear: 0 },
  nri_nonpis: { label: "NRI, non-PIS (example tariff)", delPct: 0.5, delMax: 50, intraPct: 0.5, intraMax: 50, dp: 13, pisNote: 0, amc: 500, pisYear: 0, custodyBps: 0, otherYear: 0 },
  statutory: { label: "Government and exchange charges only", delPct: 0, delMax: "", intraPct: 0, intraMax: "", dp: 0, pisNote: 0, amc: 0, pisYear: 0, custodyBps: 0, otherYear: 0 },
};
export const COST_FIELDS = Object.keys(PRESETS.discount).filter((k) => k !== "label");
export const newClient = (status) => { const s = STATUSES.find((x) => x.key === status); return { status, preset: s.preset, costs: {}, regime: "new", age: "normal", tdsSurcharge: "flat15", pan: true }; };
export const costsOf = (client) => { const base = PRESETS[client?.preset] || PRESETS.discount, out = { ...base }; for (const k of COST_FIELDS) if (client?.costs && k in client.costs) out[k] = client.costs[k]; return out; };

/** What an instrument is for Indian tax: eq (listed share / equity ETF), slab (bond ETF: always at the slab rate), other (gold, silver ...), foreign, or null (an index). */
export function taxClass(sec) {
  if (!sec || /ind(ices|ex)/i.test(`${sec.universe || ""} ${sec.assetClass || ""}`)) return null;
  const etf = /etf/i.test(`${sec.assetClass || ""} ${sec.universe || ""}`);
  if (sec.country !== "India") return "foreign";
  if (!etf) return "eq";
  const t = etfType({ name: sec.name, category: null, assetClass: sec.assetClass, providerClass: sec.industryGroup }).type;
  return t === "Fixed income" ? "slab" : t === "Equity" || t === "Real estate" ? "eq" : "other";
}
const isEtf = (sec) => /etf/i.test(`${sec?.assetClass || ""} ${sec?.universe || ""}`);

/**
 * The charges of every Indian trade. Rows of one day, one share and one side count as one order (a tradebook lists each part-fill); shares bought and sold on the
 * same day are intraday, the rest is delivery. Returns Map(position in the list -> {heads..., total}).
 */
export function tradeCharges(list, client, secOf) {
  const c = costsOf(client), out = new Map(), groups = new Map(), days = new Map();
  (list || []).forEach((t, i) => {
    if (t?.type !== "buy" && t?.type !== "sell") return;
    const sec = secOf(t.ref), cls = taxClass(sec), value = +t.qty * +t.price; if (!cls || cls === "foreign" || !(value > 0) || !t.date) return;
    const k = `${t.date}|${t.ref}`; if (!groups.has(k)) groups.set(k, { date: t.date, sec, cls, buy: [], sell: [] });
    groups.get(k)[t.type].push({ i, qty: +t.qty, value }); days.set(t.date, (days.get(t.date) || 0) + value);
  });
  const tot = (l, k) => l.reduce((a, x) => a + x[k], 0), order = (v, pct, max) => { const b = (v * (n(pct) || 0)) / 100; return n(max) != null ? Math.min(b, n(max)) : b; };
  for (const g of groups.values()) {
    const bq = tot(g.buy, "qty"), sq = tot(g.sell, "qty"), dq = Math.min(bq, sq), bse = /BSE/i.test(g.sec?.exchange || ""), gst = rateOn("gst", g.date), etf = isEtf(g.sec);
    for (const side of ["buy", "sell"]) {
      const l = g[side]; if (!l.length) continue;
      const V = tot(l, "value"), intra = V * (dq / tot(l, "qty")), del = V - intra, buy = side === "buy";
      const stt = (buy || g.cls !== "eq" ? 0 : intra * rateOn("sttIntraday", g.date)) + (g.cls !== "eq" ? 0 : etf ? (buy ? 0 : del * rateOn("sttEtf", g.date)) : del * rateOn("sttDelivery", g.date));
      const x = { brokerage: (del > 0 ? order(del, c.delPct, c.delMax) : 0) + (intra > 0 ? order(intra, c.intraPct, c.intraMax) : 0), stt, stamp: buy ? del * rateOn("stampDelivery", g.date) + intra * rateOn("stampIntraday", g.date) : 0, txn: V * rateOn(bse ? "txnBSE" : "txnNSE", g.date), sebi: V * rateOn("sebi", g.date), dp: !buy && del > 1e-9 ? n(c.dp) || 0 : 0 };
      for (const r of l) {
        const w = r.value / V, y = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v * w])); y.pis = (n(c.pisNote) || 0) * (r.value / days.get(g.date));
        y.gst = gst * (y.brokerage + y.txn + y.sebi + y.dp + y.pis); y.total = sumOf(y); out.set(r.i, y);
      }
    }
  }
  return out;
}
/** The trades with the estimated charges written into them (feesEst marks them), or with those taken out again. A charge the person typed is never touched. */
export function stampCharges(list, client, secOf, on = true) {
  const bare = (list || []).map((t) => { if (!t?.feesEst) return t; const { feesEst: _e, ...r } = t; return { ...r, fees: 0 }; });
  if (!on) return bare;
  const m = tradeCharges(bare, client, secOf); return bare.map((t, i) => (m.has(i) && !(+t.fees > 0) ? { ...t, fees: Math.round(m.get(i).total * 100) / 100, feesEst: true } : t));
}
/** Totals by head for each financial year: {fy: {turnover, trades, heads...,total}}. */
export function chargesByYear(list, client, secOf) {
  const m = tradeCharges(list, client, secOf), out = {};
  for (const [i, x] of m) { const t = list[i], y = (out[indianFy(t.date)] ||= { turnover: 0, trades: 0 }); y.trades++; y.turnover += t.qty * t.price; for (const k in x) y[k] = (y[k] || 0) + x[k]; }
  return out;
}

// ---------------------------------------------------------------- what was sold
/**
 * First in, first out, in rupees. Shares bought and sold on one day are squared off first (that is intraday, "spec"). STT is left out of the cost: it cannot be
 * deducted from a capital gain. fxAt(ccy, date) = rupees per unit.
 */
export function taxEvents(list, client, secOf, { fxAt = () => 1 } = {}) {
  const src = (list || []).map((t, i) => ({ ...t, _src: i })), est = tradeCharges(list, client, secOf), { txs } = cleanTxs(src), lots = new Map(), sales = [], divs = [], skipped = new Set();
  const days = new Map(); for (const t of txs) if (t.ref) { const k = `${t.date}|${t.ref}`; if (!days.has(k)) days.set(k, []); days.get(k).push(t); }
  const fee = (t) => { const e = est.get(t._src), f = t.fees > 0 ? t.fees : 0; return Math.max(0, f - (e ? Math.min(e.stt, f) : 0)); };
  for (const l of days.values()) {
    const { ref, date } = l[0], sec = secOf(ref), cls = taxClass(sec); if (!cls) { skipped.add(ref); continue; }
    const fx = cls === "foreign" ? fxAt(sec.currency, date) : 1; if (fx == null) { skipped.add(ref); continue; }
    const buys = l.filter((t) => t.type === "buy").map((t) => ({ q: t.qty, unit: (t.price + fee(t) / t.qty) * fx })), q0 = lots.get(ref) || []; lots.set(ref, q0);
    const sells = l.filter((t) => t.type === "sell").map((t) => ({ q: t.qty, unit: (t.price - fee(t) / t.qty) * fx }));
    const splits = l.filter((t) => t.type === "split"), add = (q, cost, proceeds, bought, kind) => sales.push({ ref, cls, buyDate: bought, date, qty: q, cost: cost * q, proceeds: proceeds * q, gain: (proceeds - cost) * q, kind });
    if (!splits.length) for (const s of sells) for (const b of buys) { const q = Math.min(s.q, b.q); if (q > 1e-9) { add(q, b.unit, s.unit, date, "spec"); s.q -= q; b.q -= q; } }
    for (const b of buys) if (b.q > 1e-9) q0.push({ date, q: b.q, unit: b.unit });
    for (const t of splits) for (const x of q0) { x.q *= t.ratio; x.unit /= t.ratio; }
    for (const s of sells) while (s.q > 1e-9 && q0.length) { const x = q0[0], q = Math.min(s.q, x.q), long = cls !== "slab" && moreThanMonths(x.date, date, cls === "foreign" ? 24 : 12); add(q, x.unit, s.unit, x.date, `${long ? "lt" : "st"}_${cls === "eq" ? "eq" : "other"}`); s.q -= q; x.q -= q; if (x.q <= 1e-9) q0.shift(); }
    for (const t of l) if (t.type === "div") divs.push({ ref, date, amount: t.amount * fx, foreign: cls === "foreign" });
  }
  sales.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); divs.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { sales, divs, skipped: [...skipped] };
}

// ---------------------------------------------------------------- the tax of a year
export const FIRST_FY = "FY2025-26", LAST_FY = "FY2026-27", LTCG_FREE = 125000;
export const TAX_RATES = { stEq: 0.2, ltEq: 0.125, ltOther: 0.125, divNonRes: 0.2, company: 0.35, fpiOther: 0.3, cess: 0.04 };
const NEW = [[400000, 0], [800000, 0.05], [1200000, 0.1], [1600000, 0.15], [2000000, 0.2], [2400000, 0.25], [Infinity, 0.3]];
const OLD = { normal: [[250000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]], senior: [[300000, 0], [500000, 0.05], [1000000, 0.2], [Infinity, 0.3]], super: [[500000, 0], [1000000, 0.2], [Infinity, 0.3]] };
export const slabsOf = (client) => (client?.regime === "old" ? OLD[statusOf(client)?.senior ? client.age || "normal" : "normal"] || OLD.normal : NEW);
export const slabTax = (inc, slabs) => { let lo = 0, t = 0; for (const [hi, r] of slabs) { if (inc > lo) t += (Math.min(inc, hi) - lo) * r; lo = hi; } return t; };
const over = (client, k, dflt) => { const v = n(client?.rates?.[k]); return v == null ? dflt : v / 100; }; // a rate the client typed wins over the statutory one
/** The treaty rate counts only with the papers (tax residency certificate and Form 41, the old 10F) and only when it is lower. */
export const treatyRate = (client, k) => { const s = statusOf(client), v = n(client?.treaty?.[k]); return s && !s.res && client?.treaty?.papers && v != null ? v / 100 : null; };

/** Tax on one year's income: {ord, div, stEq, stOther, ltEq, ltOther}. With surcharge, its marginal relief and cess. */
export function taxOn(client, inc) {
  const s = statusOf(client), co = s.form === "co", slabs = slabsOf(client), I = { ord: 0, div: 0, stEq: 0, stOther: 0, ltEq: 0, ltOther: 0, ...inc };
  const T = sumOf(I), flat = {}; // lines taxed at a treaty rate: no surcharge, no cess
  const treat = (k, amt, dom) => { const r = treatyRate(client, k); return r != null && r < dom ? ((flat[k] = (flat[k] || 0) + amt * r), 0) : amt * dom; };
  let a = { ...I };
  if (s.res) { // a resident's unused basic exemption is set against the gains, the dearest first
    a.ord = I.ord + I.div + I.stOther; a.div = 0; a.stOther = 0; let free = pos(slabs[0][0] - a.ord);
    for (const k of ["stEq", "ltOther", "ltEq"]) { const x = Math.min(free, a[k]); a[k] -= x; free -= x; }
  }
  a.ltEq = pos(a.ltEq - LTCG_FREE);
  const line = { stEq: s.res ? a.stEq * over(client, "stcg", TAX_RATES.stEq) : treat("gains", a.stEq, over(client, "stcg", TAX_RATES.stEq)), ltEq: s.res ? a.ltEq * over(client, "ltcg", TAX_RATES.ltEq) : treat("gains", a.ltEq, over(client, "ltcg", TAX_RATES.ltEq)), ltOther: a.ltOther * over(client, "ltcg", TAX_RATES.ltOther), div: s.res ? 0 : treat("div", a.div, over(client, "div", TAX_RATES.divNonRes)) };
  const ordAll = a.ord + (s.fpi ? 0 : a.stOther), or = n(client?.rates?.ord);
  let ord = or != null ? (ordAll * or) / 100 : co ? ordAll * TAX_RATES.company : slabTax(ordAll, slabs); if (s.fpi) ord += a.stOther * TAX_RATES.fpiOther;
  const special = line.stEq + line.ltEq + line.ltOther;
  if (s.rebate && or == null) { // section 87A: only against the slab tax
    if (client.regime === "old") { if (T <= 500000) ord -= Math.min(ord, 12500); } else if (T <= 1200000) ord -= Math.min(ord, 60000); else if (!(I.stEq + I.ltEq + I.ltOther > 0)) ord = Math.min(ord, T - 1200000);
  }
  // surcharge: never above 15% on gains and dividends; the higher bands count only the other income
  const cgDiv = I.div + I.stEq + I.ltEq + I.ltOther, rest = T - cgDiv, divShare = s.res && ordAll > 0 ? I.div / ordAll : 0;
  let top, cap; const fixed = n(client?.rates?.surcharge);
  if (fixed != null) top = cap = fixed / 100;
  else if (co) top = cap = T > 1e8 ? 0.05 : T > 1e7 ? 0.02 : 0;
  else { const b = T <= 5e6 ? 0 : T <= 1e7 ? 0.1 : 0.15; cap = b; top = rest > 5e7 && client.regime === "old" ? 0.37 : rest > 2e7 ? 0.25 : b; }
  const base = ord + special + line.div; let surcharge = (special + line.div + ord * divShare) * cap + ord * (1 - divShare) * top, relief = 0;
  if (fixed == null) { // marginal relief: crossing a line never costs more than the income above it
    const th = (co ? [1e8, 1e7] : [5e7, 2e7, 1e7, 5e6]).find((x) => T > x && (x <= 1e7 || co || rest > x));
    if (th) { let cut = T - th; const less = { ...I }; for (const k of ["ord", "stOther", "div", "stEq", "ltOther", "ltEq"]) { const x = Math.min(cut, less[k]); less[k] -= x; cut -= x; } const at = taxOn(client, less); relief = pos(base + surcharge - (at.base + at.surcharge + (T - th))); surcharge -= Math.min(relief, surcharge); }
  }
  const cess = (base + surcharge) * over(client, "cess", TAX_RATES.cess), treaty = sumOf(flat);
  return { income: T, ord, stEq: line.stEq, ltEq: line.ltEq, ltOther: line.ltOther, div: line.div, treaty, base, surcharge, relief, cess, total: base + surcharge + cess + treaty };
}

/** The year's gains after losses: this year's first, then those brought forward. Short-term losses reduce any gain, long-term losses only long-term gains. */
export function netGains(g, { st = 0, lt = 0, spec = 0 } = {}) {
  const x = { stOther: g.stOther || 0, stEq: g.stEq || 0, ltOther: g.ltOther || 0, ltEq: g.ltEq || 0, spec: g.spec || 0 };
  const less = (loss, keys) => { for (const k of keys) if (x[k] > 0 && loss > 0) { const u = Math.min(loss, x[k]); x[k] -= u; loss -= u; } return loss; };
  const take = (keys) => keys.reduce((a, k) => { if (x[k] < 0) { a -= x[k]; x[k] = 0; } return a; }, 0);
  const stL = take(["stOther", "stEq"]), ltL = take(["ltOther", "ltEq"]), spL = pos(-x.spec); x.spec = pos(x.spec);
  let l = less(ltL, ["ltOther", "ltEq"]), s = less(stL, ["stOther", "stEq", "ltOther", "ltEq"]);
  l = l + less(pos(+lt || 0), ["ltOther", "ltEq"]); s = s + less(pos(+st || 0), ["stOther", "stEq", "ltOther", "ltEq"]);
  const sp = spL + less(pos(+spec || 0), ["spec"]);
  return { ...x, left: { st: s, lt: l, spec: sp } };
}

const KEY = { st_eq: "stEq", lt_eq: "ltEq", st_other: "stOther", lt_other: "ltOther", spec: "spec" };
/** Everything for one financial year. known = false before FY 2025-26: the rates changed in the middle of FY 2024-25, so only the gains are given. */
export function taxYear(events, client, fy) {
  const s = statusOf(client), mine = (c) => s.res || c !== "foreign"; // India does not tax a non-resident's shares abroad
  const sales = events.sales.filter((e) => indianFy(e.date) === fy && mine(e.cls)), divs = events.divs.filter((d) => indianFy(d.date) === fy && (s.res || !d.foreign));
  const raw = { stEq: 0, ltEq: 0, stOther: 0, ltOther: 0, spec: 0 }; for (const e of sales) raw[KEY[e.kind]] += e.gain;
  const net = netGains(raw, client.losses?.[fy]), div = divs.reduce((a, d) => a + d.amount, 0), other = pos(n(client.otherIncome) || 0);
  const known = fy >= FIRST_FY, base = { sales, divs, raw, net, div, other, known, assumed: fy > LAST_FY }; if (!known) return base;
  const inc = { ord: other + net.spec, div, stEq: net.stEq, stOther: net.stOther, ltEq: net.ltEq, ltOther: net.ltOther }, all = taxOn(client, inc), without = taxOn(client, { ord: other });
  const tds = tdsYear({ sales, divs }, client), paid = n(client.tdsPaid?.[fy]);
  return { ...base, tax: { ...all, own: without.total, total: all.total - without.total, d: Object.fromEntries(["ord", "stEq", "ltEq", "ltOther", "div", "treaty", "surcharge", "cess"].map((k) => [k, all[k] - without[k]])) }, tds, tdsUsed: paid ?? tds.total, balance: all.total - without.total - (paid ?? tds.total) };
}

// ---------------------------------------------------------------- TDS
/**
 * Tax held back at source, day by day.
 * Gains: residents none; FPIs none; NRIs and other non-residents 20% short term, 12.5% long term, 30% (company 35%) on intraday and other short-term gains.
 * Losses earlier in the same year reduce later gains, as brokers do; a TDS already taken is not given back when a loss follows. The Rs 1.25 lakh free of long-term
 * tax is NOT given at source by most brokers (it comes back with the return): client.tdsFree = true gives it. Surcharge: flat 15%, as brokers take it, or by income.
 * Dividends: resident person 10% once a company has paid over Rs 10,000 in the year (then on the whole), HUF 10% from the first rupee; non-resident and FPI 20%.
 */
export function tdsYear({ sales, divs }, client) {
  const s = statusOf(client), co = s.form === "co", rows = [], cess = over(client, "cess", TAX_RATES.cess), cert = n(client.certificate), other = pos(n(client.otherIncome) || 0);
  const noPan = (r) => (client.pan === false ? Math.max(r, 0.2) : r); let paidSoFar = 0;
  const sur = (gain) => { const f = n(client.rates?.surcharge); if (f != null) return f / 100; const T = other + paidSoFar; if (co) return T > 1e8 ? 0.05 : T > 1e7 ? 0.02 : 0; if (gain && client.tdsSurcharge !== "income") return 0.15; return T <= 5e6 ? 0 : T <= 1e7 ? 0.1 : 0.15; };
  const eff = (base, treaty, gain = true) => { if (cert != null) return { rate: cert / 100, how: "certificate" }; const dom = base * (1 + sur(gain)) * (1 + cess); return treaty != null && treaty < base ? { rate: noPan(treaty), how: "treaty" } : { rate: noPan(dom), how: client.pan === false && dom < 0.2 ? "no PAN" : "" }; };
  if (!s.res && !s.fpi) {
    const loss = { st: 0, lt: 0, spec: 0 }; let free = client.tdsFree ? LTCG_FREE : 0; const days = new Map();
    for (const e of sales) { if (e.cls === "foreign") continue; const k = KEY[e.kind]; if (!days.has(e.date)) days.set(e.date, {}); const d = days.get(e.date); d[k] = (d[k] || 0) + e.gain; }
    const cut = (g, keys) => { for (const k of keys) { const u = Math.min(g, loss[k]); loss[k] -= u; g -= u; } return g; };
    for (const [date, d] of days) {
      for (const [k, b] of [["stEq", "st"], ["stOther", "st"], ["ltEq", "lt"], ["ltOther", "lt"], ["spec", "spec"]]) if (d[k] < 0) loss[b] -= d[k];
      for (const [k, use, label] of [["stOther", ["st"], "Short-term gain, other"], ["stEq", ["st"], "Short-term gain"], ["ltOther", ["lt", "st"], "Long-term gain, other"], ["ltEq", ["lt", "st"], "Long-term gain"], ["spec", ["spec"], "Intraday profit"]]) {
        if (!d[k]) continue; const gain = d[k]; let on = gain > 0 ? cut(gain, use) : 0; if (k === "ltEq" && on > 0 && free) { const u = Math.min(free, on); free -= u; on -= u; }
        paidSoFar += on; const hi = co ? TAX_RATES.company : 0.3, base = k === "stEq" ? over(client, "stcg", TAX_RATES.stEq) : k.startsWith("lt") ? over(client, "ltcg", TAX_RATES.ltEq) : hi;
        const { rate, how } = on > 0 ? eff(base, k === "stEq" || k === "ltEq" ? treatyRate(client, "gains") : null, k !== "spec") : { rate: 0, how: gain < 0 ? "loss, kept for later gains" : "covered by earlier losses" };
        rows.push({ date, what: label, gain, on, rate, tds: on * rate, how });
      }
    }
  }
  const byCo = new Map();
  for (const d of divs) {
    if (d.foreign) continue; let on = d.amount, rate, how = "";
    if (s.res) { const was = byCo.get(d.ref) || { sum: 0, on: 0 }, sum = was.sum + d.amount, pass = s.key === "res_huf" || sum > 10000; on = pass ? sum - was.on : 0; byCo.set(d.ref, { sum, on: was.on + on }); rate = pass ? noPan(0.1) : 0; how = pass ? "" : "under Rs 10,000 from this company"; }
    else { paidSoFar += d.amount; ({ rate, how } = eff(over(client, "div", TAX_RATES.divNonRes), treatyRate(client, "div"), false)); }
    rows.push({ date: d.date, ref: d.ref, what: "Dividend", gain: d.amount, on, rate, tds: on * rate, how });
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const div = rows.filter((r) => r.what === "Dividend").reduce((a, r) => a + r.tds, 0), total = rows.reduce((a, r) => a + r.tds, 0);
  return { rows, total, dividends: div, gains: total - div };
}
