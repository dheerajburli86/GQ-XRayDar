// Theme and raw-material indices as chart series (tas_extra_series, symbols GQTHEME:... and GQMAT:...). Runs once a day on the TA server.
import { THEMES } from "../engine/themes.js";
import { equalWeightIndex, MATERIAL_BASKETS } from "../engine/themeIndex.js";
const put = (pool, r) => pool.query(`insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at) values ($1,$2,'Index',$3,$4,$5,$6,$7::date[],$8::float8[],now()) on conflict (symbol) do update set label=excluded.label, source=excluded.source, dates=excluded.dates, close=excluded.close, currency=excluded.currency, updated_at=now()`, [r.symbol, r.label, r.region, r.country, r.currency, r.source, r.dates, r.close]);
export async function runThemeIndices(pool, { data, business, log = console.log, size = 30, minCapUsd = 5e7 } = {}) {
  const st = await data.get(); let n = 0;
  for (const t of THEMES) {
    const found = await business.search(t.words, { market: "India", limit: 150 });
    const ids = found.rows.map((r) => st.secById.get(String(r.id))).filter((s) => s && s.assetClass === "Stock" && !s.dormant && (s.capUsdNow || s.capUsd || 0) >= minCapUsd).sort((a, b) => (b.capUsdNow || b.capUsd) - (a.capUsdNow || a.capUsd)).slice(0, size).map((s) => s.id);
    if (ids.length < 5) { log(`[themes] ${t.name}: only ${ids.length} companies, no index`); continue; }
    const x = equalWeightIndex(await data.api.barsMany(ids, "2015-01-01"));
    if (x.dates.length < 50) continue;
    await put(pool, { symbol: `GQTHEME:${t.name}`, label: `GQ Theme · ${t.name} (INR)`, region: "Asia", country: "India", currency: "INR", source: `Equal weight, ${ids.length} largest Indian companies of the theme today, reset monthly`, dates: x.dates, close: x.level }); n++;
  }
  const { rows } = await pool.query(`select symbol, dates::text[] time, close from tas_extra_series where symbol = any($1)`, [[...new Set(MATERIAL_BASKETS.flatMap((b) => b.legs))]]), by = new Map(rows.map((r) => [r.symbol, r]));
  for (const b of MATERIAL_BASKETS) {
    const legs = b.legs.filter((l) => by.has(l)), x = equalWeightIndex(new Map(legs.map((l) => [l, by.get(l)])), { from: "2005-01-01", min: 2 });
    if (x.dates.length < 50) continue;
    await put(pool, { symbol: `GQMAT:${b.key}`, label: `GQ Materials · ${b.name} (USD)`, region: "World", country: "World", currency: "USD", source: `Equal weight of ${legs.length} futures prices, reset monthly`, dates: x.dates, close: x.level }); n++;
  }
  log(`[themes] ${n} theme and raw-material indices written`); return n;
}
