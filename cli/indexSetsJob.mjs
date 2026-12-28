// Builds the workbook index sets (engine/indexSets.js) into tas_extra_series (the chart series, symbol GQSET:<code>) and
// tas_index_set (what each set holds and what is missing). Run by runExtra after the USD index copies exist.
// Reads: tas_extra_series, price_history + instruments (ETFs), tas_index_series (house indices). Writes only tas_* tables.
import { buildIndexSets, spliceBack, repairLevelBreaks, coverageOf, limitationsOf } from "../engine/indexSets.js";
import { indexSetDefs, CAP_COUNTRY, LEAF, LONG_HISTORY, LONG_PROXY, longKey, longFxKey, etfOldKey } from "../engine/reference/indexSets.js";
import { refresh, save, toUsd } from "./fmpBars.mjs";

export const METHOD = "Composite in USD, base 100, rebalanced on the first session of each month (weights drift in between). Weights are market-cap weights (ETF sets: each fund's AUM; exchange sets: the member country's total market cap) with constant shares: a member's size on a past date is today's size scaled by its price then against its price now (no size history is held); a set with any member that has no size stays equal-weighted (the page says which). The set starts on the first day any member has data (as far back as 1990 where the data exists) and each member joins at the next rebalance after it has a return, so early years rest on fewer members (the page says how many). Older bars of a member come from the exchange / FMP history, scaled to match the app's own series on the day they meet. Price returns only. Missing members are listed on the Index sets page, never filled in.";

/** Fetches the long histories the sets need into tas_xasset_bars under their own names (never over the series the app shows). */
export async function backfillLong(pool, { fmpKey, fetchImpl = fetch, log = console.log, pause = 120 } = {}) {
  if (!fmpKey) { log("[sets] FMP_API_KEY not set: long history not extended"); return; }
  const wait = () => new Promise((r) => setTimeout(r, pause));
  const tryRefresh = async (label, fn) => { try { await fn(); } catch (e) { log(`[sets] long history ${label}: ${e.message}`); } await wait(); };
  const etfs = new Set();
  const defs = indexSetDefs(), setCodes = new Set(defs.filter((d) => d.sheet === "etf").map((d) => d.code));
  for (const d of defs) if (d.sheet === "etf") for (const m of d.members) if (!setCodes.has(m)) etfs.add(m);
  for (const list of Object.values(LEAF)) for (const c of list) if (c.via === "etf") etfs.add(c.sym);
  for (const sym of etfs) await tryRefresh(sym, () => refresh(pool, sym, fmpKey, fetchImpl, { as: etfOldKey(sym), field: "close" }));
  const ccys = new Set();
  for (const [sym, spec] of Object.entries(LONG_HISTORY)) { ccys.add(spec.ccy); await tryRefresh(spec.local, () => refresh(pool, spec.local, fmpKey, fetchImpl, { as: longKey(sym) })); }
  for (const [sym, spec] of Object.entries(LONG_PROXY)) await tryRefresh(spec.local, () => refresh(pool, spec.local, fmpKey, fetchImpl, { as: longKey(sym), field: "close" }));
  for (const c of ccys) {
    if (c === "USD") continue;
    const key = longFxKey(c);
    // FMP quotes most currencies as xxxUSD and some as USDxxx; the direct pair is tried first, an empty answer means try the other way round
    await tryRefresh(`${c}USD`, async () => {
      const n = await refresh(pool, `${c}USD`, fmpKey, fetchImpl, { as: key, field: "close" });
      if (!n) await refresh(pool, `USD${c}`, fmpKey, fetchImpl, { as: key, field: "close", invert: true });
    });
  }
  await tryRefresh("FRED FX", () => backfillFred(pool, ccys, { fetchImpl, log }));
  log(`[sets] long history refreshed: ${etfs.size} ETFs, ${Object.keys(LONG_HISTORY).length} indices, ${ccys.size} currencies`);
}

/** Federal Reserve H.10 daily rates (via FRED, no key): local units per USD. FMP's currency history only starts 2001-2004 for these, so they supply the earlier years. */
export const FRED_FX = { HKD: "DEXHKUS", INR: "DEXINUS", KRW: "DEXKOUS", MYR: "DEXMAUS", SGD: "DEXSIUS", THB: "DEXTHUS", TWD: "DEXTAUS", ZAR: "DEXSFUS", BRL: "DEXBZUS", MXN: "DEXMXUS", CNY: "DEXCHUS", SEK: "DEXSDUS", DKK: "DEXDNUS" };
export const fredFxKey = (ccy) => `LONGFXFRED:${ccy}`;
export async function backfillFred(pool, ccys, { fetchImpl = fetch, log = console.log } = {}) {
  for (const [ccy, id] of Object.entries(FRED_FX)) {
    if (!ccys.has(ccy)) continue;
    try {
      const r = await fetchImpl(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=1990-01-01`, { signal: AbortSignal.timeout(60_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const rows = (await r.text()).split(/\r?\n/).slice(1).map((l) => l.split(",")).filter((a) => /^\d{4}-\d\d-\d\d$/.test(a[0]) && +a[1] > 0)
        .map((a) => ({ symbol: fredFxKey(ccy), date: a[0], close: 1 / +a[1] }));
      if (rows.length) await save(pool, rows);
      log(`[sets] FRED ${id}: ${rows.length} days`);
    } catch (e) { log(`[sets] FRED ${id}: ${e.message}`); }
  }
}

export async function runIndexSets(pool, { log = console.log, fmpKey = process.env.FMP_API_KEY, fetchImpl = fetch } = {}) {
  try { await backfillLong(pool, { fmpKey, fetchImpl, log }); } catch (e) { log(`[sets] long history skipped: ${e.message}`); }
  const bars = async (key) => {
    const { rows } = await pool.query(`select date::text d, close from tas_xasset_bars where symbol = $1 and close > 0 order by date`, [key]);
    return rows.length ? { dates: rows.map((r) => r.d), close: rows.map((r) => +r.close) } : null;
  };
  const fxCache = new Map();
  const fxMap = async (ccy) => {
    if (!fxCache.has(ccy)) { const fmp = await bars(longFxKey(ccy)), fred = await bars(fredFxKey(ccy));
      const b = fmp && fred ? spliceBack(fmp, fred) : (fmp || fred); fxCache.set(ccy, new Map(b ? b.dates.map((d, i) => [d, b.close[i]]) : [])); }
    return fxCache.get(ccy);
  };
  /** Older bars in front of what the app holds; the app's own bars stay as they are. */
  const extend = async (primary, older, symbol) => {
    if (!older) return primary;
    const rb = repairLevelBreaks(older.dates, older.close);
    if (rb.fixed.length) log(`[sets] ${symbol}: scale break(s) repaired in the older history: ${rb.fixed.map((f) => `${f.date} x${f.factor.toFixed(1)}`).join(", ")}`);
    older = { dates: older.dates, close: rb.close };
    const r = spliceBack(primary, older);
    if (!primary) return r.dates.length >= 2 ? { dates: r.dates, close: r.close, symbol, extended: r.from } : null;
    return r.from ? { dates: r.dates, close: r.close, symbol: primary.symbol, extended: r.from } : primary;
  };
  const longUsd = async (sym) => {
    const spec = LONG_HISTORY[sym]; if (!spec) return null;
    const local = await bars(longKey(sym)); if (!local) return null;
    if (spec.ccy === "USD") return local;
    const u = toUsd(local.dates, local.close, await fxMap(spec.ccy));
    return u.dates.length >= 2 ? u : null;
  };
  const num = (a) => (a || []).map(Number);
  const load = async (c) => {
    try {
      if (c.via === "x") {
        const { rows } = await pool.query(`select dates::text[] d, close c from tas_extra_series where symbol = $1`, [c.sym]);
        const prim = rows[0] ? { dates: rows[0].d, close: num(rows[0].c), symbol: c.sym } : null;
        return await extend(prim, await longUsd(c.sym), c.sym);
      }
      if (c.via === "etf") {
        const { rows } = await pool.query(`select array_agg(p.date::text order by p.date) d, array_agg(p.close order by p.date) c from price_history p
          join instruments i on i.id = p.instrument_id where i.symbol = $1 and i.is_active and p.close > 0
          and i.universe in ('us_etfs','currency_etf','commodities') group by i.id order by count(*) desc limit 1`, [c.sym]);
        const prim = rows[0] ? { dates: rows[0].d, close: num(rows[0].c), symbol: `etf:${c.sym}` } : null;
        return await extend(prim, await bars(etfOldKey(c.sym)), `etf:${c.sym}`);
      }
      if (c.via === "house") {
        const { rows } = await pool.query(`select date::text d, level from tas_index_series($1)`, [c.sym]);
        const prim = rows.length ? { dates: rows.map((r) => r.d), close: rows.map((r) => +r.level), symbol: `house:${c.sym}` } : null;
        return await extend(prim, LONG_PROXY[`house:${c.sym}`] ? await bars(longKey(`house:${c.sym}`)) : null, `house:${c.sym}`);
      }
    } catch (e) { log(`[sets] ${c.via}:${c.sym}: ${e.message}`); }
    return null;
  };
  // sizes for the size-weighted sets: ETF sheet = the fund's AUM today; exchange sheet = the member's country total market cap today;
  // the house US indices = their own cap. Missing = no size, and the set stays equal-weighted.
  const aum = new Map(), ccap = new Map(), hcap = new Map();
  try {
    for (const r of (await pool.query(`select symbol, max((info->>'aum')::numeric) a from tas_etf_info where info->>'aum' is not null and universe in ('us_etfs','global_etfs') group by symbol`)).rows) aum.set(r.symbol, +r.a);
    for (const r of (await pool.query(`select country, sum(cap_usd_now) c from tas_security where active and asset_class = 'Stock' and cap_usd_now > 0 group by country`)).rows) ccap.set(r.country, +r.c);
    for (const r of (await pool.query(`select index_key, cap_usd[array_upper(cap_usd, 1)] cap from tas_index_values join (select index_key, max(year) as year from tas_index_values where cap_usd is not null group by 1) m using (index_key, year)`)).rows) { if (r.cap > 0) hcap.set(r.index_key, +r.cap); };
  } catch (e) { log(`[sets] sizes not loaded, sets stay equal-weighted: ${e.message}`); }
  const sizeOf = async (def, c) => {
    if (def.sheet === "etf") return aum.get(c.code) || null;
    const cand = c.candidates?.[0];
    if (cand?.via === "house") return hcap.get(cand.sym) || null;
    return ccap.get(CAP_COUNTRY[c.code]) || null;
  };
  const built = await buildIndexSets(load, sizeOf);
  let n = 0;
  for (const b of built) {
    const { def, series, members, ww } = b;
    const resolved = members.filter((m) => m.status === "ok" || m.status === "proxy").length;
    const note = members.some((m) => m.status === "proxy") ? " Some members are stand-ins (shown as proxy)." : "";
    const meta = `${def.members.length} workbook members, ${resolved} resolved.`;
    const cov = coverageOf(series, resolved);
    const limits = limitationsOf(members, series, cov);
    await pool.query(`insert into tas_index_set (symbol, code, sheet, label, members, n_members, n_resolved, start_date, last_date, method, coverage, limitations, full_from, ww, updated_at)
      values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11::jsonb,$12::text[],$13,$14::jsonb,now())
      on conflict (symbol) do update set code = excluded.code, sheet = excluded.sheet, label = excluded.label, members = excluded.members,
        n_members = excluded.n_members, n_resolved = excluded.n_resolved, start_date = excluded.start_date, last_date = excluded.last_date, method = excluded.method, coverage = excluded.coverage, limitations = excluded.limitations, full_from = excluded.full_from, ww = excluded.ww, updated_at = now()`,
    [def.symbol, def.code, def.sheet, def.label, JSON.stringify(members), def.members.length, resolved, series?.dates[0] || null, series?.dates.at(-1) || null, METHOD, JSON.stringify(cov), limits, cov.fullFrom, ww ? JSON.stringify(ww) : null]);
    if (!series) { log(`[sets] ${def.code}: no data`); continue; }
    await pool.query(`insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at)
      values ($1,$2,'Index','Global',null,'USD',$3,$4::date[],$5,now())
      on conflict (symbol) do update set label = excluded.label, category = excluded.category, region = excluded.region, country = excluded.country,
        currency = excluded.currency, source = excluded.source, dates = excluded.dates, close = excluded.close, updated_at = now()`,
    [def.symbol, def.label, `GQ index set from the workbook "${def.sheet === "etf" ? "US ETF Indices" : "Exchange Major Indices"}": ${meta}${note} ${ww?.weighting === "cap" ? "Market-cap weighted (constant shares)" : "Equal-weighted (a member has no size)"}, USD`, series.dates, series.close]);
    n++;
  }
  // a set renamed in the workbook (item 21a: GQ prefix on every set) leaves its old symbol behind: remove what this run no longer produces
  try {
    const keep = built.map((b) => b.def.symbol);
    const a = await pool.query(`delete from tas_index_set where symbol like 'GQSET:%' and symbol <> all($1::text[])`, [keep]);
    const c = await pool.query(`delete from tas_extra_series where symbol like 'GQSET:%' and symbol <> all($1::text[])`, [keep]);
    if (a.rowCount || c.rowCount) log(`[sets] removed ${a.rowCount} old set rows and ${c.rowCount} old series (renamed sets)`);
  } catch (e) { log(`[sets] old-set cleanup: ${e.message}`); }
  log(`[sets] wrote ${n} index sets`);
  return n;
}
