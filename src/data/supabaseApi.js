// Data API over Supabase (anon key, read only). Market data comes from the
// heatmap dashboard's tables; computed analytics from this app's tas_* tables,
// which the batch engine (cli/run.mjs) fills.
import { prependHistory } from "../../engine/historyImport.js";
import { normalisePerf } from "../../engine/etfPerformance.js";
import { canonicalIndustryGroup } from "../../engine/reference/industryAliases.js";
import { etfType, ETF_TYPES } from "../../engine/etfType.js";
const ETF_TYPES_SET = new Set(ETF_TYPES);
import { CAP_UNRELIABLE_COUNTRIES } from "../../engine/geography.js";
import { dataClient } from "./dataClient.js";
import { rerateHistory } from "../../engine/glocom.js";
import { METHODOLOGY } from "../../engine/methodology.js";
import { applyCorporateActions, applyPriceRepairs, removeBadPrints, cutAtTickerReuse } from "../../engine/quality.js";
import { decodeEvents } from "../../engine/eventCodec.js";
import { SCREEN_KEYS } from "../../engine/screenRow.js";
import { runGet, runSet, runPurge } from "../lib/idbCache.js";

const PAGE = Number(import.meta.env.VITE_PAGE_ROWS) || 1000;

// Crypto is hidden for now (owner, 2026-11-20): see HIDE_CRYPTO in src/lib/features.js
import { HIDE_CRYPTO } from "../lib/features.js";
import { houseSymbol } from "../../engine/houseSymbol.js";
export function createSupabaseApi() {
  const sb = dataClient();

  // Pages are fetched in parallel (PostgREST caps a response at PAGE rows, so a 29k-row table is 29 requests).
  // The first page also returns the row count; the rest go out PAR at a time and are joined in order.
  const PAR = 8;
  let mfCache = null, extrasCache = null;
  let perfCache = null; // ETF performance, ~4,800 rows: one read per 30 minutes
  async function all(table, select, build = (q) => q, order = null) {
    const page = async (from, count) => {
      let q = sb.from(table).select(select, count ? { count: "exact" } : undefined).range(from, from + PAGE - 1);
      for (const o of order ? [].concat(order) : []) q = q.order(o, { ascending: true });
      q = build(q);
      const { data, error, count: n } = await q;
      if (error) throw new Error(`${table}: ${error.message}`);
      return { data: data || [], n };
    };
    const first = await withRetry(() => page(0, true));
    if (first.data.length < PAGE) return first.data;
    const pages = Math.ceil((first.n ?? first.data.length) / PAGE);
    const parts = new Array(pages); parts[0] = first.data;
    let next = 1;
    const worker = async () => { while (next < pages) { const i = next++; parts[i] = (await withRetry(() => page(i * PAGE))).data; } };
    await Promise.all(Array.from({ length: Math.min(PAR, pages - 1) }, worker));
    // a table that grew while loading: keep going serially until a short page
    let out = parts.flat();
    if (parts[pages - 1].length === PAGE) for (let from = pages * PAGE; ; from += PAGE) { const { data } = await withRetry(() => page(from)); out = out.concat(data); if (data.length < PAGE) break; }
    return out;
  }
  // The two big tables (about 30,000 rows with uuid ids) are read by id range, not by OFFSET: a page at offset 25,000 makes the database read and
  // throw away 25,000 wide rows first, and under load those pages hit the 3-second limit and the whole start failed. Every range is an index read.
  const HEX = Array.from({ length: 32 }, (_, i) => (i * 8).toString(16).padStart(2, "0"));
  async function allById(table, select) {
    const ranges = [[null, HEX[1]], ...HEX.slice(1).map((lo, i) => [lo, HEX[i + 2] || "g"]), ["g", null]]; // the last one: ids that are not uuids (h:...)
    const parts = new Array(ranges.length);
    let next = 0;
    const worker = async () => {
      while (next < ranges.length) {
        const i = next++, [lo, hi] = ranges[i], got = [];
        for (let after = null; ;) {
          const data = await withRetry(async () => {
            let q = sb.from(table).select(select).order("id", { ascending: true }).limit(PAGE);
            if (after != null) q = q.gt("id", after); else if (lo) q = q.gte("id", lo);
            if (hi) q = q.lt("id", hi);
            const { data: d, error } = await q;
            if (error) throw new Error(`${table}: ${error.message}`);
            return d || [];
          });
          got.push(...data);
          if (data.length < PAGE) break;
          after = data[data.length - 1].id;
        }
        parts[i] = got;
      }
    };
    await Promise.all(Array.from({ length: PAR }, worker));
    return parts.flat();
  }
  const one = async (q) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };

  // ---- caches --------------------------------------------------------------------
  // mem: every answer of this visit (and requests still in flight, so two pages asking for the
  //      same series share one request). Bounded; the oldest entry goes first.
  // run: results that only change when the engine finishes a new run are also kept in
  //      IndexedDB under that run's id, so the next visit does not download them again.
  const mem = new Map();
  const MEM_MAX = 400;
  let runPrefix = null;
  const cached = (key, loader, { persist = false } = {}) => {
    if (mem.has(key)) { const v = mem.get(key); mem.delete(key); mem.set(key, v); return v; }
    const p = (async () => {
      if (persist) {
        try {
          if (!runPrefix) { const info = await api.info(); runPrefix = `${info.run.runId}|${info.run.finished || ""}|`; runPurge(runPrefix); }
          const hit = await runGet(runPrefix + key);
          if (hit != null) return hit.v;
        } catch { /* fall through to the network */ }
      }
      const v = await loader();
      if (persist && runPrefix) runSet(runPrefix + key, { v });
      return v;
    })();
    mem.set(key, p);
    p.catch(() => mem.delete(key));
    if (mem.size > MEM_MAX) mem.delete(mem.keys().next().value);
    return p;
  };
  // transient network failures (a dropped connection, a 5xx from the edge) are retried twice
  const RETRY = /fetch|network|timeout|timed out|502|503|504|ECONN|terminated|try again/i;
  async function withRetry(fn) {
    for (let i = 0; ; i++) {
      try { return await fn(); }
      catch (e) { if (i >= 2 || !RETRY.test(String(e?.message))) throw e; await new Promise((r) => setTimeout(r, 400 * (i + 1) + Math.random() * 300)); }
    }
  }

  let secCache = null, infoCache = null;
  const secMap = async () => { if (!secCache) { const s = await api.securities(); secCache = new Map(s.map((x) => [x.id, x])); } return secCache; };

  const api = {
    async clearCache() { secCache = null; infoCache = null; mem.clear(); runPrefix = null; },
    async info() {
      if (infoCache) return infoCache;
      // the run list is light (no methodology / screen-key list: ~10 KB per run); only the run in use is read in full.
      // This request sits in front of everything else at startup.
      const runs = await one(sb.from("tas_calc_run").select("run_id,started,finished,mode,methodology_version,methodology_hash,status,error,writes:stats->writes").order("started", { ascending: false }).limit(20));
      const light = runs.find((r) => r.status === "ok");
      if (!light) throw new Error("No successful calculation run yet. Run the engine (npm run engine) against the database first.");
      const okRun = { ...light, ...(await one(sb.from("tas_calc_run").select("methodology,stats").eq("run_id", light.run_id).single())) };
      for (const r of runs) if (!r.stats) r.stats = r === light ? okRun.stats : { writes: r.writes };
      const toRun = (r) => ({ runId: r.run_id, started: r.started, finished: r.finished, mode: r.mode, methodologyVersion: r.methodology_version, methodologyHash: r.methodology_hash, status: r.status, stats: r.stats, error: r.error });
      infoCache = { mode: "supabase", run: toRun(okRun), runs: runs.map(toRun), methodology: okRun.methodology, asOf: okRun.stats?.dates?.to, screenKeys: okRun.stats?.screenKeys || SCREEN_KEYS };
      return infoCache;
    },
    async securities() {
      const rows = await allById("tas_security", "*");
      return rows.filter((r) => !HIDE_CRYPTO || r.asset_class !== "Crypto").map((r) => (CAP_UNRELIABLE_COUNTRIES.has(r.country) ? { ...r, cap_local: null, cap_currency: null, cap_usd: null, cap_usd_now: null, cap_segment: null } : r)).map((r) => ({
        id: r.id, symbol: r.universe === "house_indices" && String(r.id).startsWith("h:") ? houseSymbol(r.id.slice(2)) : r.symbol, name: r.name, universe: r.universe, exchange: r.exchange, isin: r.isin, country: r.country, region: r.region,
        classification: r.classification, geoAssigned: r.geo_assigned, currency: r.currency, currencyMajor: r.currency_major, currencyDivisor: r.currency_divisor,
        countryCurrency: r.country_currency, sector: r.sector,
        // ETF type in the industry-group slot (Equity / Fixed income / Commodity / ...), also for rows stored before the engine did it
        industryGroup: r.asset_class === "ETF" && !ETF_TYPES_SET.has(r.industry_group) ? etfType({ name: r.name, category: r.industry_group }).type : /finxray/.test(r.class_source || "") ? r.industry_group : canonicalIndustryGroup(r.industry_group), industry: r.industry, subIndustry: r.sub_industry ?? null, gicsSector: r.gics_sector ?? null, gicsIndustryGroup: r.gics_industry_group ?? null, wbSector: r.wb_sector ?? null, wbIndustry: r.wb_industry ?? null, wbAlso: r.wb_also ?? null, wbSource: r.wb_source ?? null, classSource: r.class_source,
        capLocal: r.cap_local, capCurrency: r.cap_currency, capUsd: r.cap_usd, capUsdNow: r.cap_usd_now, turnoverUsd: r.turnover_usd ?? null, capSegment: r.cap_segment, assetClass: r.asset_class || "Stock", active: r.active, dormant: !!r.dormant,
      }));
    },
    async screenRows() { return (await allById("tas_snapshot", "id,flat,rs_rank")).map((r) => ({ id: r.id, flat: r.flat, rsRank: r.rs_rank })); },
    // Full statements from the heatmap's `fundamentals` table (read-only, one stock at a time, cached).
    async fundamentals(id) {
      return one(sb.from("fundamentals").select("income_statement,income_statement_q,balance_sheet,balance_sheet_q,cash_flow,cash_flow_q,reported_currency,profile,updated_at").eq("instrument_id", id).maybeSingle());
    },
    async snapshot(id) {
      const r = await one(sb.from("tas_snapshot").select("id,snap,f,ww,glocom,rs_rank,score").eq("id", id).maybeSingle());
      return r ? { id: r.id, snap: r.snap, f: r.f, ww: r.ww, glocom: r.glocom, rsRank: r.rs_rank, score: r.score } : null;
    },
    async indexList() {
      const rows = await all("tas_index", "*", undefined, "index_key");
      return rows.map((r) => ({ key: r.index_key, family: r.family, ccy: r.ccy, currencyCode: r.currency_code, scopeKey: r.scope_key, name: r.name, level: r.level,
        scopeType: r.scope_type, scopeValue: r.scope_value, sector: r.sector, cap: r.cap, country: r.country, region: r.region, classification: r.classification,
        startDate: r.start_date, lastDate: r.last_date, lastLevel: r.last_level, nLast: r.n_last, capEstimated: r.cap_estimated }));
    },
    async indexSeries(key) {
      const rows = await one(sb.from("tas_index_values").select("year,dates,level,n,n_stale,cap_usd").eq("index_key", key).order("year"));
      if (!rows.length) return null;
      const out = { key, dates: [], level: [], n: [], nStale: [], cap: rows[0].cap_usd ? [] : null };
      for (const r of rows) { out.dates.push(...r.dates); out.level.push(...r.level); out.n.push(...r.n); out.nStale.push(...r.n_stale); if (out.cap) out.cap.push(...(r.cap_usd || [])); }
      return out;
    },
    async bars(id) {
      // a house index has no price rows: its level series stands in, as a close-only line
      if (String(id).startsWith("h:")) { const s = await api.indexSeries(String(id).slice(2)); const l = s ? s.level.map(Number) : []; return { time: s ? s.dates : [], open: l, high: l, low: l, close: l, volume: l.map(() => 0) }; }
      // one read for the whole chart (tas_bars); the four separate ones stay as the way back when it is slow or missing
      let rows, hist, rep, ca, got = null;
      try { got = await one(sb.rpc("tas_bars", { p_id: id })); } catch { /* the separate reads below */ }
      if (got?.bars?.d) { const x = got.bars; rows = x.d.map((date, i) => ({ date, open: x.o[i], high: x.h[i], low: x.l[i], close: x.c[i], volume: x.v[i] })); hist = got.older || []; rep = got.repairs || []; ca = got.actions || []; }
      else [rows, hist, rep, ca] = await Promise.all([
        all("price_history", "date,open,high,low,close,volume", (q) => q.eq("instrument_id", id).not("close", "is", null), "date"),
        all("tas_history_import", "date,open,high,low,close,volume", (q) => q.eq("instrument_id", id), "date").catch(() => []),
        one(sb.from("tas_price_repair").select("date,action,open,high,low,close,volume").eq("instrument_id", id).in("action", ["replace", "drop"])).catch(() => []),
        one(sb.from("tas_corporate_action").select("ex_date,factor,type,source").eq("instrument_id", id)),
      ]);
      const b = { time: [], open: [], high: [], low: [], close: [], volume: [] };
      for (const r of rows) {
        const c = +r.close; if (!(c > 0)) continue;
        b.time.push(r.date); b.close.push(c); b.open.push(r.open != null ? +r.open : c); b.high.push(r.high != null ? +r.high : c); b.low.push(r.low != null ? +r.low : c); b.volume.push(r.volume != null ? +r.volume : 0);
      }
      // older bars imported from files (tas_history_import) go in front of the stored series
      if (hist?.length) { const p = prependHistory(b, hist); b.time = p.time; b.open = p.open; b.high = p.high; b.low = p.low; b.close = p.close; b.volume = p.volume; }
      const fixed = applyPriceRepairs(b, rep || []).bars;
      b.time = fixed.time; b.open = fixed.open; b.high = fixed.high; b.low = fixed.low; b.close = fixed.close; b.volume = fixed.volume;
      const acts = ca.map((x) => ({ exDate: x.ex_date, factor: +x.factor, type: x.type, source: x.source }));
      const adj0 = acts.length ? applyCorporateActions(b, acts).bars : b;
      // the same bad-print filter the engine applies, so a chart never disagrees with the numbers
      const { bars: adj1, removed } = removeBadPrints(adj0);
      const { bars: adj, cut } = cutAtTickerReuse(adj1);
      const sec = (await secMap()).get(id);
      return { ...adj, currency: sec?.currency, adjustments: acts, badPrints: removed, tickerReuse: cut };
    },
    /** Identity of an instrument the nightly analysis has not picked up yet (listed since the last engine run). */
    async instrumentInfo(id) {
      try {
        const r = await one(sb.from("instruments").select("id,symbol,name,universe,exchange,currency,country,sector,industry").eq("id", id).maybeSingle());
        if (!r) return null;
        const us = String(r.universe || "").startsWith("us_");
        return { id: r.id, symbol: r.symbol, name: r.name, exchange: r.exchange, currency: r.currency || (us ? "USD" : undefined), country: r.country || (us ? "United States" : undefined), sector: r.sector || undefined, pending: true };
      } catch { return null; }
    },
    async fxSummary() {
      const rows = await one(sb.from("tas_fx").select("currency,source,estimated,stale_days,max_stale,estimated_days,latest,latest_date"));
      return rows.map((r) => ({ currency: r.currency, source: r.source, estimated: r.estimated, staleDays: r.stale_days, maxStale: r.max_stale, estimatedDays: r.estimated_days, latest: r.latest, latestDate: r.latest_date }));
    },
    /** Chart-only instruments the heatmap does not carry (tas_extra_series, cli/extraJob.mjs). */
    async extraList() {
      try { return (await all("tas_extra_series", "symbol,label,category,region,country,currency,source", undefined, "symbol")).map((r) => ({ ...r })); } catch { return []; }
    },
    /** The workbook index sets and what each holds (tas_index_set, cli/indexSetsJob.mjs). */
    async indexSets() {
      const base = "symbol,code,sheet,label,members,n_members,n_resolved,start_date,last_date,method,coverage,limitations,full_from,updated_at";
      try { return await all("tas_index_set", `${base},ww`); } catch { /* column not added yet */ }
      try { return await all("tas_index_set", base); } catch { return []; }
    },
    async extraSeries(symbol) { const r = await one(sb.from("tas_extra_series").select("dates,close,currency,label").eq("symbol", symbol).maybeSingle()); return r; },
    async fxSeries(ccy) { const r = await one(sb.from("tas_fx").select("dates,rate,stale").eq("currency", ccy).maybeSingle()); return r; },
    async wwGroups() { return (await all("tas_ww", "parent_key,parent_type,child_type", undefined, ["parent_key", "child_type"])).map((r) => ({ parentKey: r.parent_key, parentType: r.parent_type, childType: r.child_type })); },
    async ww(parentKey, childType) {
      const r = await one(sb.from("tas_ww").select("*").eq("parent_key", parentKey).eq("child_type", childType).maybeSingle());
      return r ? { parentKey: r.parent_key, parentType: r.parent_type, childType: r.child_type, dates: r.dates, latestFlags: r.latest_flags, children: r.children, gaps: r.gaps || [] } : null;
    },
    async membership(country, date) {
      let q = sb.from("tas_membership").select("*").eq("country", country).eq("is_latest", false).order("rebalance_date", { ascending: false }).limit(1);
      if (date) q = q.lte("rebalance_date", date);
      const r = (await one(q))[0];
      return r ? { country: r.country, date: r.rebalance_date, latest: r.is_latest, members: r.members } : null;
    },
    async membershipDates(country) { return (await one(sb.from("tas_membership").select("rebalance_date").eq("country", country).eq("is_latest", false).order("rebalance_date"))).map((r) => r.rebalance_date); },
    async breadthKeys() { return (await all("tas_breadth", "scope_key,light", undefined, "scope_key")).map((r) => ({ key: r.scope_key, light: r.light })); },
    async breadth(key) { const r = await one(sb.from("tas_breadth").select("data").eq("scope_key", key).maybeSingle()); return r?.data || null; },
    async rotationScopes() { return (await all("tas_rotation", "scope_key")).map((r) => r.scope_key); },
    async etiRows() { return all("tas_eti_characteristic", "company_id,characteristic,framework,isin,nse_symbol,bse_code,company_name,instrument_id,as_of,meets,value,note,method_version,synced_at", undefined, "company_id"); },
    async etfAum() {
      const [us, ind] = await Promise.all([all("tas_etf_info", "symbol,universe,aum:info->aum", undefined, "symbol").catch(() => []), all("tas_etf_aum", "symbol,aum_cr,aum_usd,period").catch(() => [])]);
      return { other: us.filter((r) => r.universe !== "india_etfs"), india: ind };
    },
    // India mutual funds (AMFI): growth plans and ETFs in full, payout plans only for the asset totals; one fund's NAV history with its unit splits
    async mfSchemes() {
      if (mfCache && Date.now() - mfCache.at < 30 * 60_000) return mfCache.p;
      const since = new Date(Date.now() - 21 * 86400_000).toISOString().slice(0, 10), base = "code,amc,typ,cat,name,fund,plan,opt,nav_date,aum_cr,aum_period";
      const p = Promise.all([
        all("tas_mf_scheme", `${base},is_etf,isin,nav,launch,min_amt,fund_aum_cr,ter,ter_date,r1d,r1w,r1m,r3m,r6m,r1y,r2y,r3y,r5y,r7y,r10y,r_all,vol1y,dd1y,first_date`, (q) => q.in("opt", ["Growth", "ETF"]).gte("nav_date", since), "code"),
        all("tas_mf_scheme", base, (q) => q.in("opt", ["Payout", "Other"]).gte("nav_date", since), "code"),
      ]).then(([a, b]) => [...a, ...b]).catch((e) => { mfCache = null; throw e; });
      mfCache = { at: Date.now(), p };
      return p;
    },
    // closes from about ten days before `from` for many stocks at once (forward tracking of a screen): Map id -> {time, close}
    async closesSince(ids, from) {
      const since = new Date(Date.parse(from) - 10 * 86400_000).toISOString().slice(0, 10), parts = [], out = new Map();
      const real = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
      for (let i = 0; i < real.length; i += 40) parts.push(all("price_history", "instrument_id,date,close", (q) => q.in("instrument_id", real.slice(i, i + 40)).gte("date", since).not("close", "is", null).order("instrument_id"), "date"));
      for (const rows of await Promise.all(parts)) for (const r of rows) { if (!(+r.close > 0)) continue; if (!out.has(r.instrument_id)) out.set(r.instrument_id, { time: [], close: [] }); const b = out.get(r.instrument_id); b.time.push(r.date); b.close.push(+r.close); }
      return out;
    },
    // Indian company filings and bulk / block deals (NSE public files)
    async filings({ since, cats = null, ids = null, limit = 6000 }) {
      const get = (build) => all("tas_filing", "id,at,symbol,name,instrument_id,board,topic,cat,text,url,ai_line", (q) => { let x = q.gte("at", since); if (cats) x = x.in("cat", cats); return build(x); }, "id");
      if (!ids) return (await get((q) => q)).slice(-limit);
      const parts = []; for (let i = 0; i < ids.length; i += 100) parts.push(get((q) => q.in("instrument_id", ids.slice(i, i + 100))));
      return (await Promise.all(parts)).flat();
    },
    async revenueMix(ids) { const out = []; for (let i = 0; i < ids.length; i += 200) out.push(...await all("tas_revenue_mix", "instrument_id,symbol,geo_date,geo", (q) => q.in("instrument_id", ids.slice(i, i + 200)), "instrument_id")); return out; },
    async etfCountries(symbols) { return symbols.length ? all("tas_etf_info", "symbol,countries", (q) => q.in("symbol", symbols.slice(0, 200)), "symbol") : []; },
    async insider(since, id = null) { return all("tas_insider", "id,symbol,instrument_id,name,at,from_d,to_d,cat,side,mode,qty,value,before_pct,after_pct,url", (q) => { const x = q.gte("at", since); return id ? x.eq("instrument_id", id) : x; }, "id"); },
    async sast(since, id = null) { return all("tas_sast", "id,symbol,instrument_id,name,at,acquirer,promoter,side,mode,moved_pct,after_pct,url", (q) => { const x = q.gte("at", since); return id ? x.eq("instrument_id", id) : x; }, "id"); },
    async macroPoints() { return all("tas_macro_point", "k,d,v", undefined, ["k", "d"]); },
    async fiiDii() { return all("tas_fii_dii", "d,who,buy,sell,net", undefined, ["d", "who"]); },
    async ipos() { return all("tas_ipo", "symbol,start_d,end_d,name,board,issue_type,price,size,status,listing_d,issue_price,times", undefined, ["start_d", "symbol"]); },
    async deals(since) { return all("tas_deal", "id,d,kind,symbol,name,client,side,qty,price,value_cr,instrument_id", (q) => q.gte("d", since), "id"); },
    // shareholders above 1% from the quarterly filings (tas_holder): what changed since the filing before, and every line of a company or of names
    async holderChanges() { return (await one(sb.rpc("tas_holder_changes", { p_min: 0.25 }))) || { rows: [], companies: 0, waiting: 0 }; },
    async holders({ id = null, names = null }) { return (await one(sb.rpc("tas_holders", { p_instrument: id, p_names: names }))) || []; },
    // facts joined to the screen rows after the nightly run (delivery, promoter pledge, latest result): engine/rowExtras.js
    async rowExtras() {
      if (extrasCache && Date.now() - extrasCache.at < 15 * 60_000) return extrasCache.p;
      const p = one(sb.rpc("tas_row_extras")).catch((e) => { extrasCache = null; throw e; });
      extrasCache = { at: Date.now(), p };
      return p;
    },
    // India quarterly results as filed with NSE, each with the same quarter a year ago and the quarter before (engine/results.js)
    async results({ since = null, id = null }) { return (await one(sb.rpc("tas_results_since", { p_since: since || "2000-01-01", p_instrument: id }))) || []; },
    async resultsExpected() { return (await one(sb.rpc("tas_results_expected"))) || []; },
    // board meetings ahead and corporate actions, NSE
    async exchangeEvents({ kind = null, from = null, to = null, id = null, cats = null }) {
      return all("tas_event", "id,kind,d,symbol,name,isin,instrument_id,cat,text,url,at", (q) => { let x = q; if (kind) x = x.eq("kind", kind); if (from) x = x.gte("d", from); if (to) x = x.lte("d", to); if (id) x = x.eq("instrument_id", id); if (cats) x = x.in("cat", cats); return x; }, "id");
    },
    async promoterAll(since) { return all("tas_promoter", "symbol,name,instrument_id,d,promoter", (q) => q.gte("d", since), ["symbol", "d"]); },
    async promoterTrend(id) {
      const [holding, pledge] = await Promise.all([all("tas_promoter", "d,promoter,public_pct", (q) => q.eq("instrument_id", id), "d"), all("tas_pledge", "seen,d,pct_promoter,pct_total", (q) => q.eq("instrument_id", id), "seen")]);
      return { holding, pledge };
    },
    async mfNav(code) {
      const [nav, splits] = await Promise.all([all("tas_mf_nav", "d,nav", (q) => q.eq("code", code), "d"), all("tas_mf_split", "d,factor", (q) => q.eq("code", code), "d")]);
      return { nav, splits };
    },
    // Market Macro Analytics: month-end breadth and index closes (tas_macro_breadth / tas_macro_index, built by pg_cron)
    async macroBreadth(market) {
      const [breadth, index] = await Promise.all([
        all("tas_macro_breadth", "month,as_of,threshold,cap_ccy,n200,a200,n50,a50", (q) => q.eq("market", market), ["month", "threshold"]),
        all("tas_macro_index", "symbol,name,month,as_of,close", (q) => q.eq("market", market), ["symbol", "month"]),
      ]);
      return { breadth, index };
    },
    // ETF fund performance from the heatmap's etf_performance (read-only; price returns, no dividends)
    async etfPerformance() {
      if (perfCache && Date.now() - perfCache.at < 30 * 60_000) return perfCache.p;
      const p = all("etf_performance", "*", (q) => q, "instrument_id").then((rows) => rows.map(normalisePerf).filter(Boolean)).catch(() => { perfCache = null; return []; });
      perfCache = { at: Date.now(), p };
      return p;
    },
    // Stock page "key figures": NSE / BSE delivery (last 20 sessions) and the face value per share (India only; heatmap tables, read-only).
    async stockExtras(sec) {
      if (!sec || sec.country !== "India") return null;
      const [dl, fv] = await Promise.all([
        one(sb.from("india_delivery_daily").select("date,traded_qty,delivery_qty,delivery_pct,bse_traded_qty,bse_delivery_qty").eq("instrument_id", sec.id).order("date", { ascending: false }).limit(20)).catch(() => []),
        sec.isin ? one(sb.from("tas_face_value").select("face_value,series").eq("isin", sec.isin).limit(3)).catch(() => []) : Promise.resolve([]),
      ]);
      return { delivery: dl || [], faceValue: (fv || []).find((r) => r.face_value != null)?.face_value ?? null };
    },
    async etfInfo(symbol) { try { return await one(sb.from("tas_etf_info").select("symbol,asset_class,info,holdings,sectors,countries,source,status,updated_at").eq("symbol", symbol).maybeSingle()); } catch { return null; } },
    async etiFor(instrumentId) { return one(sb.from("tas_eti_characteristic").select("company_id,characteristic,company_name,nse_symbol,isin,instrument_id,as_of,meets,value,note,method_version").eq("instrument_id", instrumentId)); },
    async etiChanges(limit = 300) { return one(sb.from("tas_eti_change").select("id,company_id,instrument_id,characteristic,from_meets,to_meets,as_of,at").order("at", { ascending: false }).limit(limit)); },
    async glocomScopes() { return (await all("tas_glocom_group", "scope_key")).map((r) => r.scope_key); },
    async glocomGroups(key) { const r = await one(sb.from("tas_glocom_group").select("data").eq("scope_key", key).maybeSingle()); return rerateHistory(r?.data || null, METHODOLOGY.glocom.minGroupStocks); },
    async rotation(key) { const r = await one(sb.from("tas_rotation").select("sectors").eq("scope_key", key).maybeSingle()); return r?.sectors || null; },
    // the label and its inputs only: the stored daily history (9 MB in all) is not read by any page
    async regimes() {
      const rows = await all("tas_regime", "index_key,name:data->>name,label:data->>label,asOf:data->>asOf,er:data->er,volPctile:data->volPctile,volNow:data->volNow,direction:data->direction", undefined, "index_key");
      return Object.fromEntries(rows.map(({ index_key: k, ...v }) => [k, v]));
    },
    async ewcw() {
      return (await all("tas_ewcw", "*", undefined, "pair_key")).map((r) => ({ pairKey: r.pair_key, scopeKey: r.scope_key, ccy: r.ccy, name: r.name, level: r.level, asOf: r.as_of, ratio: r.ratio, chg: r.chg, aboveTrend: r.above_trend, label: r.label }));
    },
    async events(id) { const r = await one(sb.from("tas_events").select("events").eq("id", id).maybeSingle()); return decodeEvents(r?.events); },
    async eventsMany(ids) {
      const o = {};
      for (let i = 0; i < ids.length; i += 100) {
        const rows = await one(sb.from("tas_events").select("id,events").in("id", ids.slice(i, i + 100)));
        for (const r of rows) o[r.id] = decodeEvents(r.events);
      }
      return o;
    },
    async backtestSummary() {
      return (await all("tas_backtest", "*", undefined, ["type", "scope", "horizon"])).map((r) => ({ type: r.type, scope: r.scope, horizon: r.horizon, n: r.n, mean: r.mean, median: r.median, hitRate: r.hit_rate, excessMean: r.excess_mean, excessHitRate: r.excess_hit_rate, mfe: r.mfe, mae: r.mae }));
    },
    async issues() {
      const info = await api.info();
      return (await all("tas_data_issue", "*", (q) => q.eq("run_id", info.run.runId), "id")).map((r) => ({ id: r.instrument_id, symbol: r.symbol, country: r.country, severity: r.severity, rule: r.rule, detail: r.detail }));
    },
    async revisions(key) {
      // per index: newest revised DATES first, on the (index_key, date) index; ordering 73M rows by revised_at timed out (2026-12-03)
      let q = sb.from("tas_index_revision").select("*").limit(500);
      q = key ? q.eq("index_key", key).order("date", { ascending: false }) : q.order("id", { ascending: false });
      return (await one(q)).map((r) => ({ indexKey: r.index_key, date: r.date, oldLevel: r.old_level, newLevel: r.new_level, runId: r.run_id, revisedAt: r.revised_at }));
    },
    async corporateActions() { return (await all("tas_corporate_action", "*")).map((r) => ({ instrumentId: r.instrument_id, exDate: r.ex_date, factor: +r.factor, type: r.type, source: r.source })); },
  };
  // Wrap the read methods in the caches above. Answers are shared between callers, so pages
  // must treat them as read-only (they already do: every page copies before changing anything).
  const PERSIST = ["indexSeries", "breadth", "rotation", "glocomGroups", "ww", "ewcw", "backtestSummary", "breadthKeys", "rotationScopes", "fxSeries"];
  const MEMORY = ["glocomScopes", "wwGroups", "fundamentals", "extraList", "indexSets", "extraSeries", "snapshot", "bars", "events", "etiRows", "membership", "membershipDates", "fxSummary", "corporateActions", "issues"];
  for (const name of [...PERSIST, ...MEMORY]) {
    const fn = api[name], persist = PERSIST.includes(name);
    api[name] = (...args) => cached(`${name}:${JSON.stringify(args)}`, () => withRetry(() => fn(...args)), { persist });
  }
  return api;
}
