// Everything a report may rest on, as numbered documents with pages: what a company filed with NSE (transcripts, presentations, annual report), and the
// figures we hold written out as lines, each line with its own address, so that an AI answer can only quote what is really there.
import { filedBytes } from "./filedDoc.mjs";
import { pdfPages } from "./docAsk.mjs";
import { callKind } from "../../engine/interviews.js";
import { pickPages, pickByTopic } from "../../engine/aiReading.js";
import { resultCard, QTR } from "../../engine/results.js";
import { fromProwess, fromFmp } from "../../engine/fundCharts.js";
import { buildFinancials } from "../../engine/prowessFinancials.js";
import { segmentsFromXbrl } from "../../engine/segments.js";
import { fmtInrUnit } from "../../engine/format.js";
const MON = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
const isoOf = (s) => { const m = /^(\d\d)-([A-Z][a-z]{2})-(\d{4})(?: (\d\d:\d\d:\d\d))?/.exec(s || ""); return m ? `${m[3]}-${MON[m[2]]}-${m[1]}T${m[4] || "00:00:00"}+05:30` : null; };
/** NSE's announcement list -> the transcripts and investor presentations in it. */
export function docRows(list) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    const url = x.attchmntFile, at = isoOf(x.an_dt), text = `${x.desc || ""} ${x.attchmntText || ""}`; if (!/^https:.*\.pdf$/i.test(url || "") || !at || seen.has(url)) continue;
    const kind = callKind(text, url) === "transcript" ? "transcript" : /investor presentation|earnings presentation|results presentation/i.test(text) ? "deck" : null; if (!kind) continue;
    seen.add(url); out.push({ url, at, kind, title: String(x.attchmntText || x.desc).slice(0, 300) });
  }
  return out;
}
const n0 = (v) => (v == null || !Number.isFinite(+v) ? null : Math.abs(v) >= 100 ? Math.round(v).toLocaleString("en-IN") : (+v).toFixed(1));
const day = (t) => new Date(t).toISOString().slice(0, 10);

export function createCompanyDocs({ pool, data, reports, fetchImpl = fetch, log = console.log, appUrl = "", bytes = filedBytes, pages = pdfPages }) {
  const q = async (sql, a) => (await pool.query(sql, a)).rows, cache = new Map();
  const app = (hash) => `${appUrl || ""}/#/${hash}`;
  async function read(url) {
    if (!cache.has(url)) { const p = bytes(url, { fetchImpl, maxBytes: 25e6 }).then(pages); cache.set(url, p); p.catch(() => cache.delete(url)); if (cache.size > 30) cache.delete(cache.keys().next().value); }
    return cache.get(url);
  }
  /** Transcripts and presentations of the last `years`, newest first. NSE's own list is asked once a month per company; our filing store keeps the newest. */
  async function filed(sec, years = 3) {
    const [run] = await q(`select from_d::text f, done_at from tas_company_doc_run where instrument_id = $1`, [sec.id]), now = new Date(), from = `${now.getUTCFullYear() - years}-${day(now).slice(5)}`;
    if (sec.country === "India" && (!run || run.f > from || Date.now() - new Date(run.done_at) > 30 * 864e5)) {
      const sym = sec.symbol.replace(/-(BE|BZ|ST|SM|IL|BT|DR)$/, ""), dm = (d) => d.split("-").reverse().join("-"); let good = 0;
      for (let y = 0; y < years; y++) {
        const a = `${now.getUTCFullYear() - y - 1}-${day(now).slice(5)}`, b = `${now.getUTCFullYear() - y}-${day(now).slice(5)}`;
        for (const board of ["equities", "sme"]) {
          let l = []; try { l = await reports.viaDb(`https://www.nseindia.com/api/corporate-announcements?index=${board}&symbol=${encodeURIComponent(sym)}&from_date=${dm(a)}&to_date=${dm(b)}`); good++; } catch (e) { log(`[docs] ${sym} ${a}: ${e.message}`); }
          const rows = docRows(l); for (const r of rows) await q(`insert into tas_company_doc (instrument_id, url, at, kind, title) values ($1,$2,$3,$4,$5) on conflict do nothing`, [sec.id, r.url, r.at, r.kind, r.title]);
          if (Array.isArray(l) && l.length) break;
        }
      }
      if (good) await q(`insert into tas_company_doc_run (instrument_id, from_d, upto, done_at) values ($1,$2,$3,now()) on conflict (instrument_id) do update set from_d = excluded.from_d, upto = excluded.upto, done_at = now()`, [sec.id, from, day(now)]);
    }
    const rows = await q(`select distinct on (url) kind, url, at, title from (select kind, url, at, title from tas_company_doc where instrument_id = $1 union all select 'transcript', url, at, title from tas_interview where instrument_id = $1 and kind = 'transcript'
      union all select 'deck', url, at at time zone 'Asia/Kolkata', text from tas_filing where instrument_id = $1 and topic = 'Investor Presentation' and url ilike '%.pdf') x order by url, at`, [sec.id]);
    // the same transcript is often filed twice within days: one per kind and fortnight, the later copy
    const out = []; for (const r of rows.sort((a, b) => new Date(b.at) - new Date(a.at))) if (!out.some((o) => o.kind === r.kind && Math.abs(new Date(o.at) - new Date(r.at)) < 12 * 864e5)) out.push(r);
    return out;
  }

  /** A bundle that documents are added to; keys D1, D2 ... in the order added. */
  function bundle() {
    const docs = [], P = [], unread = [];
    const add = (kind, date, url, list, title = null) => { const key = `D${docs.length + 1}`; docs.push({ key, kind, date: date ? String(date).slice(0, 10) : null, url, title }); for (const p of list) if (String(p.text || "").trim()) P.push({ doc: key, page: p.page ?? null, text: String(p.text), url: p.url || null }); return key; };
    return {
      docs, pages: P, unread, add,
      async filedDoc(r, { words = null, max = 60, always = 3 } = {}) {
        const kind = r.kind === "transcript" ? "Call transcript" : "Investor presentation";
        try { const ps = await read(r.url); if (ps.join("").length < 1200) throw new Error("no readable text"); return add(kind, day(r.at), r.url, words && ps.length > max ? pickPages(ps, words, { max, always }) : ps.map((text, i) => ({ page: i + 1, text })), r.title); }
        catch (e) { unread.push({ kind, date: day(r.at), url: r.url, why: String(e.message).slice(0, 90) }); return null; }
      },
      async annual(sec, words, max = 40) {
        if (sec.country !== "India") return null;
        try {
          const l = (await reports.list(sec.id)).reports || [], r = l[0]; if (!r) return null; const d = await reports.open(r.url); if (!d.readable) throw new Error("the report is a scan");
          return add("Annual report", r.filed, r.url, Array.isArray(words) ? pickByTopic(d.pages, words, { limit: 7000 }) : pickPages(d.pages, words, { max, always: 0, limit: 7000 }), `Annual report ${r.year}`);
        } catch (e) { unread.push({ kind: "Annual report", date: null, why: String(e.message).slice(0, 90) }); return null; }
      },
      /** Quarterly results as filed: one line a quarter, each with its own filing. */
      async results(sec, n = 10) {
        if (sec.country !== "India") return null;
        const { rows: [x] } = await pool.query(`select tas_results_since('2000-01-01'::date, $1::uuid) j`, [sec.id]), l = (x?.j || []).sort((a, b) => (a.qe < b.qe ? 1 : -1)).slice(0, n); if (!l.length) return null;
        const pc = (v) => (v == null ? "" : ` (${v > 0 ? "up" : "down"} ${Math.abs(v)}% on the year)`);
        return add("Quarterly results filed with NSE", l[0].at, app(`stock/${sec.id}?view=fa`), l.map((r) => { const c = resultCard(r), g = r.q || {}; return { url: r.doc || null, text: `${QTR(r.qe)} (quarter ended ${r.qe}, ${r.cons ? "consolidated" : "standalone"}): ${c.kind === "lender" ? "total income" : "sales"} Rs ${n0(c.revenue)} crore${pc(c.revYoY)}; ${c.op != null ? `operating profit Rs ${n0(c.op)} crore${pc(c.opYoY)}; ` : ""}net profit Rs ${n0(c.pat)} crore${c.pat > 0 && c.patY > 0 ? pc(c.patYoY) : c.patY != null ? ` (a year ago Rs ${n0(c.patY)} crore)` : ""}${c.opm != null ? `; operating margin ${c.opm}%${c.opmY != null ? ` against ${c.opmY}% a year ago` : ""}` : ""}${g.oi != null ? `; other income Rs ${n0(g.oi)} crore` : ""}${g.int != null ? `; interest Rs ${n0(g.int)} crore` : ""}${g.tax != null ? `; tax Rs ${n0(g.tax)} crore` : ""}${g.exc ? `; one-off items Rs ${n0(g.exc)} crore` : ""}${c.eps != null ? `; earnings per share Rs ${c.eps}` : ""}. ${c.points.join(". ")}` }; }));
      },
      /** Sales and profit of each business line in the newest quarter filed. */
      async segments(sec) {
        const [r] = sec.country === "India" ? await q(`select qe::text qe, cons, xbrl, doc from tas_result where instrument_id = $1 and status = 'ok' and months = 3 and xbrl is not null order by qe desc, cons desc limit 1`, [sec.id]) : []; if (!r) return null;
        try { const s = segmentsFromXbrl((await bytes(r.xbrl, { fetchImpl, kind: "xml", maxBytes: 5e6 })).toString("utf8")); if (!s.segments?.length) return null;
          return add("Business lines in the filed result", r.qe, r.doc || r.xbrl, s.segments.map((x) => ({ text: `${QTR(r.qe)} business line ${x.name}: sales Rs ${n0(x.revenue)} crore${x.share != null ? `, ${Math.round(x.share * 100)}% of the total` : ""}${x.profit != null ? `; profit before interest and tax Rs ${n0(x.profit)} crore` : ""}.` }))); } catch { return null; }
      },
      /** Ten years of yearly figures (CMIE for India, the data provider elsewhere), one line a figure. */
      async yearly(sec) {
        let fs = null; try { if (sec.country === "India") { const { rows: [x] } = await pool.query("select public.stock_financials($1::uuid) j", [sec.id]), b = buildFinancials(x?.j); fs = b?.tables ? fromProwess(b.tables) : null; } else { const [f] = await q(`select * from fundamentals where instrument_id = $1`, [sec.id]); fs = f ? fromFmp(f) : null; } } catch (e) { log(`[docs] yearly ${sec.symbol}: ${e.message}`); }
        const A = fs?.annual; if (!A?.periods?.length) return null; const from = Math.max(0, A.periods.length - 10), unit = sec.country === "India" ? "Rs crore" : `${fs.currency || sec.currency || "USD"} million`, k = sec.country === "India" ? 1 : 1e6;
        const L = { revenue: "Sales", opProfit: "Operating profit", netProfit: "Net profit", cfo: "Cash from operations", fcf: "Free cash flow", capex: "Capital spending", debt: "Borrowings", equity: "Shareholders' funds", assets: "Total assets", eps: "Earnings per share" };
        const rows = Object.entries(L).map(([key, label]) => { const v = A.m[key]?.slice(from); if (!v?.some((x) => x != null)) return null; const per = key === "eps"; return { text: `${label} by year (${sec.country === "India" ? "the parent company alone, without its subsidiaries; " : ""}${per ? "per share" : unit}): ${A.periods.slice(from).map((p, i) => (v[i] == null ? null : `year to ${p}: ${n0(per ? v[i] : v[i] / k)}`)).filter(Boolean).join("; ")}.` }; }).filter(Boolean);
        return rows.length ? add(sec.country === "India" ? "Yearly accounts (CMIE Prowess, standalone)" : "Yearly accounts (data provider)", A.periods.at(-1), app(`stock/${sec.id}?view=fa`), rows) : null;
      },
      /** What the dashboard shows about the share now, in words. */
      async market(sec) {
        const st = await data.get(), row = st.rowById.get(sec.id), f = row?.flat; if (!f) return null; const p = (v, d = 1) => (v == null || !Number.isFinite(+v) ? null : `${(+v).toFixed(d)}%`), t = [];
        const cap = sec.country === "India" ? (sec.capLocal ? fmtInrUnit(sec.capLocal) : null) : sec.capUsdNow || sec.capUsd ? `USD ${((sec.capUsdNow || sec.capUsd) / 1e9).toFixed(1)} billion` : null;
        const [lb] = (await pool.query(`select max(date)::text d from price_history where instrument_id::text = $1`, [String(sec.id)]).catch(() => ({ rows: [] }))).rows, on = lb?.d || st.info.asOf;
        t.push(`${sec.name} (${sec.symbol}) is listed in ${sec.country}, in the ${sec.sector || "unknown"} sector, industry ${sec.subIndustry || sec.industryGroup || "unknown"}.${cap ? ` Market value ${cap}.` : ""} Closing price ${f.close} on ${on}.`);
        t.push(`Price change: ${[["1 week", f.ret1W], ["1 month", f.ret1M], ["3 months", f.ret3M], ["6 months", f.ret6M], ["1 year", f.ret12M]].map(([l, v]) => (p(v) ? `${l} ${p(v)}` : null)).filter(Boolean).join(", ")}.`);
        t.push(`Trend: the price is ${f.above200 == null ? "not compared with" : f.above200 ? "above" : "below"} its 200-day average; daily RSI ${f.rsiD ?? "unknown"}; ${p(f.pctFromHigh52) ? `${p(f.pctFromHigh52)} from its 52-week high` : "52-week high unknown"}.`);
        t.push(`Valuation and returns: price to earnings ${f.pe ?? "not available"}; return on equity ${p(f.roe) ?? "not available"}; net margin ${p(f.netMargin) ?? "not available"}; debt to equity ${f.debtToEquity ?? "not available"}; earnings per share growth on the year ${p(f.epsGrowthYoY) ?? "not available"}; sales growth on the year ${p(f.revenueGrowthYoY) ?? "not available"}.`);
        return add("XRayDar figures for the share", on, app(`stock/${sec.id}`), t.map((text) => ({ text })));
      },
      async peers(sec, n = 6) {
        const st = await data.get(), cap = (s) => s.capUsdNow || s.capUsd || 0, l = st.rows.filter((r) => r.sec.assetClass === "Stock" && r.sec.country === sec.country && r.sec.id !== sec.id && (r.sec.subIndustry && r.sec.subIndustry === sec.subIndustry || !sec.subIndustry && r.sec.industryGroup === sec.industryGroup)).sort((a, b) => cap(b.sec) - cap(a.sec)).slice(0, n); if (!l.length) return null;
        const v = (x, u = "") => (x == null || !Number.isFinite(+x) ? "not available" : `${(+x).toFixed(1)}${u}`);
        return add("XRayDar figures for similar companies", st.info.asOf, app(`stock/${sec.id}?view=fa`), l.map((r) => ({ url: app(`stock/${r.sec.id}`), text: `Peer ${r.sec.name} (${r.sec.symbol}): price to earnings ${v(r.flat.pe)}, return on equity ${v(r.flat.roe, "%")}, net margin ${v(r.flat.netMargin, "%")}, sales growth on the year ${v(r.flat.revenueGrowthYoY, "%")}, price change over 1 year ${v(r.flat.ret12M, "%")}.` })));
      },
      /** The newest filings in NSE's own words, routine paperwork left out. */
      async filings(sec, { days = 120, n = 40, cats = null } = {}) {
        const l = await q(`select at::date::text d, cat, text, url from tas_filing where instrument_id = $1 and at > now() - make_interval(days => $2) and ($3::text[] is null or cat = any($3)) and cat <> 'Other' order by at desc limit $4`, [sec.id, days, cats, n]); if (!l.length) return null;
        return add("Filings with NSE", l[0].d, app(`filings?tab=all`), l.map((r) => ({ url: r.url, text: `${r.d}, ${r.cat}: ${String(r.text || "").replace(/\s+/g, " ").slice(0, 500)}` })));
      },
      /** Pages of any filing of this company that hold the words asked about. */
      async search(filingText, ids, words, n = 8) { try { const r = await filingText.search({ q: words, ids, limit: n }); const l = r.rows.filter((x) => x.snippet); if (l.length) add("Filings that mention the words", l[0].at, null, l.map((x) => ({ page: x.page, url: x.url ? `${x.url}${x.page ? `#page=${x.page}` : ""}` : null, text: `${x.name}, ${String(x.at).slice(0, 10)}: ${x.snippet.replace(/\[\[|\]\]/g, "")}` }))); } catch { /* nothing found is an answer too */ } },
    };
  }
  return { filed, bundle, read };
}
