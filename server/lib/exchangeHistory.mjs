// NSE / BSE history choice for dual-listed Indian stocks (owner's list 44g, 17 Dec 2026).
// price_history keeps ONE exchange per stock (the one its Kite token is on): NSE for most, BSE for ~2,850 stocks. Many stocks have thin or
// short history on one exchange and a better one on the other, so a person can choose per stock. The chosen exchange's end-of-day
// history is read from the heatmap pipeline's Kite candles (price_history_alt, dual-listed stocks, nightly) once backfilled; until then FMP (symbol.NS / symbol.BO) is fetched on first request, kept in tas_alt_bars and refreshed daily. The stored
// exchange keeps coming from price_history, exactly as before. The app never logs in to Kite for this.
import { HttpError } from "./http.mjs";

const PAGE = 4900;
const base = (s) => String(s || "").replace(/-(EQ|BE|BZ|ST|SM|IL|BT|DR)$/i, "");
const seg = (tok) => (tok == null ? null : Number(BigInt(tok) & 255n));

export function createExchangeHistory({ pool, log = console.log, fetchImpl = fetch, fmpKey = () => process.env.FMP_API_KEY } = {}) {
  async function inst(id) {
    if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw new HttpError(400, "not an instrument id");
    const { rows } = await pool.query(`select id::text, symbol, name, isin, universe, kite_token::text kt, kite_token_bse::text ktb, kite_token_nse::text ktn from instruments where id = $1::uuid`, [id]);
    if (!rows[0]) throw new HttpError(404, "instrument not found");
    return rows[0];
  }
  /** Which exchange the stored history is on, and whether the other one exists for this stock. */
  function describe(r) {
    if (r.universe !== "india_stocks") return { stored: null, alt: null, dual: false };
    const stored = seg(r.kt) === 4 ? "BSE" : "NSE";
    const altTok = stored === "NSE" ? r.ktb : r.ktn;
    return { stored, alt: altTok ? (stored === "NSE" ? "BSE" : "NSE") : null, dual: !!altTok, altToken: altTok || null };
  }
  function candidates(r, ex, d) {
    const b = base(r.symbol);
    if (ex === "NSE") return [`${b}.NS`];
    const code = d.stored === "BSE" ? Number(BigInt(r.kt) >> 8n) : d.altToken ? Number(BigInt(d.altToken) >> 8n) : null;
    return [`${b}.BO`, ...(code ? [`${code}.BO`] : [])];
  }
  async function window(sym, from, to) {
    const key = fmpKey();
    if (!key) throw new HttpError(503, "FMP_API_KEY is not set on the server: the other exchange's history cannot be fetched");
    const u = `https://financialmodelingprep.com/stable/historical-price-eod/full?symbol=${encodeURIComponent(sym)}&from=${from}${to ? `&to=${to}` : ""}&apikey=${key}`;
    const r = await fetchImpl(u, { signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`FMP HTTP ${r.status}`);
    const j = await r.json();
    return (Array.isArray(j) ? j : j?.historical || []).map((x) => ({ date: String(x.date).slice(0, 10), open: +x.open, high: +x.high, low: +x.low, close: +x.close, volume: x.volume == null ? null : +x.volume }))
      .filter((x) => x.close > 0 && /^\d{4}-\d\d-\d\d$/.test(x.date));
  }
  async function fetchAll(sym, from) {
    let data = await window(sym, from, null), all = data.slice();
    for (let n = 0; n < 6 && data.length >= PAGE; n++) {
      const oldest = data.map((x) => x.date).sort()[0];
      const to = new Date(Date.parse(`${oldest}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      if (to < from) break;
      data = await window(sym, from, to); all = all.concat(data);
    }
    return all;
  }
  async function store(id, ex, rows) {
    for (let i = 0; i < rows.length; i += 3000) {
      await pool.query(`insert into tas_alt_bars (instrument_id, exchange, date, open, high, low, close, volume)
        select $1::uuid, $2, x.date, x.open, x.high, x.low, x.close, x.volume from json_populate_recordset(null::tas_alt_bars, $3::json) x
        on conflict (instrument_id, exchange, date) do update set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume`,
      [id, ex, JSON.stringify(rows.slice(i, i + 3000))]);
    }
  }
  async function meta(id, ex) { return (await pool.query(`select fetched_at, symbol, source, rows, first_date::text first_date, last_date::text last_date, error from tas_alt_meta where instrument_id = $1::uuid and exchange = $2`, [id, ex])).rows[0] || null; }

  /** Kite candles of the other exchange, once the backfill has reached this stock; null otherwise (FMP fallback). */
  async function kiteBars(id, ex) {
    try {
      const st = (await pool.query(`select backfilled_at from price_history_alt_state where instrument_id = $1::uuid and exchange = $2`, [id, ex])).rows[0];
      if (!st?.backfilled_at) return null;
      const { rows } = await pool.query(`select date::text d, open, high, low, close, volume from price_history_alt where instrument_id = $1::uuid and exchange = $2 and close > 0 order by date`, [id, ex]);
      if (!rows.length) return null;
      const out = { time: [], open: [], high: [], low: [], close: [], volume: [] };
      for (const x of rows) { out.time.push(x.d); out.close.push(+x.close); out.open.push(+(x.open ?? x.close)); out.high.push(+(x.high ?? x.close)); out.low.push(+(x.low ?? x.close)); out.volume.push(+(x.volume ?? 0)); }
      return out;
    } catch { return null; }
  }

  async function options(id) {
    const r = await inst(id), d = describe(r);
    const m = d.alt ? await meta(id, d.alt) : null;
    return { id, symbol: r.symbol, stored: d.stored, dual: d.dual, alt: d.alt, altMeta: m ? { rows: m.rows, first: m.first_date, last: m.last_date, fetchedAt: m.fetched_at, source: m.source, error: m.error } : null };
  }

  /** Bars of the other exchange: fetched on first use, refreshed when older than 20 hours. */
  async function bars(id, ex) {
    ex = String(ex || "").toUpperCase();
    if (!["NSE", "BSE"].includes(ex)) throw new HttpError(400, "ex must be NSE or BSE");
    const r = await inst(id), d = describe(r);
    if (!d.dual) throw new HttpError(404, `${r.symbol} is not listed on both exchanges in our records`);
    if (ex === d.stored) throw new HttpError(400, `${ex} is the exchange already stored for ${r.symbol}: use the normal price history`);
    // Preferred: the heatmap pipeline's Kite candles of the other exchange (price_history_alt; read only here).
    const k = await kiteBars(id, ex);
    if (k) return { exchange: ex, stored: d.stored, symbol: r.symbol, source: "Kite end-of-day", ...k };
    const m = await meta(id, ex);
    const stale = !m || m.error || Date.now() - new Date(m.fetched_at).getTime() > 20 * 3600e3;
    if (stale) {
      let used = null, rows = [], err = null;
      for (const sym of candidates(r, ex, d)) {
        try {
          const from = m?.last_date && !m.error ? new Date(Date.parse(`${m.last_date}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10) : "1990-01-01";
          rows = await fetchAll(sym, from);
          if (rows.length) { used = sym; break; }
        } catch (e) { err = e.message; if (e.status === 503) throw e; }
      }
      if (rows.length) {
        await store(id, ex, rows);
        const s = (await pool.query(`select count(*)::int n, min(date)::text a, max(date)::text b from tas_alt_bars where instrument_id = $1::uuid and exchange = $2`, [id, ex])).rows[0];
        await pool.query(`insert into tas_alt_meta (instrument_id, exchange, fetched_at, symbol, source, rows, first_date, last_date, error) values ($1::uuid, $2, now(), $3, 'FMP end-of-day', $4, $5, $6, null)
          on conflict (instrument_id, exchange) do update set fetched_at = now(), symbol = excluded.symbol, source = excluded.source, rows = excluded.rows, first_date = excluded.first_date, last_date = excluded.last_date, error = null`, [id, ex, used, s.n, s.a, s.b]);
        log(`[exchange] ${r.symbol} ${ex}: ${rows.length} rows from ${used}`);
      } else {
        const msg = err || `the data provider has no ${ex} history for ${r.symbol}`;
        await pool.query(`insert into tas_alt_meta (instrument_id, exchange, fetched_at, symbol, source, rows, error) values ($1::uuid, $2, now(), $3, 'FMP end-of-day', 0, $4)
          on conflict (instrument_id, exchange) do update set fetched_at = now(), error = excluded.error`, [id, ex, candidates(r, ex, d)[0], msg]);
        throw new HttpError(404, msg);
      }
    } else if (m.rows === 0) throw new HttpError(404, m.error || `no ${ex} history for ${r.symbol}`);
    const { rows } = await pool.query(`select date::text d, open, high, low, close, volume from tas_alt_bars where instrument_id = $1::uuid and exchange = $2 and close > 0 order by date`, [id, ex]);
    const out = { exchange: ex, stored: d.stored, symbol: r.symbol, source: "FMP end-of-day", time: [], open: [], high: [], low: [], close: [], volume: [] };
    for (const x of rows) { out.time.push(x.d); out.close.push(x.close); out.open.push(x.open ?? x.close); out.high.push(x.high ?? x.close); out.low.push(x.low ?? x.close); out.volume.push(x.volume ?? 0); }
    return out;
  }
  return { options, bars, describe };
}
