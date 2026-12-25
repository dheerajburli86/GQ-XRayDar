// Total-return benchmarks outside India (tas_extra_series, symbols GQTRF:<fund>), from FMP's dividend-adjusted closes. Runs on the TA server.
// A dividend changes every earlier adjusted close, so the whole history is read again each time. A series is written only when it sits where it should:
// at or above the plain price over its life (dividendLift).
import { TR_FUNDS, dividendLift } from "../engine/reference/trBenchmarks.js";
const BASE = "https://financialmodelingprep.com/stable/historical-price-eod";
async function all(kind, field, symbol, key, fetchImpl) {
  const by = new Map(); let to = "";
  for (let n = 0; n < 6; n++) {
    const r = await fetchImpl(`${BASE}/${kind}?symbol=${symbol}&from=1993-01-01${to ? `&to=${to}` : ""}&apikey=${key}`, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new Error(`FMP HTTP ${r.status}`);
    const j = await r.json(), rows = (Array.isArray(j) ? j : j?.historical || []).map((x) => ({ date: String(x.date).slice(0, 10), close: +(x[field] ?? NaN) })).filter((x) => x.close > 0 && /^\d{4}-\d\d-\d\d$/.test(x.date)), had = by.size;
    for (const x of rows) by.set(x.date, x); if (rows.length < 4900 || by.size === had) break;
    to = new Date(Date.parse(rows.map((x) => x.date).sort()[0]) - 86400e3).toISOString().slice(0, 10);
  }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
export async function runTrBenchmarks(pool, { key = process.env.FMP_API_KEY, log = console.log, fetchImpl = fetch, funds = TR_FUNDS } = {}) {
  if (!key) return 0;
  const { rows: had } = await pool.query("select symbol from tas_extra_series where symbol like 'GQTRF:%' and updated_at > now() - interval '20 hours'"), fresh = new Set(had.map((r) => r.symbol)), bad = []; let n = 0;
  for (const f of funds) {
    if (fresh.has(`GQTRF:${f.etf}`)) continue;
    try {
      const total = await all("dividend-adjusted", "adjClose", f.etf, key, fetchImpl), plain = await all("full", "close", f.etf, key, fetchImpl), lift = dividendLift(plain, total);
      if (total.length < 250 || lift == null) { bad.push(`${f.etf} (${total.length} days, lift ${lift})`); continue; }
      await pool.query(`insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at) values ($1,$2,'Index',$3,$4,'USD',$5,$6::date[],$7::float8[],now()) on conflict (symbol) do update set label=excluded.label, source=excluded.source, dates=excluded.dates, close=excluded.close, updated_at=now()`,
        [`GQTRF:${f.etf}`, `${f.index} Total Return (${f.etf} fund) (USD)`, f.region, f.country, `${f.etf} with dividends reinvested, after the fund's own cost (FMP). Dividends added ${lift}% a year.`, total.map((x) => x.date), total.map((x) => x.close)]); n++;
    } catch (e) { bad.push(`${f.etf}: ${e.message}`); }
  }
  log(`[index-tr] ${n} total-return benchmarks outside India${bad.length ? `; left out: ${bad.join(", ")}` : ""}`); return n;
}
