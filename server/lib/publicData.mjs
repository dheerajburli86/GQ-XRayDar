// Data we read from public sources by ourselves: economic series of many countries, who was in an index on a past date, how much foreign investors own of
// each sector, and large US mutual funds. Every table is written here and read through this server. Maths: engine/macroCatalog.js, indexHistory.js, ownerFlow.js, usFunds.js.
import { COUNTRIES, oecdSeries, dbnSeries, wpiIndex, yoyOf, unempSeries, minus, defOf, monthEnd } from "../../engine/macroCatalog.js";
import { REPO } from "../../engine/indiaMacro.js";
import { sheetsOf, download } from "./indexWeights.mjs";
import { readIndexPage, membersOn, delistedRows, exchangeDate } from "../../engine/indexHistory.js";
import { sectorFlows } from "../../engine/ownerFlow.js";
import { FUND_LIST, fundReturns, yahooFund, readNport } from "../../engine/usFunds.js";
import { HttpError } from "./http.mjs";
const OECD_URL = (c, f) => `https://api.db.nomics.world/v22/series/OECD/DSD_KEI@DF_KEI?dimensions=${encodeURIComponent(JSON.stringify({ REF_AREA: [c], FREQ: [f] }))}&limit=200&observations=1`;
const MOSPI = "https://api.mospi.gov.in/api/", WIKI = "https://en.wikipedia.org/w/api.php?action=parse&prop=text&format=json&formatversion=2&page=", UA = "GQ-XRayDar/1.0 (https://gq-xraydar.vercel.app)";
const SEC = { "user-agent": process.env.SEC_USER_AGENT || "GQuants XRayDar (https://gq-xraydar.vercel.app)", accept: "*/*" }, day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10), DAY = 86400e3;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref?.(); });
export function createPublicData({ pool, data, log = console.log, fetchImpl = fetch, pause = 1500 }) {
  const q = async (s, a) => (await pool.query(s, a)).rows, memo = new Map();
  const cached = async (k, ms, fn) => { const h = memo.get(k); if (h && Date.now() - h.t < ms) return h.v; const v = await fn(); memo.set(k, { t: Date.now(), v }); if (memo.size > 60) memo.delete(memo.keys().next().value); return v; };
  async function text(url, { headers = {}, ms = 60_000, max = 60e6 } = {}) { const r = await fetchImpl(url, { headers: { "user-agent": UA, accept: "application/json,*/*", ...headers }, signal: AbortSignal.timeout(ms) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); const t = await r.text(); if (t.length > max) throw new Error("the answer is too large"); return t; }
  const json = async (url, o) => JSON.parse(await text(url, o));

  // ---- economic series
  const saveSeries = (k, s, source) => (s.dates.length ? q("insert into tas_macro_series (k, dates, vals, source) values ($1, $2::date[], $3::float8[], $4) on conflict (k) do update set dates = excluded.dates, vals = excluded.vals, source = excluded.source, at = now()", [k, s.dates, s.vals, source]) : null);
  const readSeries = async (k) => { const [r] = await q("select dates::text[] dates, vals from tas_macro_series where k = $1", [k]); return r || { dates: [], vals: [] }; };
  async function macro() {
    let n = 0; const bad = [], step = async (name, fn) => { try { await fn(); } catch (e) { bad.push(`${name}: ${e.message}`); } await wait(pause); };
    for (const c of Object.keys(COUNTRIES)) for (const f of ["M", "Q"]) await step(`${c} ${f}`, async () => { const s = oecdSeries(c, (await json(OECD_URL(c, f), { ms: 90_000 })).series?.docs, day()); for (const [k, v] of Object.entries(s)) { if (k === "IND.gdp_yoy" || k === "IND.cpi_yoy") continue; await saveSeries(k, v, "OECD, Key Economic Indicators"); n++; } });
    // India's own ministry is months ahead of the OECD, so growth and prices come from it
    for (const [from, to] of [["cpi", "cpi_yoy"], ["gdp", "gdp_yoy"], ["iip", "ip_yoy"]]) await step(to, async () => { const r = await q("select d::text d, v from tas_macro_point where k = $1 order by d", [from]); if (r.length > 11) { await saveSeries(`IND.${to}`, { dates: r.map((x) => x.d), vals: r.map((x) => +x.v) }, "Ministry of Statistics, India"); n++; } });
    await step("wpi", async () => {
      // one call a month: the first record of a month is the index of all goods. Months already kept are not asked for again, except the last few (they are revised).
      const asMap = (x) => new Map(x.dates.map((d, i) => [d, x.vals[i]])), kept = { "2022-23": asMap(await readSeries("raw.wpi_new")), "2011-12": asMap(await readSeries("raw.wpi_old")) }, end = new Date(), Y = end.getUTCFullYear();
      for (const [base, a, z] of [["2022-23", 2022, Y], ["2011-12", 2012, 2023]]) for (let y = a; y <= z; y++) for (let m = 1; m <= 12; m++) {
        const d = monthEnd(y, m); if (d > day() || (base === "2022-23" && y === 2022 && m < 4) || (kept[base].has(d) && Date.now() - new Date(d) > 200 * DAY)) continue;
        const j = await json(`${MOSPI}wpi/getWpiRecords?base_year=${base}&year=${y}&month_code=${m}&limit=1&Format=JSON`, { ms: 30_000 }).catch(() => null); for (const [k, v] of wpiIndex(j?.data)) kept[base].set(k, v); await wait(pause / 6);
      }
      for (const [k, m] of [["raw.wpi_new", kept["2022-23"]], ["raw.wpi_old", kept["2011-12"]]]) { const dates = [...m.keys()].sort(); await saveSeries(k, { dates, vals: dates.map((x) => m.get(x)) }, "index"); }
      const s = yoyOf(kept["2022-23"], kept["2011-12"]); if (s.dates.length < 12) throw new Error("no index found"); await saveSeries("IND.wpi_yoy", s, "Office of the Economic Adviser, through the Ministry of Statistics"); n++;
    });
    await step("unemployment", async () => { const rows = []; for (let y = 2025; y <= new Date().getUTCFullYear(); y++) for (let p = 1; p < 6; p++) { const j = await json(`${MOSPI}plfs/getData?indicator_code=3&frequency_code=3&year=${y}&limit=200&page=${p}&Format=JSON`, { ms: 60_000 }); rows.push(...(j.data || [])); if (p >= (j.meta_data?.totalPages || 1)) break; } const s = unempSeries(rows); if (!s.dates.length) throw new Error("no rows"); await saveSeries("IND.unemp", s, "Periodic Labour Force Survey, Ministry of Statistics"); n++; });
    for (const [c, iso] of [["IND", "IN"], ["CHN", "CN"], ["JPN", "JP"], ["BRA", "BR"], ["KOR", "KR"], ["IDN", "ID"], ["ZAF", "ZA"], ["MEX", "MX"], ["GBR", "GB"]]) await step(`reserves ${c}`, async () => { const s = dbnSeries((await json(`https://api.db.nomics.world/v22/series/IMF/IFS/M.${iso}.RAXG_USD?observations=1`)).series?.docs?.[0], 1 / 1000); if (s.dates.length > 11) { await saveSeries(`${c}.reserves`, s, "IMF, International Financial Statistics"); n++; } });
    for (const c of Object.keys(COUNTRIES)) await step(`trade ${c}`, async () => { const x = await readSeries(`${c}.exports`), m = await readSeries(`${c}.imports`); if (x.dates.length > 11 && m.dates.length > 11) { await saveSeries(`${c}.tradebal`, minus(x, m), "Worked out from the OECD's exports and imports"); n++; } });
    await saveSeries("IND.repo", { dates: REPO.map((x) => x[0]), vals: REPO.map((x) => x[1]) }, "Reserve Bank of India");
    memo.clear(); log(`[macro] ${n} series kept${bad.length ? `; not read: ${bad.slice(0, 8).join(" | ")}` : ""}`); return { n, bad };
  }
  const macroAll = () => cached("macro", 600_000, async () => (await q("select k, dates::text[] dates, vals, source from tas_macro_series order by k")).filter((r) => defOf(r.k)));

  // ---- who was in an index
  const PAGES = { "S&P 500": { list: "List_of_S%26P_500_companies", changes: "Historical_components_of_the_S%26P_500", size: 500 }, "Nifty 50": { list: "NIFTY_50", changes: "NIFTY_50", size: 50 }, "Nasdaq-100": { list: "List_of_NASDAQ-100_companies", changes: "List_of_NASDAQ-100_companies", size: 100 }, "BSE Sensex": { list: "BSE_SENSEX", changes: "BSE_SENSEX", size: 30 } };
  const snap = (name, d, members, source) => q("insert into tas_index_snapshot (index_name, d, members, source) values ($1, $2, $3, $4) on conflict (index_name, d) do update set members = excluded.members, source = excluded.source", [name, d, JSON.stringify(members), source]);
  async function indexPages() {
    let n = 0;
    for (const [name, p] of Object.entries(PAGES)) try {
      const a = readIndexPage((await json(WIKI + p.list)).parse.text), b = p.changes === p.list ? a : readIndexPage((await json(WIKI + p.changes)).parse.text);
      for (const m of a.members) m.symbol = m.symbol.replace(/\.(BO|NS)$/, ""); if (Math.abs(a.members.length - p.size) > Math.max(2, p.size * 0.03)) throw new Error(`${a.members.length} members read, ${p.size} expected`);
      await snap(name, day(), a.members, "Wikipedia (CC BY-SA)"); const seen = new Map();
      for (const c of b.changes) { const i = (seen.get(c.d) || 0) + 1; seen.set(c.d, i); await q("insert into tas_index_change (index_name, d, n, added, added_name, removed, removed_name, reason, source) values ($1,$2,$3,$4,$5,$6,$7,$8,'Wikipedia (CC BY-SA)') on conflict (index_name, d, n) do update set added = excluded.added, added_name = excluded.added_name, removed = excluded.removed, removed_name = excluded.removed_name, reason = excluded.reason", [name, c.d, i, c.added, c.addedName, c.removed, c.removedName, c.reason.slice(0, 300)]); }
      n++; log(`[index-history] ${name}: ${a.members.length} members, ${b.changes.length} changes back to ${b.changes.at(-1)?.d || "none"}`); await wait(pause);
    } catch (e) { log(`[index-history] ${name}: ${e.message}`); }
    // NSE's own lists, kept once a week from now on
    const lists = await q("select file, json_agg(json_build_object('symbol', symbol, 'name', company, 'isin', isin) order by symbol) m, max(fetched_at)::date::text d from niftyindices_constituents group by 1");
    for (const l of lists) { const [last] = await q("select members, d::text d from tas_index_snapshot where index_name = $1 order by d desc limit 1", [`file:${l.file}`]); const set = (m) => m.map((x) => x.symbol).sort().join(); if (!last || set(last.members) !== set(l.m)) await snap(`file:${l.file}`, l.d, l.m, "NSE Indices"); }
    return n;
  }
  /** Companies that left NSE, and old symbols (the exchange's own files); US ones from FMP where the plan gives them */
  async function leavers() {
    const NSE = "https://nsearchives.nseindia.com/content/equities/", out = [];
    for (const f of ["delisted.csv", "delisted.xlsx"]) try { for (const s of await sheetsOf(f, await download(NSE + f, { fetchImpl }))) out.push(...delistedRows(s.rows)); } catch (e) { log(`[leavers] ${f}: ${e.message}`); }
    const put = (market, rows, source) => (rows.length ? q("insert into tas_delisted (market, symbol, d, name, kind, source) select distinct on (x.symbol, x.d) $1, x.symbol, x.d, x.name, x.kind, $3 from json_to_recordset($2::json) x(symbol text, d date, name text, kind text) on conflict (market, symbol, d) do update set name = excluded.name, kind = excluded.kind", [market, JSON.stringify(rows), source]) : null);
    await put("India", out, "NSE, list of delisted companies"); let ch = 0;
    try { const [s] = await sheetsOf("symbolchange.csv", await download(`${NSE}symbolchange.csv`, { fetchImpl })), rows = s.rows.slice(1).map((r) => ({ name: r[0], old: r[1], new: r[2], d: exchangeDate(r[3]) })).filter((r) => r.old && r.new && r.d); ch = rows.length; await q("insert into tas_symbol_change (old, new, d, name) select distinct on (x.old, x.new, x.d) x.old, x.new, x.d, x.name from json_to_recordset($1::json) x(old text, new text, d date, name text) on conflict do nothing", [JSON.stringify(rows)]); } catch (e) { log(`[leavers] symbols: ${e.message}`); }
    let us = 0; if (process.env.FMP_API_KEY) try { for (let p = 0; p < 60; p++) { const l = JSON.parse(await text(`https://financialmodelingprep.com/stable/delisted-companies?page=${p}&limit=100&apikey=${process.env.FMP_API_KEY}`)); if (!Array.isArray(l) || !l.length) break; const r = l.filter((x) => /NYSE|NASDAQ|AMEX/i.test(x.exchange || "") && x.symbol && x.delistedDate).map((x) => ({ symbol: x.symbol, d: x.delistedDate, name: x.companyName, kind: x.exchange })); await put("United States", r, "FMP, delisted companies"); us += r.length; await wait(300); } } catch (e) { log(`[leavers] US: ${String(e.message).replace(/apikey=\w+/, "")}`); }
    log(`[leavers] India ${out.length}, US ${us}, symbol changes ${ch}`); memo.clear();
  }
  const leftList = (market) => cached(`left:${market}`, 3600_000, async () => {
    const st = await data.get(), own = new Map(st.secs.filter((s) => s.country === market && s.assetClass === "Stock").map((s) => [s.symbol, s.id])), rows = await q("select symbol, d::text d, name, kind, source from tas_delisted where market = $1 order by d desc", [market]);
    return { rows: rows.map((r) => ({ ...r, id: own.get(r.symbol) || null })), changes: market === "India" ? await q("select old, new, d::text d, name from tas_symbol_change order by d desc limit 1500") : [] };
  });
  /** Lists we can go back in, and how far */
  const indexNames = () => cached("idxnames", 600_000, async () => {
    const ch = await q("select index_name, min(d)::text a, count(*)::int n from tas_index_change group by 1"), sn = await q("select index_name, min(d)::text a, max(d)::text z, count(*)::int n from tas_index_snapshot where index_name !~ '^file:' or index_name in (select index_name from tas_index_snapshot group by 1 having count(*) > 1) group by 1");
    return sn.map((s) => ({ name: s.index_name.replace(/^file:/, ""), key: s.index_name, from: ch.find((c) => c.index_name === s.index_name)?.a || s.a, to: s.z, changes: ch.find((c) => c.index_name === s.index_name)?.n || 0, snapshots: s.n })).sort((a, b) => b.changes - a.changes || a.name.localeCompare(b.name));
  });
  async function membersAt(name, d) {
    if (!/^\d{4}-\d\d-\d\d$/.test(d || "")) throw new HttpError(400, "date must be YYYY-MM-DD"); name = String(name).slice(0, 160);
    const [exact] = await q("select members, d::text d, source from tas_index_snapshot where index_name = $1 and d <= $2 order by d desc limit 1", [name, d]), ch = await q("select d::text d, added, added_name \"addedName\", removed, removed_name \"removedName\", reason from tas_index_change where index_name = $1 order by d desc, n desc", [name]);
    if (!ch.length) { if (!exact) throw new HttpError(404, "No list is kept for that date."); return { name, asked: d, asOf: exact.d, source: exact.source, how: "the list kept nearest before that date", rows: exact.members }; }
    const [now] = await q("select members, d::text d, source from tas_index_snapshot where index_name = $1 order by d desc limit 1", [name]); if (!now) throw new HttpError(404, "No list is kept for this index."); if (d < ch.at(-1).d) throw new HttpError(400, `The changes we hold go back to ${ch.at(-1).d}.`);
    const r = membersOn(now.members, ch, d); return { name, asked: d, asOf: d, source: now.source, how: `today's list with ${r.undone} later changes undone`, missed: r.missed, rows: r.list, changes: ch.filter((x) => x.d > d).slice(0, 400) };
  }

  // ---- what each kind of owner holds, by sector
  async function owners(from, to) {
    const ds = (await cached("shpd", 600_000, () => q("select d::text d, count(*)::int n from tas_shp_mix where instrument_id is not null and extract(month from d) in (3, 6, 9, 12) and d = (date_trunc('month', d) + interval '1 month - 1 day')::date group by 1 having count(*) > 300 order by 1"))).map((x) => x.d);
    if (ds.length < 2) return { dates: ds, sectors: [], companies: [], total: null }; const b = ds.includes(to) ? to : ds.at(-1), a = ds.includes(from) && from < b ? from : ds.filter((x) => x < b).at(-1); if (!a) throw new HttpError(400, "there is no earlier quarter");
    return cached(`own:${a}:${b}`, 3600_000, async () => {
      const rows = (await q("select distinct on (instrument_id, d) instrument_id id, d::text d, promoter, fpi, mf, ins, dom from tas_shp_mix where instrument_id is not null and d = any($1::date[]) order by instrument_id, d, at desc", [[a, b]])), secs = new Map(), caps = new Map(), all = (await data.get()).secById, ids = [...new Set(rows.map((r) => r.id))].filter((id) => all.get(id)?.capLocal > 0);
      const px = await q("select i.id, x.k::text d, p.close::float8 c, l.close::float8 now from unnest($1::uuid[]) i(id) cross join unnest($2::date[]) x(k) join lateral (select close from price_history h where h.instrument_id = i.id and h.date <= x.k and h.date > x.k - 15 order by date desc limit 1) p on true join lateral (select close from price_history h where h.instrument_id = i.id order by date desc limit 1) l on true", [ids, [a, b]]);
      for (const p of px) { const s = all.get(p.id); if (!caps.has(p.id)) caps.set(p.id, new Map()); caps.get(p.id).set(p.d, (s.capLocal * p.c) / p.now); secs.set(p.id, { sector: s.sector, name: s.name, symbol: s.symbol }); }
      return { dates: ds, from: a, to: b, ...sectorFlows(rows, caps, secs, a, b) };
    });
  }

  // ---- large US mutual funds
  let tick = null;
  async function funds(n = 4) {
    const due = new Map((await q("select symbol, px_at, hold_at from tas_us_fund")).map((r) => [r.symbol, r])), now = Date.now(), old = (t, days) => !t || now - new Date(t) > days * DAY;
    const px = FUND_LIST.filter((f) => old(due.get(f.symbol)?.px_at, 0.9)).slice(0, n), ho = FUND_LIST.filter((f) => due.get(f.symbol)?.px_at && old(due.get(f.symbol)?.hold_at, 25)).slice(0, 1);
    for (const f of px) { let r = null, note = null; try { r = yahooFund(await json(`https://query1.finance.yahoo.com/v8/finance/chart/${f.symbol}?period1=631152000&period2=9999999999&interval=1d&events=div`, { headers: { "user-agent": "Mozilla/5.0" } })); if (!r) note = "no usable prices"; } catch (e) { note = e.message; }
      await q("insert into tas_us_fund (symbol, cat, name, dates, px, nav, note, px_at) values ($1,$2,$3,$4::date[],$5::float8[],$6,$7,now()) on conflict (symbol) do update set cat = excluded.cat, name = coalesce(excluded.name, tas_us_fund.name), dates = coalesce(excluded.dates, tas_us_fund.dates), px = coalesce(excluded.px, tas_us_fund.px), nav = coalesce(excluded.nav, tas_us_fund.nav), note = excluded.note, px_at = now()", [f.symbol, f.cat, r?.name || null, r?.dates || null, r?.px || null, r?.nav ?? null, note]); await wait(pause); }
    for (const f of ho) { let h = null, err = null; try {
      if (!tick) { const j = JSON.parse(await text("https://www.sec.gov/files/company_tickers_mf.json", { headers: SEC })); const i = j.fields.indexOf("symbol"), s = j.fields.indexOf("seriesId"); tick = new Map(j.data.map((x) => [x[i], x[s]])); }
      const series = tick.get(f.symbol); if (!series) throw new Error("not in the SEC's fund list");
      const feed = await text(`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${series}&type=NPORT-P&dateb=&owner=include&count=10&output=atom`, { headers: SEC }), href = /<filing-href>([^<]+)<\/filing-href>/.exec(feed)?.[1]; if (!href) throw new Error("no holdings report found");
      await wait(400); h = readNport(await text(`${href.replace(/[^/]+$/, "")}primary_doc.xml`, { headers: SEC, ms: 120_000 })); if (!h) throw new Error("the report could not be read"); h.url = href.replace(/^http:/, "https:");
    } catch (e) { err = e.message; log(`[us-funds] ${f.symbol} holdings: ${e.message}`); }
      await q("update tas_us_fund set hold = coalesce($2::jsonb, hold), hold_note = $3, hold_at = now() - case when $3::text is null then interval '0' else interval '24 days' end where symbol = $1", [f.symbol, h ? JSON.stringify(h) : null, err]); }
    if (px.length || ho.length) memo.delete("funds"); return { prices: px.length, holdings: ho.length };
  }
  const fundList = () => cached("funds", 900_000, async () => (await q("select symbol, cat, name, dates::text[] dates, px, nav, hold->>'assets' assets, hold->>'date' hold_d, hold->>'n' n from tas_us_fund where px is not null")).map((r) => ({ symbol: r.symbol, cat: r.cat, name: r.name || r.symbol, nav: r.nav, date: r.dates.at(-1), since: r.dates[0], assets: r.assets ? +r.assets : null, holdDate: r.hold_d, holdings: r.n ? +r.n : null, ...fundReturns(r.dates, r.px) })));
  async function fund(sym) { const [r] = await q("select symbol, cat, name, dates::text[] dates, px, nav, hold, hold_note from tas_us_fund where symbol = $1", [String(sym).toUpperCase().slice(0, 8)]); if (!r?.px) throw new HttpError(404, "This fund is not in our list."); return r; }
  const holders = (word) => q("select f.symbol, f.name, f.cat, h->>'name' holding, (h->>'pct')::float8 pct, (f.hold->>'assets')::float8 * (h->>'pct')::float8 / 100 value, f.hold->>'date' d from tas_us_fund f, jsonb_array_elements(f.hold->'holdings') h where position(lower($1) in lower(h->>'name')) > 0 order by 6 desc nulls last limit 200", [String(word).trim().slice(0, 60)]);
  return { leavers, leftList, macro, macroAll, indexPages, indexNames, membersAt, owners, funds, fundList, fund, holders };
}
