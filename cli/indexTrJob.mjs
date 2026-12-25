// Total-return chart series of NSE's main indices (tas_extra_series, symbols GQTRI:...), from NSE's own daily file. Runs on the TA server.
import { totalReturnLevel, TR_INDICES } from "../engine/indexTotalReturn.js";
export async function runIndexTotalReturn(pool, { log = console.log } = {}) {
  if ((await pool.query("select to_regclass('public.tas_nse_index_day') t")).rows[0].t == null) return 0;
  const { rows: pr } = await pool.query("select d::text d, close from tas_nse_index_day where name ilike 'Nifty50 Dividend Points' order by d"), pts = new Map(pr.map((r) => [r.d, +r.close])); let n = 0;
  for (const name of TR_INDICES) {
    const { rows } = await pool.query("select d::text d, close, dy from tas_nse_index_day where lower(name) = lower($1) order by d", [name]); if (rows.length < 60) continue;
    const x = totalReturnLevel(rows, name === "Nifty 50" ? pts : null), real = x.exact > x.est;
    await pool.query(`insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at) values ($1,$2,'Index','Asia','India','INR',$3,$4::date[],$5::float8[],now()) on conflict (symbol) do update set label=excluded.label, source=excluded.source, dates=excluded.dates, close=excluded.close, updated_at=now()`,
      [`GQTRI:${name}`, `${name} Total Return${real ? "" : " (estimated)"} (INR)`, real ? "NSE's index and its own dividend points, dividends put back in the same day" : "Estimated: NSE's index plus its published dividend yield, spread over the year", x.dates, x.level]); n++;
  }
  log(`[index-tr] ${n} total-return series`); return n;
}
