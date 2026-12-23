// RSGloLoc V1, the three Sectors & Stocks strategies: reads the dividend-adjusted daily prices of tas_rsgl_px (filled by pg_cron) and the weekly
// sector history (tas_glocom_weekly), runs engine/rsGloLoc.js and stores the result in tas_rsgl_result. Runs only when an input has changed.
import { RSGL_STRATEGIES, RSGL_VERSION, MARKET_REF, layer2Report } from "../engine/rsGloLoc.js";
import { RSGL_UNIVERSES } from "../engine/reference/rsglUniverses.js";

/** Companies whose ticker changed after the lists were made: the list keeps its name, the prices come from the new one. */
export const RENAMED = { FI: "FISV", MMC: "MRSH", "LTIM.NS": "LTM.NS", "TATAMOTORS.NS": "TMPV.NS" };

/** Two India stocks have no usable adjusted series at the provider (GUJGASLTD, JBCHEPHARM in Sir's note): our own bars, splits and bonuses only. */
async function ownBars(pool, tickers) {
  const out = [];
  for (const t of tickers.filter((x) => x.endsWith(".NS"))) {
    const { rows } = await pool.query(`select array_agg(p.date::text order by p.date) d, array_agg(p.close::float8 order by p.date) c, array_agg(p.volume::float8 order by p.date) v
      from price_history p join instruments i on i.id = p.instrument_id where i.universe = 'india_stocks' and i.is_active and i.symbol = $1 and p.date >= '2008-01-01'`, [t.slice(0, -3)]);
    if (rows[0]?.d?.length) out.push({ ticker: t, d: rows[0].d, adj: rows[0].c, close: rows[0].c, vol: rows[0].v });
  }
  return out;
}

/** rows = [{ticker, d, adj, close, vol}] -> one table on the union of the dates. */
export function dailyTable(rows) {
  const dates = [...new Set(rows.flatMap((r) => r.d))].sort(), at = new Map(dates.map((d, i) => [d, i])), daily = { dates, close: {}, unadj: {}, volume: {} };
  for (const r of rows) {
    const c = new Array(dates.length).fill(null), u = new Array(dates.length).fill(null), v = new Array(dates.length).fill(null);
    r.d.forEach((d, k) => { const i = at.get(d), ok = r.adj[k] > 0; c[i] = ok ? r.adj[k] : null; u[i] = r.close[k] > 0 ? r.close[k] : null; v[i] = r.vol[k]; });
    daily.close[r.ticker] = c; daily.unadj[r.ticker] = u; daily.volume[r.ticker] = v;
  }
  return daily;
}

export async function runRsgl(pool, history, { log = console.log, only = null, force = false } = {}) {
  const { rows: [busy] } = await pool.query(`select count(*) filter (where status in ('due', 'asked'))::int n, count(*) filter (where status = 'ok')::int ok, max(fetched_at)::text f from tas_rsgl_px`);
  if (busy.n || !busy.ok) return { skipped: "prices are still loading" };
  const done = [];
  for (const st of RSGL_STRATEGIES.filter((x) => x.layer === 2 && (!only || x.key === only))) {
    const lists = RSGL_UNIVERSES[st.universe], scope = RSGL_STRATEGIES.find((x) => x.key === st.universe).scope;
    const { rows: g } = await pool.query(`select run_id from tas_glocom_weekly where scope_key = $1`, [scope]);
    if (!g.length) continue;
    const version = `${RSGL_VERSION}|${g[0].run_id}|${busy.f}`;
    const { rows: old } = await pool.query(`select version from tas_rsgl_result where key = $1`, [st.key]);
    if (!force && old[0]?.version === version) continue;
    const want = [...new Set([...Object.values(lists).flat(), MARKET_REF[st.universe]])];
    const { rows } = await pool.query(`select ticker, dates::text[] d, adj, close, vol from tas_rsgl_px where ticker = any($1) and status = 'ok' and bars > 30`, [[...want, ...want.map((t) => RENAMED[t]).filter(Boolean)]]);
    const direct = new Set(rows.map((r) => r.ticker)), oldOf = Object.fromEntries(Object.entries(RENAMED).map(([a, b]) => [b, a]));
    for (const r of rows) if (oldOf[r.ticker] && !want.includes(r.ticker) && !direct.has(oldOf[r.ticker])) r.ticker = oldOf[r.ticker];
    const have = new Set(rows.map((r) => r.ticker)), own = await ownBars(pool, want.filter((t) => !have.has(t)));
    const { report, book } = layer2Report(await history(scope), dailyTable([...rows, ...own]), lists, st);
    report.ownPrices = own.map((r) => r.ticker);
    await pool.query(`insert into tas_rsgl_result (key, as_of, version, report, book, updated_at) values ($1, $2, $3, $4, $5, now())
      on conflict (key) do update set as_of = excluded.as_of, version = excluded.version, report = excluded.report, book = excluded.book, updated_at = now()`, [st.key, report.asOf, version, JSON.stringify(report), JSON.stringify(book)]);
    log(`[rsgl] ${st.key}: ${report.priced} of ${report.listed} stocks priced, ${(report.perf.cagr * 100).toFixed(2)}% a year after cost to ${report.asOf}`);
    done.push(st.key);
  }
  return { done };
}
