// FMP end-of-day bars -> tas_xasset_bars. FMP answers at most ~5000 daily bars per request (about 20 years), so a first fetch
// walks back in windows (to = day before the oldest bar received) until FMP returns fewer than a full page: full history.
// opts.as stores the bars under another symbol (long-history copies never overwrite the series the app already shows);
// opts.field picks "close" (price only, for ETFs) or the default adjClose-first; opts.invert stores 1 / price (USD per unit from USDxxx).
const PAGE = 4900;
export async function fetchWindow(symbol, key, fetchImpl, from, to, opts = {}) {
  const r = await fetchImpl(`https://financialmodelingprep.com/stable/historical-price-eod/full?symbol=${encodeURIComponent(symbol)}&from=${from}${to ? `&to=${to}` : ""}&apikey=${key}`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`FMP HTTP ${r.status}`);
  const j = await r.json();
  return (Array.isArray(j) ? j : j?.historical || []).map((x) => ({ symbol, date: String(x.date).slice(0, 10), close: opts.field === "close" ? +x.close : +(x.adjClose ?? x.close) })).filter((x) => x.close > 0 && /^\d{4}-\d\d-\d\d$/.test(x.date));
}
export async function save(pool, data) {
  for (let i = 0; i < data.length; i += 4000) {
    await pool.query(`insert into tas_xasset_bars (symbol, date, close) select symbol, date, close from json_populate_recordset(null::tas_xasset_bars, $1::json)
      on conflict (symbol, date) do update set close = excluded.close`, [JSON.stringify(data.slice(i, i + 4000))]);
  }
}
export async function refresh(pool, symbol, key, fetchImpl, opts = {}) {
  const store = opts.as || symbol;
  const { rows } = await pool.query(`select max(date)::text d from tas_xasset_bars where symbol = $1`, [store]);
  const start = rows[0]?.d || "1990-01-01";
  const put = async (data) => save(pool, data.map((x) => ({ symbol: store, date: x.date, close: opts.invert ? 1 / x.close : x.close })));
  let data = await fetchWindow(symbol, key, fetchImpl, start, null, opts);
  await put(data);
  // a full page means older bars may exist: keep walking back (at most 6 windows, ~100 years)
  for (let n = 0; n < 6 && data.length >= PAGE; n++) {
    const oldest = data.map((x) => x.date).sort()[0];
    const to = new Date(Date.parse(oldest + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
    if (to < start) break;
    data = await fetchWindow(symbol, key, fetchImpl, start, to, opts);
    await put(data);
  }
  return data.length;
}

export const CARRY_DAYS = 5;
/** USD version of an index level: close x USD-per-unit on the same day; a day without a fixing carries the last one (at most CARRY_DAYS back). */
export function toUsd(dates, close, fx) {
  const d = [], c = [];
  let last = null, lastAt = null;
  for (let i = 0; i < dates.length; i++) {
    const r = fx.get(dates[i]);
    if (r > 0) { last = r; lastAt = Date.parse(dates[i]); }
    else if (last == null || (Date.parse(dates[i]) - lastAt) / 864e5 > CARRY_DAYS) continue;
    if (!(close[i] > 0)) continue;
    d.push(dates[i]); c.push(close[i] * last);
  }
  return { dates: d, close: c };
}

