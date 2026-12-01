// Live index levels for the markets Kite and Massive do not stream (US and global indices), from FMP (owner, 2026-12-01).
//
// India's indices come through india-live (Kite) into `prices` like every Indian stock. US and global indices have no
// live feed in the heatmap (Massive answers 403 for index data on this plan), so this polls FMP's batch quote once
// every `pollMs` (one request for all of them) and hands each level to the live module as a quote.
//
// Rules: a level is accepted only if it is a positive number and within 25% of the last settled close (a bad print
// must not reach a home page); the change comes from FMP's own previous close, else its stated percentage; an index
// FMP does not answer for is reported by `status()`, never filled from another symbol.
const MASSIVE_TO_FMP = { "I:SPX": "^GSPC", "I:DJI": "^DJI", "I:NDX": "^NDX", "I:COMP": "^IXIC", "I:RUT": "^RUT", "I:VIX": "^VIX" };
const BASE = "https://financialmodelingprep.com/stable";

export function fmpSymbolFor(row) {
  if (row.provider === "fmp" && row.provider_symbol) return row.provider_symbol;
  if (MASSIVE_TO_FMP[row.symbol]) return MASSIVE_TO_FMP[row.symbol];
  if (/^I:/.test(row.symbol)) return null;   // a Massive-only code with no FMP spelling: not guessed
  return row.symbol;
}

/** One FMP quote row -> { price, chg (fraction | null), ms } or null. */
export function parseQuote(q, nowMs = Date.now()) {
  const price = Number(q?.price);
  if (!(price > 0) || !Number.isFinite(price)) return null;
  const prev = Number(q.previousClose);
  const pct = Number(q.changePercentage ?? q.changesPercentage);
  const abs = q.change == null ? NaN : Number(q.change);
  const chg = prev > 0 ? price / prev - 1 : Number.isFinite(pct) ? pct / 100 : Number.isFinite(abs) && price - abs > 0 ? price / (price - abs) - 1 : null;
  const ts = Number(q.timestamp);
  const ms = ts > 1e9 ? (ts < 1e12 ? ts * 1000 : ts) : nowMs;
  return { price, chg, ms };
}

export function createLiveIndices({ pool, live, apiKey, fetchImpl = fetch, log = console.log, now = () => Date.now(), pollMs = 15_000 }) {
  let targets = [], loadedAt = 0, timer = null, running = false, lastLogAt = 0;
  const st = { polls: 0, accepted: 0, rejected: 0, unanswered: [], unmapped: [], lastOkAt: null, error: null };

  async function load() {
    const { rows } = await pool.query(
      `select i.id::text as id, i.symbol, s.provider, s.provider_symbol, r.price_native::float8 as last_close
         from instruments i
         left join instrument_price_source s on s.instrument_id = i.id
         left join returns_latest r on r.instrument_id = i.id
        where i.universe in ('us_indices', 'global_indices') and i.is_active`);
    targets = []; st.unmapped = [];
    for (const r of rows) {
      const sym = fmpSymbolFor(r);
      if (sym) targets.push({ id: r.id, symbol: r.symbol, fmp: sym, last: r.last_close });
      else st.unmapped.push(r.symbol);
    }
    loadedAt = now();
  }

  async function poll() {
    if (!apiKey) { st.error = "FMP_API_KEY not set"; return; }
    if (!targets.length || now() - loadedAt > 3600_000) await load();
    const bySym = new Map(targets.map((t) => [t.fmp, t]));
    const syms = [...bySym.keys()];
    const out = new Map();
    for (let i = 0; i < syms.length; i += 100) {
      const url = `${BASE}/batch-quote?symbols=${encodeURIComponent(syms.slice(i, i + 100).join(","))}&apikey=${apiKey}`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`FMP batch-quote HTTP ${res.status}`);
      const body = await res.json();
      if (!Array.isArray(body)) throw new Error("FMP batch-quote: unexpected answer");
      for (const q of body) if (q?.symbol) out.set(q.symbol, q);
    }
    // batch-quote may not carry every index: ask the index endpoint once for the ones it left out
    if (syms.some((x) => !out.has(x))) {
      try {
        const res = await fetchImpl(`${BASE}/batch-index-quotes?apikey=${apiKey}`, { signal: AbortSignal.timeout(10_000) });
        if (res.ok) { const body = await res.json(); if (Array.isArray(body)) for (const q of body) if (q?.symbol && bySym.has(q.symbol) && !out.has(q.symbol)) out.set(q.symbol, q); }
      } catch { /* the main answer stands */ }
    }
    let acc = 0, rej = 0;
    st.unanswered = [];
    for (const t of targets) {
      const p = parseQuote(out.get(t.fmp), now());
      if (!p) { st.unanswered.push(t.symbol); continue; }
      if (t.last > 0 && Math.abs(p.price / t.last - 1) > 0.25) { rej++; continue; }
      if (live.ingest(t.id, p.price, p.chg, p.ms)) acc++;
    }
    st.polls++; st.accepted += acc; st.rejected += rej; st.lastOkAt = now(); st.error = null;
    if (st.polls === 1 || now() - lastLogAt > 600_000) {
      lastLogAt = now();
      log(`[live-indices] ${targets.length - st.unanswered.length}/${targets.length} answered, ${acc} new, ${rej} refused${st.unanswered.length ? `, no answer: ${st.unanswered.slice(0, 12).join(", ")}` : ""}${st.unmapped.length ? `, unmapped: ${st.unmapped.slice(0, 8).join(", ")}` : ""}`);
    }
  }

  async function tick() {
    if (running) return;
    running = true;
    try { await poll(); } catch (e) { st.error = e.message; log(`[live-indices] ${e.message}`); }
    finally { running = false; }
  }
  function start() {
    if (!apiKey) { log("[live-indices] FMP_API_KEY not set: US / global index levels stay end-of-day"); return; }
    tick(); timer = setInterval(tick, pollMs);
    log(`[live-indices] FMP batch quote every ${pollMs / 1000}s for US and global indices`);
  }
  function stop() { clearInterval(timer); }
  return { start, stop, poll, status: () => ({ ...st, targets: targets.length }) };
}
