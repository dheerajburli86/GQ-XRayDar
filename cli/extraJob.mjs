// Builds tas_extra_series: chart-only instruments the heatmap does not carry
// (engine/reference/extraInstruments.js). FMP indices / yields / commodity futures are fetched
// incrementally into tas_xasset_bars (full history on first sight); currency pairs are built
// from tas_fx. Writes only tas_extra_series and tas_xasset_bars.
import { runIndexSets } from "./indexSetsJob.mjs";
import { refresh, toUsd, CARRY_DAYS } from "./fmpBars.mjs";
export { refresh, toUsd };
import { EXTRA_FMP, currencyPairs, crossRate, COUNTRY_CURRENCY } from "../engine/reference/extraInstruments.js";

export async function runExtra(pool, { fmpKey = process.env.FMP_API_KEY, log = console.log, fetchImpl = fetch } = {}) {
  let written = 0, missing = [];
  if (fmpKey) {
    for (const a of EXTRA_FMP) {
      try {
        await refresh(pool, a.symbol, fmpKey, fetchImpl);
        const { rows } = await pool.query(`select date::text d, close from tas_xasset_bars where symbol = $1 and close > 0 order by date`, [a.symbol]);
        if (rows.length < 20) { missing.push(a.symbol); continue; }
        await upsert(pool, { ...a, currency: a.category === "Rate" ? "%" : a.category === "Index" ? COUNTRY_CURRENCY[a.country] || "USD" : "USD", source: "FMP end-of-day", dates: rows.map((r) => r.d), close: rows.map((r) => +r.close) });
        written++;
      } catch (e) { log(`[extra] ${a.symbol}: ${e.message}`); missing.push(a.symbol); }
    }
  } else log("[extra] FMP_API_KEY not set: indices / yields / commodities skipped");
  // currency pairs from the FX table (only real fixings: carried-forward days are left out)
  const { rows: fx } = await pool.query(`select currency, dates::text[] d, rate, stale from tas_fx where currency <> 'USD'`).catch(() => ({ rows: [] }));
  const byCcy = new Map(fx.map((r) => [r.currency, r]));
  const at = (r) => { const m = new Map(); for (let i = 0; i < r.d.length; i++) if (!(r.stale?.[i]) && r.rate[i] > 0) m.set(r.d[i], +r.rate[i]); return m; };
  const cache = new Map();
  const series = (c) => { if (c === "USD") return null; if (!cache.has(c)) cache.set(c, byCcy.has(c) ? at(byCcy.get(c)) : new Map()); return cache.get(c); };
  for (const p of currencyPairs([...byCcy.keys(), "USD"])) {
    const b = series(p.base), q = series(p.quote);
    const dates = [...(b || q).keys()].filter((d) => (!b || b.has(d)) && (!q || q.has(d))).sort();
    const close = dates.map((d) => crossRate(b ? b.get(d) : 1, q ? q.get(d) : 1, p.per));
    if (dates.length < 20) continue;
    await upsert(pool, { ...p, source: "FX fixings (tas_fx, from FMP)", dates, close });
    written++;
  }
  written += await runUsd(pool, { byCcy, log });
  try { written += await runIndexSets(pool, { log }); } catch (e) { log(`[extra] index sets skipped: ${e.message}`); }
  log(`[extra] wrote ${written} chart series${missing.length ? `; FMP had no data for ${missing.join(", ")}` : ""}`);
  return { written, missing };
}

async function upsert(pool, r) {
  await pool.query(`insert into tas_extra_series (symbol, label, category, region, country, currency, source, dates, close, updated_at)
    values ($1,$2,$3,$4,$5,$6,$7,$8::date[],$9,now())
    on conflict (symbol) do update set label = excluded.label, category = excluded.category, region = excluded.region, country = excluded.country,
      currency = excluded.currency, source = excluded.source, dates = excluded.dates, close = excluded.close, updated_at = now()`,
  [r.symbol, r.label, r.category, r.region || null, r.country || null, r.currency || null, r.source, r.dates, r.close]);
}

/** Every held exchange-provided index quoted in local currency also gets a "(USD)" chart series: symbol USD:<symbol>. */
async function runUsd(pool, { byCcy, log }) {
  let n = 0;
  const fxOf = (ccy) => { const r = byCcy.get(ccy); const m = new Map(); if (r) for (let i = 0; i < r.d.length; i++) if (r.rate[i] > 0) m.set(r.d[i], +r.rate[i]); return m; };
  const srcs = [];
  try {
    const { rows } = await pool.query(`select i.symbol, i.name label, i.country, i.region, i.universe, array_agg(p.date::text order by p.date) d, array_agg(p.close order by p.date) c
      from instruments i join price_history p on p.instrument_id = i.id
      where i.is_active and i.universe in ('global_indices','india_indices') and p.close > 0 group by i.id`);
    for (const r of rows) srcs.push({ symbol: `${r.universe === "india_indices" ? "IN" : "GL"}:${r.symbol}`, label: r.label, country: r.universe === "india_indices" ? "India" : r.country, region: r.region, dates: r.d, close: r.c.map(Number) });
  } catch (e) { log(`[extra] USD heatmap indices skipped: ${e.message}`); }
  for (const a of EXTRA_FMP) {
    if (a.category !== "Index" || COUNTRY_CURRENCY[a.country] === "USD") continue;
    const { rows } = await pool.query(`select date::text d, close from tas_xasset_bars where symbol = $1 and close > 0 order by date`, [a.symbol]).catch(() => ({ rows: [] }));
    if (rows.length) srcs.push({ ...a, dates: rows.map((r) => r.d), close: rows.map((r) => +r.close) });
  }
  // Series loaded from the owner's Analyst file (AN:<ticker>): they carry their own currency, and their FX comes from the full
  // history table (tas_fx holds only the currencies our stocks trade in, and only from 2014).
  try {
    const { rows } = await pool.query(`select symbol, label, country, region, currency, source, dates::text[] d, close c from tas_extra_series
      where symbol like 'AN:%' and category = 'Index' and currency is not null and currency <> 'USD'`);
    for (const r of rows) srcs.push({ symbol: r.symbol, label: r.label, country: r.country, region: r.region, ccy: r.currency, history: true,
      note: r.source, dates: r.d, close: r.c.map(Number) });
  } catch (e) { log(`[extra] USD Analyst series skipped: ${e.message}`); }
  const fxHist = async (ccy) => {
    const { rows } = await pool.query(`select date::text d, usd_per_unit r from tas_fx_history where currency = $1 and usd_per_unit > 0`, [ccy]).catch(() => ({ rows: [] }));
    return new Map(rows.map((r) => [r.d, +r.r]));
  };
  for (const s of srcs) {
    const ccy = s.ccy || COUNTRY_CURRENCY[s.country];
    if (!ccy || ccy === "USD") continue;
    const u = toUsd(s.dates, s.close, s.history ? await fxHist(ccy) : fxOf(ccy));
    if (u.dates.length < 20) continue;
    await upsert(pool, { symbol: `USD:${s.symbol}`, label: `${s.label} (USD)`, category: "Index", region: s.region, country: s.country, currency: "USD",
      source: `${s.symbol} x ${ccy}/USD (${s.history ? "tas_fx_history" : "tas_fx"}); days without a fixing carry the last rate up to ${CARRY_DAYS} days (estimated)${s.note ? `. Level: ${s.note}` : ""}`, dates: u.dates, close: u.close });
    n++;
  }
  log(`[extra] wrote ${n} USD index series`);
  return n;
}
