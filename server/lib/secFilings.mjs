// The SEC's own copy of a US company's 10-K / 10-Q, opened at the line a stored figure came from (engine/secLine.js). Free and public; asked for politely
// (named client, few requests, results kept in memory).
import { HttpError } from "./http.mjs";
import { secLine, noLineReason, CONCEPTS } from "../../engine/secLine.js";
const UA = { "user-agent": process.env.SEC_USER_AGENT || "GQuants XRayDar (https://gq-xraydar.vercel.app)", accept: "*/*" };
const FORMS = { annual: ["10-K", "10-K/A", "20-F", "40-F"], quarter: ["10-Q", "10-Q/A"] };
export function createSecFilings({ fetchImpl = fetch, log = console.log, maxDocs = 10 }) {
  let ciks = null; const subs = new Map(), docs = new Map();
  const get = async (url, max = 30e6) => { const r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(40_000) }); if (!r.ok) throw new Error(`the SEC answered HTTP ${r.status}`); const t = await r.text(); if (t.length > max) throw new Error("the filing is too large"); return t; };
  const guard = async (what, fn) => { try { return await fn(); } catch (e) { if (e instanceof HttpError) throw e; log(`[sec] ${what}: ${e.message}`); throw new HttpError(502, "The SEC's website did not answer just now. Please try again in a minute."); } };
  const once = (map, k, fn, cap) => { if (!map.has(k)) { const p = fn(); map.set(k, p); p.catch(() => map.delete(k)); if (map.size > cap) map.delete(map.keys().next().value); } return map.get(k); };
  const cikOf = async (sym) => {
    if (!ciks || Date.now() - ciks.t > 24 * 3600_000) { const j = JSON.parse(await get("https://www.sec.gov/files/company_tickers.json")); ciks = { t: Date.now(), m: new Map(Object.values(j).map((x) => [x.ticker.toUpperCase(), String(x.cik_str)])) }; }
    return ciks.m.get(sym.toUpperCase().replace(/[./]/g, "-")) || null;
  };
  async function filings(cik) {
    const had = subs.get(cik); if (had && Date.now() - had.t < 6 * 3600_000) return had.v;
    const r = JSON.parse(await get(`https://data.sec.gov/submissions/CIK${cik.padStart(10, "0")}.json`)).filings.recent;
    const v = r.accessionNumber.map((a, i) => ({ acc: a.replace(/-/g, ""), form: r.form[i], end: r.reportDate[i], filed: r.filingDate[i], doc: r.primaryDocument[i] })).filter((x) => /^(10-[KQ]|20-F|40-F)/.test(x.form) && /\.html?$/i.test(x.doc));
    subs.set(cik, { t: Date.now(), v }); if (subs.size > 300) subs.delete(subs.keys().next().value); return v;
  }
  return {
    async line({ symbol, key, value, end, period }) {
      if (!CONCEPTS[key]) return { found: false, why: noLineReason(key, period) };
      if (!/^\d{4}-\d\d-\d\d$/.test(end || "") || !FORMS[period] || !Number.isFinite(+value)) throw new HttpError(400, "not a figure of a statement");
      return guard(symbol, async () => {
        const cik = await cikOf(symbol); if (!cik) return { found: false, why: "This company does not file with the SEC under this ticker." };
        const near = (x) => Math.abs(Date.parse(x.end) - Date.parse(end)) <= 6 * 864e5, all = await filings(cik), f = all.find((x) => FORMS[period].includes(x.form) && near(x));
        if (!f) return { found: false, why: period === "quarter" ? "There is no quarterly report for this date. The fourth quarter is not filed on its own: it is the year less the first nine months." : "The filing for this year was not found on the SEC's website." };
        const url = `https://www.sec.gov/Archives/edgar/data/${cik}/${f.acc}/${f.doc}`, html = await once(docs, url, () => get(url), maxDocs), hit = secLine(html, { key, value: +value, end, period });
        const base = { form: f.form, filed: f.filed, end: f.end };
        return hit ? { found: true, ...base, url: `${url}${hit.id ? `#${hit.id}` : ""}`, row: hit.row, rows: hit.rows.slice(0, 200) } : { found: false, ...base, url, why: noLineReason(key, period) };
      });
    },
  };
}
