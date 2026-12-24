// Fills tas_revenue_mix for US companies, largest first, a slice per call (two FMP requests a company). A company is asked again after 90 days.
import { normSegments } from "../server/lib/fmpExtra.mjs";
import { mixShares } from "../engine/revenueMix.js";
export async function runRevenueMix(pool, { fmpKey = process.env.FMP_API_KEY, log = console.log, fetchImpl = fetch, limit = 60, gapMs = 700 } = {}) {
  if (!fmpKey) return { done: 0 };
  const { rows } = await pool.query(`select i.id::text id, i.symbol from instruments i left join tas_revenue_mix m on m.instrument_id = i.id::text where i.is_active and i.universe = 'us_stocks' and (m.instrument_id is null or m.updated_at < now() - interval '90 days') order by (m.instrument_id is null) desc, i.market_cap_usd desc nulls last limit $1`, [limit]);
  const ask = async (path, s) => { await new Promise((r) => setTimeout(r, gapMs)); const r = await fetchImpl(`https://financialmodelingprep.com/stable/${path}?symbol=${encodeURIComponent(s)}&structure=flat&period=annual&apikey=${fmpKey}`, { signal: AbortSignal.timeout(30_000) }); if (r.status === 404) return null; if (!r.ok) throw new Error(`HTTP ${r.status}`); return normSegments(await r.json()); };
  let ok = 0;
  for (const c of rows) {
    try {
      const geo = await ask("revenue-geographic-segmentation", c.symbol), prod = await ask("revenue-product-segmentation", c.symbol), s = mixShares(geo?.rows, prod?.rows);
      await pool.query(`insert into tas_revenue_mix (instrument_id, symbol, geo_date, geo, product_date, product, us_pct, china_pct, europe_pct, top_product_pct, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()) on conflict (instrument_id) do update set geo_date=excluded.geo_date, geo=excluded.geo, product_date=excluded.product_date, product=excluded.product, us_pct=excluded.us_pct, china_pct=excluded.china_pct, europe_pct=excluded.europe_pct, top_product_pct=excluded.top_product_pct, updated_at=now()`,
        [c.id, c.symbol, geo?.date || null, geo ? JSON.stringify(geo.rows) : null, prod?.date || null, prod ? JSON.stringify(prod.rows) : null, s.us, s.china, s.europe, s.topProduct]);
      if (geo || prod) ok++;
    } catch (e) { log(`[revenue-mix] stopped at ${c.symbol}: ${e.message}`); break; }
  }
  return { done: rows.length, ok };
}
