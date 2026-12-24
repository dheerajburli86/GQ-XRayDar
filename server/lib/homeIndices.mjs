// A year of closes for each index of the opening page . Read-only, a few KB in all.
// [market, symbol in the heatmap's instruments, name], in the order they are shown
const HOME_INDICES = [
  ["India", "NIFTY 50", "Nifty 50"], ["US", "^GSPC", "S&P 500"], ["India", "SENSEX", "Sensex"], ["US", "I:COMP", "Nasdaq Composite"],
  ["India", "NIFTY BANK", "Nifty Bank"], ["US", "^DJI", "Dow Jones"], ["India", "NIFTY NEXT 50", "Nifty Next 50"], ["US", "I:NDX", "Nasdaq 100"],
  ["India", "NIFTY 500", "Nifty 500"], ["US", "I:RUT", "Russell 2000"], ["India", "NIFTY MIDCAP 100", "Nifty Midcap 100"], ["US", "I:SOX", "PHLX Semiconductor"],
  ["India", "NIFTY SMLCAP 100", "Nifty Smallcap 100"], ["US", "^NYA", "NYSE Composite"], ["India", "NIFTY IT", "Nifty IT"], ["US", "I:DJT", "Dow Transports"],
  ["India", "NIFTY FIN SERVICE", "Nifty Financial Services"], ["US", "I:VIX", "Cboe VIX"], ["India", "INDIA VIX", "India VIX"],
];
export async function homeIndices(pool) {
  const syms = HOME_INDICES.map((x) => x[1]);
  const { rows } = await pool.query(`select i.id, i.symbol, h.d, h.c from instruments i cross join lateral (
      select array_agg(x.date::text order by x.date) d, array_agg(x.close::float8 order by x.date) c
      from (select date, close from price_history where instrument_id = i.id and close > 0 order by date desc limit 252) x) h
    where i.is_active and i.universe in ('india_indices', 'us_indices') and i.symbol = any($1)`, [syms]);
  const by = new Map(rows.map((r) => [r.symbol, r]));
  return HOME_INDICES.map(([market, symbol, name]) => { const r = by.get(symbol); return r?.c?.length > 30 ? { id: r.id, market, symbol, name, asOf: r.d.at(-1), closes: r.c.map((v) => Math.round(v * 100) / 100) } : null; }).filter(Boolean);
}
