// FMP lookups for the fundamentals charts (insider trades, earnings dates, revenue segments, earnings calendar).
// US / global only: FMP's coverage of Indian companies for these is thin, and the app says so. Read-only, cached, and a
// provider error comes back as {error} so a chart shows a note instead of failing the page. Never writes any table.
import { HttpError } from "./http.mjs";

const BASE = "https://financialmodelingprep.com/stable";
const SYM = /^[A-Za-z0-9.^-]{1,24}$/;
const num = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);

export function normInsider(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => {
    const t = String(r.transactionType || r.acquisitionOrDisposition || "").toUpperCase();
    const side = /^P|PURCHASE|^A$|ACQUI/.test(t) ? "buy" : /^S|SALE|^D$|DISPOS/.test(t) ? "sell" : null;
    const sh = num(r.securitiesTransacted), px = num(r.price);
    return { date: String(r.transactionDate || r.filingDate || "").slice(0, 10), side, shares: sh, price: px, value: sh != null && px != null ? sh * px : null, who: r.reportingName || r.reportingCik || "", role: r.typeOfOwner || "" };
  }).filter((r) => r.side && /^\d{4}-\d\d-\d\d$/.test(r.date));
}
export function normSplits(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({ date: String(r.date || "").slice(0, 10), ratio: num(r.numerator) > 0 && num(r.denominator) > 0 ? num(r.numerator) / num(r.denominator) : null })).filter((r) => r.ratio && r.ratio !== 1 && /^\d{4}-\d\d-\d\d$/.test(r.date));
}
export function normEarnings(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({ date: String(r.date || "").slice(0, 10), epsActual: num(r.epsActual), epsEstimated: num(r.epsEstimated), revenueActual: num(r.revenueActual), revenueEstimated: num(r.revenueEstimated) })).filter((r) => /^\d{4}-\d\d-\d\d$/.test(r.date));
}
/** FMP's segment answers are [{ "2024-09-28": {Name: value, ...} }] (or {date, data}); we keep the newest year. */
export function normSegments(rows) {
  const arr = Array.isArray(rows) ? rows : [];
  const flat = arr.map((r) => { const d = r.date || Object.keys(r).find((k) => /^\d{4}-\d\d-\d\d$/.test(k)); const data = r.data || (d && r[d]) || null; return d && data ? { date: String(d).slice(0, 10), data } : null; }).filter(Boolean).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!flat.length) return null;
  const top = flat[0];
  return { date: top.date, rows: Object.entries(top.data).map(([name, v]) => ({ name, value: num(v) })).filter((x) => x.value != null && x.value > 0) };
}

export function createFmpExtra({ fetchImpl = fetch, key = () => process.env.FMP_API_KEY } = {}) {
  const cache = new Map();
  async function get(path, params, ttl) {
    const k = key();
    if (!k) throw new HttpError(503, "FMP_API_KEY is not set on the server");
    const qs = new URLSearchParams({ ...params, apikey: k }).toString();
    const ck = `${path}?${qs}`;
    const hit = cache.get(ck);
    if (hit && Date.now() - hit.t < ttl) return hit.v;
    let v;
    try {
      const r = await fetchImpl(`${BASE}/${path}?${qs}`, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) return { error: `FMP answered HTTP ${r.status} (this endpoint may not be on the plan, or the symbol is not covered)` };
      v = await r.json();
    } catch (e) { return { error: `FMP unreachable: ${String(e.message).slice(0, 80)}` }; }
    if (v && !Array.isArray(v) && v["Error Message"]) return { error: String(v["Error Message"]).slice(0, 120) };
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    cache.set(ck, { t: Date.now(), v });
    return v;
  }
  const sym = (s) => { if (!SYM.test(String(s || ""))) throw new HttpError(400, "bad symbol"); return String(s); };
  return {
    async insider(s) { const v = await get("insider-trading/search", { symbol: sym(s), limit: 200 }, 6 * 3600e3); return v.error ? v : { rows: normInsider(v) }; },
    /** Cash dividends by ex-date, in today's share terms (the prices are split-adjusted too). */
    async dividends(s) { const v = await get("dividends", { symbol: sym(s), limit: 1000 }, 24 * 3600e3); return v.error ? v : { rows: (Array.isArray(v) ? v : []).map((r) => ({ date: String(r.date || "").slice(0, 10), perShare: num(r.adjDividend ?? r.dividend) })).filter((r) => r.perShare > 0 && /^\d{4}-\d\d-\d\d$/.test(r.date)) }; },
    /** Share splits by date: ratio = shares after for one share before. */
    async splits(s) { const v = await get("splits", { symbol: sym(s), limit: 100 }, 24 * 3600e3); return v.error ? v : { rows: normSplits(v) }; },
    async earnings(s) { const v = await get("earnings", { symbol: sym(s), limit: 40 }, 6 * 3600e3); return v.error ? v : { rows: normEarnings(v) }; },
    async segments(s, kind) {
      const v = await get(kind === "geo" ? "revenue-geographic-segmentation" : "revenue-product-segmentation", { symbol: sym(s), structure: "flat", period: "annual" }, 24 * 3600e3);
      return v.error ? v : { segments: normSegments(v) };
    },
    async calendar(from, to) {
      if (!/^\d{4}-\d\d-\d\d$/.test(from || "") || !/^\d{4}-\d\d-\d\d$/.test(to || "")) throw new HttpError(400, "from / to must be YYYY-MM-DD");
      if ((Date.parse(to) - Date.parse(from)) / 864e5 > 62) throw new HttpError(400, "at most 62 days");
      const v = await get("earnings-calendar", { from, to }, 3600e3);
      return v.error ? v : { rows: (Array.isArray(v) ? v : []).map((r) => ({ date: String(r.date || "").slice(0, 10), symbol: r.symbol })).filter((r) => r.date && r.symbol) };
    },
  };
}
