// Writes one chart series per GLOCOM industry group into tas_extra_series (symbol GQGRP:<country>:<group>), from tas_glocom_weekly.
// Reads tas_glocom_weekly, writes only tas_extra_series rows whose symbol starts GQGRP:. The ticker search lists them under Indices.
import { chainLevels, scopeInfo, groupSymbol, groupLabel } from "../engine/groupSeries.js";

export async function runGroupSeries(pool, { log = console.log } = {}) {
  const { rows } = await pool.query(`select scope_key, data from tas_glocom_weekly where scope_key like '%|industry'`);
  const keep = []; let n = 0;
  for (const r of rows) {
    const info = scopeInfo(r.scope_key); if (!info) continue;
    const dates = r.data?.dates || [], groups = r.data?.groups || {};
    for (const [name, g] of Object.entries(groups)) {
      const s = chainLevels(dates, g.w); if (s.dates.length < 8) continue;
      const symbol = groupSymbol(info.country, name); keep.push(symbol);
      await pool.query(`insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at)
        values ($1,$2,'Index',$3,$4,null,$5,$6::date[],$7,now())
        on conflict (symbol) do update set label = excluded.label, category = excluded.category, region = excluded.region, country = excluded.country, source = excluded.source, dates = excluded.dates, close = excluded.close, updated_at = now()`,
      [symbol, groupLabel(info.country, name), info.country === "Global" ? "Global" : null, info.country === "Global" ? null : info.country,
        "GLOCOM industry group: weekly level chained from the group's weekly returns (market-cap weighted, today's membership and industry mapping, so not point in time). Base 100 at the first week.", s.dates, s.close]);
      n++;
    }
  }
  if (keep.length) await pool.query(`delete from tas_extra_series where symbol like 'GQGRP:%' and symbol <> all($1::text[])`, [keep]);
  log(`[groups] ${n} industry-group series written`);
  return { written: n };
}
