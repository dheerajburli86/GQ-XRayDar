// Live quotes and intraday bars from the heatmap's live feeds (owner, 2026-11-29).
//
//   india-live (Zerodha Kite) and us-live (Massive) already write the last trade of every instrument into `prices`
//   (once a second, only changed rows) and India's cumulative NSE + BSE volume into `india_live_prices`. This module
//   READS those two heatmap tables every few seconds (never writes them, never opens a broker session of its own: a
//   second Kite login would end the heatmap's), keeps a quote per instrument, builds 1-minute bars for India and US
//   instruments (engine/intraday.js) and stores finished bars in tas_intraday (15-minute chunks, float32, 3 sessions).
//
//   Bars are sampled from the feed (see engine/intraday.js); quotes are exactly what the feeds published.
import { MARKETS, marketOf, newBook, addTick, bookRows, mergeRows, chunkRows, chartBars, quoteFrom, marketState, sessionSlot, INTRADAY_TFS } from "../../engine/intraday.js";

export const CHUNK_MIN = 15;
const KEEP_DAYS = 5;          // calendar days of stored bars (3 sessions across a weekend)
const OVERLAP_MS = 5_000;     // re-read the last seconds: a row can commit after a later one was seen

/** Float32 encoding of bar rows [slot, o, h, l, c, v] for storage. */
export function encodeRows(rows) {
  const f = new Float32Array(rows.length * 6);
  rows.forEach((r, i) => { for (let k = 0; k < 6; k++) f[i * 6 + k] = r[k]; });
  return Buffer.from(f.buffer);
}
export function decodeRows(buf) {
  if (!buf?.length) return [];
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const out = [];
  for (let i = 0; i + 5 < f.length; i += 6) out.push([Math.round(f[i]), f[i + 1], f[i + 2], f[i + 3], f[i + 4], Math.round(f[i + 5])]);
  return out;
}

/**
 * The database copies every India tick to EVERY instrument with that symbol, whatever its market: Meta Platforms got the
 * Rs 6.69 of an Indian company also called META and showed -99% (24 Dec 2026). A row outside India that carries the same
 * price at the same instant as the Indian stock of that symbol is that copy, not a trade: it is left out.
 */
export function sameSymbolTicks(rows, symbolOf, isIndia) {
  const india = new Set();
  for (const r of rows) if (isIndia(r.id)) { const s = symbolOf(r.id); if (s) india.add(`${s}|${r.ms}|${r.p}`); }
  const out = new Set();
  if (india.size) for (const r of rows) if (!isIndia(r.id)) { const s = symbolOf(r.id); if (s && india.has(`${s}|${r.ms}|${r.p}`)) out.add(r.id); }
  return out;
}

export function createLive({ pool, data, log = console.log, now = () => Date.now(), pollMs = 3000 }) {
  const books = new Map();      // id -> book (current session)
  const quotes = new Map();     // id -> quote
  const marketById = new Map(); // id -> IN | US
  const symById = new Map();    // id -> symbol, every market (see sameSymbolTicks)
  const symToId = new Map();    // India symbol -> id (india_live_prices is keyed by symbol)
  const cumVol = new Map();     // India id -> cumulative day volume
  const seenAt = new Map();     // id -> last as_of (ms) processed
  const prevClose = new Map();  // id -> {price, date} last settled close (returns_latest), for the live change
  const written = new Map();    // `${id}|${date}|${chunk}` -> bars written
  const lastFeed = { IN: 0, US: 0 };
  let delayedUs = 0, stockFeedUs = 0, onAsk = null, minutes = null; // last delayed US price; last US share from the live feed; who wants to know what is on screen
  let lastPricesAt = null, lastIndiaAt = null, mapsAt = 0, running = false, timer = null, flushTimer = null, idleChecks = 0;
  let stats = { polls: 0, rows: 0, ticks: 0, flushedRows: 0, lastPollMs: 0, error: null };

  async function loadMaps() {
    let secs;
    try { secs = (await data.facade()).secs; }
    catch { secs = (await pool.query(`select id, symbol, country from tas_security where country in ('India', 'United States')`)).rows; }
    marketById.clear(); symToId.clear(); symById.clear();
    for (const s of secs) {
      if (s.symbol) symById.set(String(s.id), String(s.symbol));
      const m = marketOf(s);
      if (!m) continue;
      marketById.set(String(s.id), m);
      if (m === "IN" && s.symbol) symToId.set(String(s.symbol), String(s.id));
    }
    // india_live_prices may carry a symbol the security master spells with its NSE series suffix (RCOM-BE)
    try {
      const { rows } = await pool.query(`select id::text as id, symbol from instruments where universe in ('india_stocks', 'india_etfs')`);
      for (const r of rows) if (marketById.has(r.id) && r.symbol && !symToId.has(r.symbol)) symToId.set(r.symbol, r.id);
    } catch { /* the stand-in database of the tests has no instruments table */ }
    // The feeds write the last trade but not the day's change (the EOD pipeline owns that column), so a live change is
    // worked out here against the last settled close. returns_latest.as_of is that close's session date.
    try {
      const { rows } = await pool.query(`select instrument_id::text as id, price_native::float8 as price, as_of::date::text as date from returns_latest where price_native > 0`);
      prevClose.clear();
      for (const r of rows) prevClose.set(r.id, { price: r.price, date: r.date });
    } catch { /* the stand-in database of the tests has no returns_latest */ }
    mapsAt = now();
  }

  const localDate = (ms, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
  /** Change as a fraction. A tick on a later session than the stored close is measured against that close; a tick on the
   *  stored close's own session (after the EOD run) keeps the change the pipeline wrote. */
  function liveChange(id, price, stored, ms) {
    const m = marketById.get(id), pc = prevClose.get(id);
    if (!m || !pc || !(pc.price > 0)) return stored;
    return pc.date < localDate(ms, MARKETS[m].tz) ? price / pc.price - 1 : stored;
  }

  async function restoreToday() {
    // bars already stored for each market's current session (after a restart mid-session)
    for (const market of Object.keys(MARKETS)) {
      const s = sessionSlot(market, now());
      if (!s) continue;
      const { rows } = await pool.query(`select instrument_id::text as id, chunk, bars from tas_intraday where market = $1 and session = $2`, [market, s.date]);
      for (const r of rows) {
        let b = books.get(r.id);
        if (!b) { b = newBook(); books.set(r.id, b); }
        if (b.date !== s.date) { b.date = s.date; b.bars = new Map(); b.lastCum = null; }
        for (const row of decodeRows(r.bars)) b.bars.set(row[0], row.slice(1));
        written.set(`${r.id}|${s.date}|${r.chunk}`, decodeRows(r.bars).length);
      }
    }
  }

  function onPrice(id, p, pu, currency, chg, vol, ms, direct = false) {
    if (!(ms > (seenAt.get(id) || 0))) return;
    seenAt.set(id, ms);
    if (!direct) chg = liveChange(id, p, chg, ms);
    quotes.set(id, { id, ...quoteFrom({ price: p, changeFrac: chg, ms, volume: marketById.get(id) === "IN" ? cumVol.get(id) ?? null : vol, currency, priceUsd: pu }) });
    const m = marketById.get(id);
    if (!m) return;
    if (ms > lastFeed[m]) lastFeed[m] = ms;
    if (m === "US" && !direct && ms > stockFeedUs) stockFeedUs = ms;
    let b = books.get(id);
    if (!b) { b = newBook(); books.set(id, b); }
    if (addTick(b, m, { ms, price: p, cumVol: m === "US" ? vol : cumVol.get(id) ?? null })) stats.ticks++;
  }
  function onIndiaVolume(id, v, ms) {
    if (v == null) return;
    cumVol.set(id, v);
    const q = quotes.get(id);
    if (q) q.volume = v;
    const b = books.get(id);
    // put the volume in the minute it was traded, at the last known price
    if (q?.price > 0) {
      const book = b || (books.set(id, newBook()), books.get(id));
      if (ms >= book.lastMs && addTick(book, "IN", { ms, price: q.price, cumVol: v })) stats.ticks++;
    }
  }

  async function poll() {
    const t0 = now();
    if (now() - mapsAt > 3600_000) await loadMaps();
    const since = lastPricesAt ? new Date(lastPricesAt - OVERLAP_MS).toISOString() : new Date(t0 - 96 * 3600_000).toISOString();
    const { rows: pr } = await pool.query(
      `select instrument_id::text as id, price_native::float8 as p, price_usd::float8 as pu, currency, change_pct_1d::float8 as c, volume::float8 as v,
              (extract(epoch from as_of) * 1000)::float8 as ms
         from prices x where as_of > $1 and coalesce(to_jsonb(x)->>'source', '') <> 'yahoo' order by as_of`, [since]);
    let iv = [];
    try {
      const sinceI = lastIndiaAt ? new Date(lastIndiaAt - OVERLAP_MS).toISOString() : new Date(t0 - 96 * 3600_000).toISOString();
      iv = (await pool.query(
        `select symbol, coalesce(volume_total, volume)::float8 as v, (extract(epoch from updated_at) * 1000)::float8 as ms
           from india_live_prices where updated_at > $1 order by updated_at`, [sinceI])).rows;
    } catch { /* table absent in the test database */ }
    // replay both feeds in time order
    const ev = [];
    const foreign = sameSymbolTicks(pr, (id) => symById.get(id), (id) => marketById.get(id) === "IN");
    for (const r of pr) if (!foreign.has(r.id)) ev.push({ ms: r.ms, kind: "p", r });
    for (const r of iv) { const id = symToId.get(r.symbol); if (id) ev.push({ ms: r.ms, kind: "v", id, r }); }
    ev.sort((a, b) => a.ms - b.ms);
    for (const e of ev) {
      if (e.kind === "p") onPrice(e.r.id, e.r.p, e.r.pu, e.r.currency, e.r.c, e.r.v, e.ms);
      else onIndiaVolume(e.id, e.r.v, e.ms);
    }
    if (pr.length) lastPricesAt = Math.max(lastPricesAt || 0, pr.at(-1).ms);
    if (iv.length) lastIndiaAt = Math.max(lastIndiaAt || 0, iv.at(-1).ms);
    stats = { ...stats, polls: stats.polls + 1, rows: stats.rows + pr.length + iv.length, lastPollMs: now() - t0, error: null };
    return { prices: pr.length, volumes: iv.length };
  }

  /** Writes finished 15-minute chunks (all of them when `final`), only those that changed. */
  async function flush({ final = false } = {}) {
    const ids = [], dates = [], markets = [], chunks = [], blobs = [], counts = [];
    const t = now();
    for (const [id, b] of books) {
      if (!b.date) continue;
      const m = marketById.get(id);
      if (!m) continue;
      const cur = sessionSlot(m, t);
      const sameDay = cur && cur.date === b.date;
      for (const [k, rows] of chunkRows(bookRows(b), CHUNK_MIN)) {
        const done = !sameDay || (k + 1) * CHUNK_MIN <= cur.slot;
        if (!done && !final) continue;
        const key = `${id}|${b.date}|${k}`;
        if (written.get(key) === rows.length && done) continue;
        ids.push(id); dates.push(b.date); markets.push(m); chunks.push(k); blobs.push(encodeRows(rows)); counts.push([key, rows.length]);
      }
    }
    for (let i = 0; i < ids.length; i += 1000) {
      await pool.query(
        `insert into tas_intraday (instrument_id, session, market, chunk, bars)
         select * from unnest($1::uuid[], $2::date[], $3::text[], $4::int[], $5::bytea[])
         on conflict (instrument_id, session, chunk) do update set bars = excluded.bars, updated_at = now()`,
        [ids.slice(i, i + 1000), dates.slice(i, i + 1000), markets.slice(i, i + 1000), chunks.slice(i, i + 1000), blobs.slice(i, i + 1000)]);
    }
    for (const [key, n] of counts) written.set(key, n);
    if (written.size > 400_000) written.clear();
    stats.flushedRows += ids.length;
    return { rows: ids.length };
  }

  async function prune() {
    const cut = new Date(now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10);
    const r = await pool.query(`delete from tas_intraday where session < $1`, [cut]);
    return { deleted: r.rowCount };
  }

  // -------------------------------------------------------------- read side (API)
  function status() {
    const t = now(), markets = Object.fromEntries(Object.keys(MARKETS).map((m) => [m, marketState(m, lastFeed[m], t)]));
    if (markets.US.open && t - delayedUs < 5 * 60_000 && t - (stockFeedUs || 0) > 3 * 60_000) markets.US = { ...markets.US, live: false, delayed: true, feed: "Yahoo Finance" }; // shares come late; only the index levels are live
    return {
      asOf: t, markets,
      quotes: quotes.size, books: books.size, stats, running, tfs: INTRADAY_TFS,
    };
  }
  /** A price from a free source that runs behind (yahooQuotes.mjs). It never replaces a live one, and no intraday bars are made of it. */
  function setDelayed(id, { price, prevClose, asOf, volume = null, currency = null, open = false, tz, source }) {
    const was = quotes.get(id); if (was && !was.delayed && was.asOf > asOf - 20 * 60_000) return false;
    quotes.set(id, { id, ...quoteFrom({ price, changeFrac: prevClose > 0 ? price / prevClose - 1 : null, ms: asOf, volume, currency }), delayed: true, open, tz, source });
    if (open && marketById.get(id) === "US") delayedUs = now(); return true;
  }
  /** `feedOnly`: live feeds alone, for alerts */
  function getQuotes(ids, { feedOnly = false } = {}) {
    if (!feedOnly) onAsk?.(ids); const out = {};
    for (const id of ids) { const q = quotes.get(id); if (q && !(feedOnly && q.delayed)) out[id] = { ...q, market: marketById.get(id) || null }; }
    return { ...status(), quotes: out };
  }
  async function bars(id, { tf = 5, days = 1 } = {}) {
    const m = marketById.get(id);
    if (!m) return { id, market: null, bars: [], sessions: [], note: "No live feed for this instrument (India and US stocks and ETFs only)." };
    const n = INTRADAY_TFS.includes(Number(tf)) ? Number(tf) : 5;
    const nd = Math.max(1, Math.min(3, Number(days) || 1));
    // no live US feed: Yahoo's own one-minute bars, complete and with volume, up to 20 minutes behind (owner, 30 Dec 2026)
    if (m === "US" && minutes && now() - stockFeedUs > 10 * 60_000) {
      const all = await minutes(id); if (all?.length) { const sessions = all.slice(-nd); return { id, market: m, tf: n, tz: MARKETS[m].tz, feed: "Yahoo Finance, up to 20 minutes behind", delayed: true, sessions: sessions.map((s) => s.date), bars: chartBars(m, sessions, n), quote: quotes.get(id) || null, state: status().markets.US }; }
    }
    const { rows } = await pool.query(
      `select session::text as session, chunk, bars from tas_intraday
        where instrument_id = $1 and session in (select distinct session from tas_intraday where instrument_id = $1 order by session desc limit $2)
        order by session, chunk`, [id, nd]);
    const by = new Map();
    for (const r of rows) { if (!by.has(r.session)) by.set(r.session, []); by.get(r.session).push(...decodeRows(r.bars)); }
    const b = books.get(id);
    if (b?.date) by.set(b.date, mergeRows(by.get(b.date), bookRows(b)));
    const sessions = [...by.keys()].sort().slice(-nd).map((date) => ({ date, rows: by.get(date).sort((x, y) => x[0] - y[0]) }));
    const q = quotes.get(id);
    return {
      id, market: m, tf: n, tz: MARKETS[m].tz, feed: MARKETS[m].feed, sessions: sessions.map((s) => s.date),
      bars: chartBars(m, sessions, n), quote: q || null, state: marketState(m, lastFeed[m], now()),
    };
  }

  // -------------------------------------------------------------- loop
  async function tick() {
    if (running) return;
    running = true;
    try {
      const t = now();
      const anyOpen = Object.keys(MARKETS).some((m) => marketState(m, lastFeed[m], t).open);
      // outside market hours one cheap poll a minute is enough (it still catches a special session's first trades)
      if (!anyOpen && idleChecks++ % 20 !== 0) return;
      await poll();
    } catch (e) { stats.error = e.message; log(`[live] poll failed: ${e.message}`); }
    finally { running = false; }
  }
  async function start() {
    await loadMaps();
    try { await restoreToday(); } catch (e) { log(`[live] restore failed: ${e.message}`); }
    try { await poll(); } catch (e) { log(`[live] first poll failed: ${e.message}`); }
    timer = setInterval(tick, pollMs);
    flushTimer = setInterval(async () => { try { await flush(); } catch (e) { log(`[live] flush failed: ${e.message}`); } }, 5 * 60_000);
    setTimeout(() => prune().catch(() => {}), 60_000);
    setInterval(() => prune().catch(() => {}), 6 * 3600_000).unref?.();
    log(`[live] watching ${marketById.size} India / US instruments (${quotes.size} quotes loaded)`);
  }
  async function stop() {
    clearInterval(timer); clearInterval(flushTimer);
    try { await flush({ final: true }); } catch (e) { log(`[live] final flush failed: ${e.message}`); }
  }
  /** A quote from another source (the FMP index poller). `chg` is a fraction and is used as given. */
  function ingest(id, price, chg, ms, currency = null) {
    if (!(price > 0) || !Number.isFinite(price)) return false;
    const before = seenAt.get(id) || 0;
    onPrice(String(id), price, null, currency, chg, null, ms, true);
    return (seenAt.get(String(id)) || 0) > before;
  }
  return { start, stop, poll, flush, prune, status, getQuotes, bars, loadMaps, restoreToday, ingest, setDelayed, watchAsks: (fn) => { onAsk = fn; }, minutesFrom: (fn) => { minutes = fn; }, _books: books, _quotes: quotes };
}
