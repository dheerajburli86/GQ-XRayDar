// Delayed prices for shares and ETFs outside India, from Yahoo Finance (owner, 30 Dec 2026: "for the global portfolio even a delayed quote is good"). There is no paid feed for them.
// Only what somebody holds or watches, or has on the screen now, is asked for: 20 to a request, once a minute while that exchange trades. Prices are at most about 20 minutes behind and are always
// shown as delayed. A price is taken only when Yahoo's previous close, or the price, agrees with the close we store (another company under the same ticker, or another unit, is refused).
import { yahooSymbols } from "../../engine/reference/yahooSymbol.js";
import { majorCurrency } from "../../engine/fx.js";
import { sessionSlot } from "../../engine/intraday.js";
export const YAHOO = "Yahoo Finance"; const LATE = 25 * 60_000, near = (a, b) => a > 0 && b > 0 && Math.abs(a / b - 1) < 0.1;

/** Yahoo's answer for one symbol -> {price, prev, ms, open, start, end, tz, currency, volume}, or null */
export function readSpark(meta, now = Date.now()) {
  const price = Number(meta?.regularMarketPrice), ms = Number(meta?.regularMarketTime) * 1000, r = meta?.currentTradingPeriod?.regular; if (!(price > 0) || !(ms > 0)) return null;
  const start = Number(r?.start) * 1000 || 0, end = Number(r?.end) * 1000 || 0, prev = Number(meta.previousClose ?? meta.chartPreviousClose);
  // a holiday still has a trading period: the exchange counts as open only when a trade of this session has come. The last delayed trades arrive after the bell
  return { price, prev: prev > 0 ? prev : null, ms, start, end, open: now >= start && now < end + 20 * 60_000 && ms >= start, tz: meta.exchangeTimezoneName || "UTC", currency: meta.currency || null, volume: Number(meta.regularMarketVolume) || null };
}

/** Yahoo's one-minute chart -> [{date, rows: [[slot, o, h, l, c, v]]}], oldest first, regular hours only. Empty minutes are left out; the closing print joins the last minute. */
export function readMinutes(r, market) {
  const q = r?.indicators?.quote?.[0], days = new Map(); if (!q) return [];
  (r.timestamp || []).forEach((t, i) => {
    const [o, h, l, c] = [q.open?.[i], q.high?.[i], q.low?.[i], q.close?.[i]], s = sessionSlot(market, t * 1000); if (!s || ![o, h, l, c].every((x) => x > 0)) return;
    if (!days.has(s.date)) days.set(s.date, new Map()); const d = days.get(s.date), was = d.get(s.slot), v = q.volume?.[i] || 0;
    d.set(s.slot, was ? [s.slot, was[1], Math.max(was[2], h), Math.min(was[3], l), c, was[5] + v] : [s.slot, o, h, l, c, v]);
  });
  return [...days].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, m]) => ({ date, rows: [...m.values()].sort((a, b) => a[0] - b[0]) }));
}

export function createYahooQuotes({ pool, live, fetchImpl = fetch, log = console.log, now = () => Date.now(), everyMs = 10_000, max = 1500 }) {
  const targets = new Map(), asked = new Map(); let held = new Set(), heldAt = 0, timer = null, busy = false, pause = 0, said = 0;
  const st = { answered: 0, refused: [], requests: 0, lastOkAt: null, error: null };

  async function readHeld() {
    const { rows } = await pool.query(`select distinct id from (
      select substr(t->>'ref', 3) id from tas_user_doc d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.value) = 'array' then d.value else '[]' end) p cross join lateral jsonb_array_elements(case when jsonb_typeof(p->'txs') = 'array' then p->'txs' else '[]' end) t where d.key = 'portfolios' and t->>'ref' like 's:%'
      union all select x from tas_user_doc d cross join lateral jsonb_each(case when jsonb_typeof(d.value) = 'object' then d.value else '{}' end) w cross join lateral jsonb_array_elements_text(case when jsonb_typeof(w.value->'ids') = 'array' then w.value->'ids' else '[]' end) x where d.key = 'watchlists') z where id ~* '^[0-9a-f-]{36}$'`);
    held = new Set(rows.map((r) => r.id)); heldAt = now();
  }
  /** somebody has these on the screen */
  function ask(ids) { if (ids.length > 400) return; const t = now(); for (const id of ids) asked.set(id, t); }
  async function learn(ids) {
    const { rows } = await pool.query(`select i.id::text id, i.symbol, i.country, i.universe, i.currency, r.price_native::float8 last from instruments i left join returns_latest r on r.instrument_id = i.id where i.id = any($1::uuid[])`, [ids]);
    for (const r of rows) { const was = targets.get(r.id), names = yahooSymbols(r); targets.set(r.id, { ...(was || { at: 0, nth: 0, end: 0, start: 0 }), id: r.id, names, last: r.last, currency: r.currency, learnt: now() }); }
    for (const id of ids) if (!targets.has(id)) targets.set(id, { id, names: [], learnt: now() });
  }
  function wait(x, t) { // how long until this one is asked again
    if (x.miss >= 1) return 6 * 3600_000; if (!x.at) return 0; if (x.start && t < x.start) return Math.min(x.start + 60_000 - x.at, 3600_000); if (t < x.end + LATE) return 60_000; return 600_000;
  }
  async function get(batch) {
    st.requests++; const res = await fetchImpl(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${batch.map((x) => encodeURIComponent(x.names[x.nth])).join(",")}&range=1d&interval=1d`, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok && res.status !== 404) { if ([401, 403, 429].includes(res.status)) pause = now() + 15 * 60_000; throw new Error(`Yahoo answered HTTP ${res.status}`); }
    const by = new Map(((res.status === 404 ? null : await res.json()) /* 404 = it knows none of these */?.spark?.result || []).map((r) => [r.symbol, r.response?.[0]?.meta])), t = now();
    for (const x of batch) {
      const q = readSpark(by.get(x.names[x.nth]), t), ok = q && majorCurrency(q.currency).major === majorCurrency(x.currency).major && (near(q.prev, x.last) || near(q.price, x.last)); x.at = t;
      if (!ok) { if (x.nth + 1 < x.names.length) { x.nth++; x.at = 0; } else { x.nth = 0; x.miss = (x.miss || 0) + 1; st.refused = [...st.refused.filter((s) => s !== x.names[0]), x.names[0]].slice(-40); } continue; }
      x.miss = 0; x.start = q.start; x.end = q.end; st.answered++;
      live.setDelayed(x.id, { price: q.price, prevClose: q.prev, asOf: q.ms, volume: q.volume, currency: x.currency, open: q.open, tz: q.tz, source: YAHOO });
    }
    st.lastOkAt = t; st.error = null;
  }
  async function tick() {
    if (busy || now() < pause) return; busy = true;
    try {
      const t = now(); if (t - heldAt > 600_000) await readHeld(); for (const [id, a] of asked) if (t - a > 600_000) asked.delete(id);
      const want = [...new Set([...held, ...asked.keys()])].slice(0, max), fresh = want.filter((id) => !targets.has(id) || t - targets.get(id).learnt > 3600_000); if (fresh.length) await learn(fresh);
      const due = want.map((id) => targets.get(id)).filter((x) => x?.names.length && x.last > 0 && t - x.at >= wait(x, t)).slice(0, 400);
      for (let i = 0; i < due.length && now() >= pause; i += 20) { try { await get(due.slice(i, i + 20)); } catch (e) { st.error = e.message; for (const x of due.slice(i, i + 20)) x.at = now(); log(`[yahoo] ${e.message}`); } }
      if (due.length && t - said > 3600_000) { said = t; log(`[yahoo] ${want.length} wanted, ${due.length} asked, ${st.answered} answers so far${st.refused.length ? `, not used: ${st.refused.slice(-12).join(", ")}` : ""}`); }
    } catch (e) { st.error = e.message; log(`[yahoo] ${e.message}`); } finally { busy = false; }
  }
  const charts = new Map(); // id -> {at, data} | {at, busy}: somebody looks at the intraday chart
  /** One-minute bars of the last five sessions of a US share, or null when Yahoo has none for it. Kept for a minute, so many viewers cost one request. */
  async function minutes(id, market = "US") {
    const c = charts.get(id), t = now(); if (c && t - c.at < 55_000) return c.data; if (t < pause) return c?.data || null;
    const data = (async () => {
      if (!targets.has(id) || t - targets.get(id).learnt > 3600_000) await learn([id]); const x = targets.get(id); if (!x?.names.length || !(x.last > 0)) return null;
      st.requests++; const res = await fetchImpl(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(x.names[x.nth])}?interval=1m&range=5d&includePrePost=false`, { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(12_000) });
      if ([401, 403, 429].includes(res.status)) pause = now() + 15 * 60_000; if (!res.ok) { if (res.status === 404) return null; throw new Error(`Yahoo answered HTTP ${res.status}`); }
      const r = (await res.json())?.chart?.result?.[0], m = r?.meta; // the same check as for a price: another company under this ticker is refused
      return m && majorCurrency(m.currency).major === majorCurrency(x.currency).major && (near(m.previousClose, x.last) || near(m.regularMarketPrice, x.last)) ? readMinutes(r, market) : null;
    })().catch((e) => { log(`[yahoo] chart: ${e.message}`); return c?.data || null; });
    if (charts.size > 200) charts.delete(charts.keys().next().value); charts.delete(id); charts.set(id, { at: t, data }); return data;
  }
  return { ask, minutes, tick, start() { setTimeout(tick, 15_000).unref?.(); timer = setInterval(tick, everyMs); timer.unref?.(); }, stop() { clearInterval(timer); }, status: () => ({ ...st, held: held.size, asked: asked.size, targets: targets.size }) };
}
