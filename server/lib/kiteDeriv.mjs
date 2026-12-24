// Live derivatives feed from Zerodha Kite Connect (owner, 2026-12-04): every future and option Kite lists on
// NSE F&O, BSE F&O, MCX and NSE currency, in one process on the TA server.
//
//   Session  A dedicated Kite Connect app (KITE_DERIV_API_KEY). Its access token is minted by india-live with the
//            web session india-live already opens every morning (/deriv-session, shared secret DERIV_SESSION_SECRET),
//            so XRayDar never logs in to Kite itself and the heatmap's ticker session is never disturbed.
//   Stream   3 WebSocket connections x 3,000 instruments in full mode (depth included): every spot and future, then
//            options around the money (engine/deriv/kiteLive.js planStream). Re-planned every 10 minutes as prices move.
//   Sweep    Every other listed contract is refreshed through the REST /quote endpoint, 500 at a time at Kite's
//            1 request / second limit, so the whole board (about 100,000 contracts) is at most a few minutes old.
//   Stored   tas_deriv_snapshot: each underlying's session (every 15 min and at the close), so BSE / MCX / currency
//            have history and tomorrow's OI change has a base; tas_deriv_series: the minute series (PCR, OI, ATM IV).
//
// Nothing here writes a heatmap-owned table, and the token is never sent to the browser.
import WebSocket from "ws";
import {
  KITE_DERIV_EXCHANGES, parseInstruments, groupUnderlyings, planStream, chunkTokens, parseTicks, quoteToTick, mergeQuote,
  tradeBetween, isBlock, findSweeps, liveDay, liveSummary, seriesPoint, unusualLive, istDate, istMinutes, splitUndKey,
  inContracts,
} from "../../engine/deriv/kiteLive.js";
import { encodeDay, decodeDay } from "../../engine/deriv/codec.js";

const API = "https://api.kite.trade";
const TRADES_PER_CONTRACT = 150, PRINTS_KEEP = 5000, OPTION_PRINTS_KEEP = 30000;
const PRINT_MIN_PREMIUM = 200_000; // ₹2 lakh traded in one print goes on the market tape

export function kiteDerivConfig(e = process.env) {
  return {
    enabled: (e.KITE_DERIV_ENABLED || "true").toLowerCase() !== "false" && !!(e.KITE_DERIV_ACCESS_TOKEN || (e.KITE_DERIV_SESSION_URL && e.DERIV_SESSION_SECRET)),
    apiKey: e.KITE_DERIV_API_KEY || "",
    sessionUrl: e.KITE_DERIV_SESSION_URL || "",
    secret: e.DERIV_SESSION_SECRET || "",
    staticToken: e.KITE_DERIV_ACCESS_TOKEN || "",
    budget: Math.min(9000, Math.max(100, +e.KITE_DERIV_STREAM_BUDGET || 9000)),
  };
}

/** Which exchanges are in session (with a margin before the open for the pre-open sweep). */
export function sessionState(nowMs = Date.now()) {
  const d = new Date(nowMs + 5.5 * 3600_000), wd = d.getUTCDay(), m = istMinutes(nowMs);
  const out = {};
  for (const [x, c] of Object.entries(KITE_DERIV_EXCHANGES)) {
    const tradingDay = wd !== 0 && wd !== 6;
    out[x] = { open: tradingDay && m >= c.open && m <= c.close, pre: tradingDay && m >= c.open - 30 && m < c.open, near: tradingDay && m >= c.open - 45 && m <= c.close + 20 };
  }
  return out;
}

export function createKiteDeriv({ pool, log = console.log, fetchImpl = fetch, cfg = kiteDerivConfig(), now = () => Date.now() }) {
  let session = null, sessionErr = null, sessionTriedAt = 0;
  let inst = null;                          // { contracts, byToken, unds, spots, date, at }
  const quotes = new Map();                 // token -> merged quote / tick
  const prevOi = new Map();                 // token -> OI at the previous close
  const prevPx = new Map();                 // token -> the previous session's close (prevClose once a session is over)
  const trades = new Map();                 // token -> recent trades (streamed contracts)
  const footprint = new Map();              // token -> Map(price -> [buyQty, sellQty])
  const cvd = new Map();                    // token -> signed volume
  let prints = [], optPrints = [];          // market tape (notable prints), option prints for sweep detection
  const series = new Map();                 // und -> [points] (today)
  const summaries = new Map();              // und -> latest liveSummary
  let summariesAt = 0;
  let sockets = [], planned = [], plannedAt = 0, streamSet = new Set();
  let running = false, timers = [], sweepPos = 0, sweepRounds = 0, lastFullSweepAt = 0, lastSweepReqAt = 0, day = null;
  const stats = { ticks: 0, wsMsgs: 0, restReqs: 0, restQuotes: 0, restErrors: 0, lastError: null, snapshots: 0, startedAt: null, lastTickAt: 0, sweepMs: 0 };

  // ------------------------------------------------------------------ session
  const last6am = () => { const t = now(), ist = new Date(t + 5.5 * 3600_000); const d = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 6, 0) - 5.5 * 3600_000; return d > t ? d - 86400_000 : d; };
  async function getSession(force = false) {
    if (cfg.staticToken) return (session = { token: cfg.staticToken, apiKey: cfg.apiKey, at: now(), source: "env" });
    if (!force && session && session.at > last6am()) return session;
    // waiting on a person (the app's one-time Authorize in a browser): ask every 5 minutes, not every minute
    const gap = force ? 20_000 : /one-time Authorize/.test(sessionErr || "") ? 5 * 60_000 : 60_000;
    if (now() - sessionTriedAt < gap && !session) throw new Error(sessionErr || "waiting for the Kite session");
    sessionTriedAt = now();
    try {
      const r = await fetchImpl(`${cfg.sessionUrl}${force ? "?force=1" : ""}`, { headers: { "x-deriv-secret": cfg.secret }, signal: AbortSignal.timeout(90_000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.access_token) throw new Error(j.error || `session service HTTP ${r.status}`);
      const changed = session && session.token !== j.access_token;
      session = { token: j.access_token, apiKey: j.api_key || cfg.apiKey, user: j.user_id, at: Date.parse(j.at) || now(), source: "india-live" };
      sessionErr = null;
      if (changed) { log("[kite-deriv] new access token: reconnecting the stream"); restartSockets(); }
      return session;
    } catch (e) { sessionErr = e.message; throw e; }
  }

  async function kite(path, { text = false, timeout = 30_000 } = {}) {
    const s = await getSession();
    const r = await fetchImpl(`${API}${path}`, { headers: { "X-Kite-Version": "3", Authorization: `token ${s.apiKey}:${s.token}` }, signal: AbortSignal.timeout(timeout) });
    if (r.status === 403) { const j = await r.json().catch(() => ({})); if (j.error_type === "TokenException") { session = null; getSession(true).catch(() => {}); } throw new Error(`Kite ${path.split("?")[0]}: ${j.message || "forbidden"}`); }
    if (r.status === 429) throw new Error("Kite rate limit");
    if (!r.ok) throw new Error(`Kite ${path.split("?")[0]}: HTTP ${r.status}`);
    return text ? r.text() : (await r.json()).data;
  }

  // ------------------------------------------------------------------ instruments and day rollover
  async function loadInstruments() {
    const today = istDate(now());
    const t0 = now();
    const csv = await kite("/instruments", { text: true, timeout: 120_000 });
    const { contracts, spots } = parseInstruments(csv, today);
    const byToken = new Map(contracts.map((c) => [c.token, c]));
    const unds = groupUnderlyings(contracts, spots);
    const spotTokens = new Map();
    for (const u of unds.values()) if (u.spot) spotTokens.set(u.spot.token, u);
    inst = { contracts, byToken, unds, spots, spotTokens, date: today, at: now() };
    log(`[kite-deriv] instruments: ${contracts.length} contracts, ${unds.size} underlyings (${Object.keys(KITE_DERIV_EXCHANGES).map((x) => `${x} ${contracts.filter((c) => c.exch === x).length}`).join(", ")}) in ${now() - t0} ms`);
    if (day !== today) await startDay(today);
  }

  async function startDay(today) {
    day = today;
    trades.clear(); footprint.clear(); cvd.clear(); series.clear(); prints = []; optPrints = [];
    prevOi.clear(); prevPx.clear();
    await loadPrevOi(today).catch((e) => log(`[kite-deriv] previous OI: ${e.message}`));
    await loadSeries(today).catch(() => {});
  }

  /** Previous close OI: our own snapshot of the last session, else NSE's end-of-day chain (NSE F&O only). */
  async function loadPrevOi(today) {
    const key = (und, expiry, strike, cp) => `${und}|${expiry}|${strike ?? "F"}|${cp}`;
    const byKey = new Map();
    for (const c of inst.contracts) byKey.set(key(c.und, c.expiry, c.strike, c.cp), c.token);
    const take = (und, d) => {
      const px = (x) => (x.close > 0 ? x.close : x.settle > 0 ? x.settle : null);
      for (const f of d.futures || []) { const t = byKey.get(key(und, f.expiry, null, 0)); if (!t) continue; if (f.oi != null && !prevOi.has(t)) prevOi.set(t, f.oi); if (px(f) && !prevPx.has(t)) prevPx.set(t, px(f)); }
      for (const o of d.options || []) { const t = byKey.get(key(und, o.expiry, o.strike, o.cp)); if (!t) continue; if (o.oi != null && !prevOi.has(t)) prevOi.set(t, o.oi); if (px(o) && !prevPx.has(t)) prevPx.set(t, px(o)); }
    };
    const { rows } = await pool.query(`select distinct on (und) und, date::text date, kind, spot, lot, data from tas_deriv_snapshot where date < $1 order by und, date desc`, [today]);
    for (const r of rows) take(r.und, inContracts(decodeDay(r)));
    const nse = await pool.query(`select distinct on (und) und, date::text date, kind, spot, lot, data from tas_fo_chain where date < $1 order by und, date desc`, [today]).catch(() => ({ rows: [] }));
    for (const r of nse.rows) take(r.und, decodeDay(r));
    log(`[kite-deriv] previous-session OI for ${prevOi.size} contracts`);
  }

  async function loadSeries(today) {
    const { rows } = await pool.query(`select und, pts from tas_deriv_series where date = $1`, [today]);
    for (const r of rows) series.set(r.und, r.pts || []);
  }

  // ------------------------------------------------------------------ applying ticks and quotes
  function apply(t, src) {
    const prev = quotes.get(t.token);
    const rec = mergeQuote(prev, t, src, now());
    quotes.set(t.token, rec);
    if (src !== "ws" || !inst) return;
    const c = inst.byToken.get(t.token);
    if (!c) return;
    const tr = tradeBetween(prev, rec);
    if (!tr) return;
    let ring = trades.get(t.token);
    if (!ring) trades.set(t.token, (ring = []));
    ring.push(tr); if (ring.length > TRADES_PER_CONTRACT) ring.splice(0, ring.length - TRADES_PER_CONTRACT);
    cvd.set(t.token, (cvd.get(t.token) || 0) + tr.side * tr.qty);
    let fp = footprint.get(t.token);
    if (!fp) footprint.set(t.token, (fp = new Map()));
    const cell = fp.get(tr.px) || [0, 0];
    if (tr.side > 0) cell[0] += tr.qty; else if (tr.side < 0) cell[1] += tr.qty;
    fp.set(tr.px, cell);
    const money = tr.qty * tr.px, block = isBlock(c, tr);
    const p = { ...tr, token: c.token, sym: c.sym, und: c.und, exch: c.exch, expiry: c.expiry, strike: c.strike, cp: c.cp, type: c.type, lots: tr.qty / (c.lot || 1), money, block };
    if (c.cp) { optPrints.push(p); if (optPrints.length > OPTION_PRINTS_KEEP) optPrints = optPrints.slice(-OPTION_PRINTS_KEEP / 2); }
    if (block || (c.cp ? money >= PRINT_MIN_PREMIUM : money >= PRINT_MIN_PREMIUM * 25)) { prints.push(p); if (prints.length > PRINTS_KEEP) prints = prints.slice(-PRINTS_KEEP / 2); }
  }

  // ------------------------------------------------------------------ WebSocket stream
  function refPrice(u) {
    const sq = u.spot && quotes.get(u.spot.token);
    if (sq?.ltp > 0) return sq.ltp;
    for (const f of u.futures) { const q = quotes.get(f.token); if (q?.ltp > 0) return q.ltp; }
    return null;
  }
  function replan() {
    if (!inst) return;
    planned = planStream(inst.unds, refPrice, cfg.budget);
    plannedAt = now();
    streamSet = new Set(planned);
    const chunks = chunkTokens(planned);
    chunks.forEach((tokens, i) => {
      const s = sockets[i];
      if (!s) return;
      const old = new Set(s.tokens), nu = new Set(tokens);
      const add = tokens.filter((t) => !old.has(t)), rem = s.tokens.filter((t) => !nu.has(t));
      s.tokens = tokens;
      if (s.ws?.readyState === WebSocket.OPEN) {
        if (rem.length) s.ws.send(JSON.stringify({ a: "unsubscribe", v: rem }));
        if (add.length) { s.ws.send(JSON.stringify({ a: "subscribe", v: add })); s.ws.send(JSON.stringify({ a: "mode", v: ["full", add] })); }
      }
    });
    if (chunks.length > sockets.length) startSockets();
  }
  function startSockets() {
    if (!session || !planned.length || cfg.stream === false) return;
    const chunks = chunkTokens(planned);
    chunks.forEach((tokens, i) => { if (!sockets[i]) { sockets[i] = { i, tokens, ws: null, connected: false, msgs: 0, lastMsg: 0, retries: 0, closing: false }; openSocket(sockets[i]); } });
  }
  function openSocket(s) {
    if (!session || !running) return;
    s.closing = false;
    const ws = new WebSocket(`wss://ws.kite.trade?api_key=${encodeURIComponent(session.apiKey)}&access_token=${encodeURIComponent(session.token)}`);
    s.ws = ws;
    ws.binaryType = "nodebuffer";
    ws.on("open", () => {
      s.connected = true; s.retries = 0;
      for (const part of chunkTokens(s.tokens, 1000)) { ws.send(JSON.stringify({ a: "subscribe", v: part })); ws.send(JSON.stringify({ a: "mode", v: ["full", part] })); }
      log(`[kite-deriv] stream ${s.i + 1} connected (${s.tokens.length} instruments)`);
    });
    ws.on("message", (data, isBinary) => {
      s.msgs++; s.lastMsg = now(); stats.wsMsgs++;
      if (!isBinary) { try { const j = JSON.parse(data.toString()); if (j.type === "error") { stats.lastError = `stream: ${j.data}`; log(`[kite-deriv] stream ${s.i + 1}: ${j.data}`); } } catch { /* ignore */ } return; }
      if (data.length < 2) return; // heartbeat
      const ticks = parseTicks(data);
      stats.ticks += ticks.length; if (ticks.length) stats.lastTickAt = now();
      for (const t of ticks) apply(t, "ws");
    });
    ws.on("unexpected-response", (_req, res) => { stats.lastError = `stream ${s.i + 1}: HTTP ${res.statusCode}`; if (res.statusCode === 403) { session = null; getSession(true).catch(() => {}); } });
    ws.on("error", (e) => { stats.lastError = `stream ${s.i + 1}: ${e.message}`; });
    ws.on("close", () => {
      s.connected = false;
      if (s.closing || !running) return;
      s.retries++;
      const wait = Math.min(60_000, 2000 * 2 ** Math.min(5, s.retries));
      setTimeout(() => { if (running && !s.closing && wantStream()) openSocket(s); }, wait);
    });
  }
  function closeSockets() { for (const s of sockets) { s.closing = true; try { s.ws?.close(); } catch { /* ignore */ } } sockets = []; }
  function restartSockets() { closeSockets(); if (wantStream()) startSockets(); }
  const wantStream = () => Object.values(sessionState(now())).some((x) => x.near);

  // ------------------------------------------------------------------ REST sweep (everything not streamed)
  // Kite takes instruments as tokens or EXCHANGE:SYMBOL. Tokens keep 500 per request inside URL limits; if Kite
  // refuses them the sweep switches to symbols in batches of 200.
  let quoteMode = "token";
  const batchSize = () => (quoteMode === "token" ? 500 : 200);
  async function quoteBatch(cs) {
    const wait = 1050 - (now() - lastSweepReqAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastSweepReqAt = now();
    stats.restReqs++;
    const q = cs.map((c) => (quoteMode === "token" ? `i=${c.token}` : `i=${encodeURIComponent(`${c.exch}:${c.sym}`)}`)).join("&");
    let data;
    try { data = await kite(`/quote?${q}`); }
    catch (e) { if (quoteMode === "token" && !/rate limit|session|Token/i.test(e.message)) { quoteMode = "symbol"; log(`[kite-deriv] quotes by token refused (${e.message}); using symbols`); } throw e; }
    const vals = Object.values(data || {});
    if (quoteMode === "token" && cs.length >= 20 && vals.length === 0) { quoteMode = "symbol"; log("[kite-deriv] quotes by token returned nothing; using symbols"); }
    for (const v of vals) { apply(quoteToTick(v), "rest"); stats.restQuotes++; }
  }
  /** One step of the sweep: spots and futures first on every round, then the next 500 options in turn. */
  async function sweepStep(onlyUnstreamed) {
    if (!inst) return;
    const ss = sessionState(now());
    const anyNear = Object.values(ss).some((x) => x.near);
    const live = (x) => ss[x]?.near || !anyNear; // nothing in session: one round over everything so the board shows the last values
    const spotsFut = [];
    if (sweepPos === 0) {
      for (const u of inst.unds.values()) if (live(u.exch)) {
        if (u.spot && !(onlyUnstreamed && streamSet.has(u.spot.token))) spotsFut.push({ token: u.spot.token, exch: KITE_DERIV_EXCHANGES[u.exch].spot, sym: u.spot.sym });
        for (const f of u.futures) if (!(onlyUnstreamed && streamSet.has(f.token))) spotsFut.push(f);
      }
      for (let i = 0; i < spotsFut.length; i += batchSize()) await quoteBatch(spotsFut.slice(i, i + batchSize()));
    }
    const opts = inst.contracts.filter((c) => c.cp && live(c.exch) && !(onlyUnstreamed && streamSet.has(c.token)));
    if (!opts.length) { sweepPos = 0; return; }
    if (sweepPos === 0) stats.sweepStart = now();
    const n = batchSize(), part = opts.slice(sweepPos, sweepPos + n);
    if (part.length) await quoteBatch(part);
    sweepPos += n;
    if (sweepPos >= opts.length) { sweepPos = 0; sweepRounds++; lastFullSweepAt = now(); stats.sweepMs = now() - (stats.sweepStart || now()); }
  }

  // ------------------------------------------------------------------ minute series and snapshots
  // Outside an exchange's session the board is the LAST session's: evaluate it at that session's close, so volume,
  // "traded today" and time to expiry refer to the session the prices come from (not an empty Saturday).
  const lastSess = {};                      // exch -> { date, at } of the latest session seen in the quotes
  function findLastSessions() {
    if (!inst) return;
    const best = {};
    for (const c of inst.contracts) { const q = quotes.get(c.token); if (q?.ltt && (!best[c.exch] || q.ltt > best[c.exch])) best[c.exch] = q.ltt; }
    for (const [x, ltt] of Object.entries(best)) {
      const date = istDate(ltt), c = KITE_DERIV_EXCHANGES[x];
      const hm = `${String(Math.floor(c.close / 60)).padStart(2, "0")}:${String(c.close % 60).padStart(2, "0")}`;
      lastSess[x] = { date, at: Math.min(now(), Date.parse(`${date}T${hm}:00+05:30`)) };
    }
  }
  function refNow(exch) { return sessionState(now())[exch]?.near || !lastSess[exch] ? now() : lastSess[exch].at; }
  function liveDayOf(und) {
    const u = inst?.unds.get(und);
    if (!u) return null;
    const pm = new Map();
    for (const c of [...u.futures, ...u.options]) { const v = prevOi.get(c.token); if (v != null) pm.set(c.token, v); }
    const closed = !sessionState(now())[u.exch]?.near && !!lastSess[u.exch];
    return liveDay(u, quotes, pm, refNow(u.exch), { closed, prevPx });
  }
  function refreshSummaries(force = false) {
    if (!inst || (!force && now() - summariesAt < 4000)) return;
    summariesAt = now();
    for (const und of inst.unds.keys()) { const d = liveDayOf(und); if (d) summaries.set(und, liveSummary(d)); }
  }
  function sampleSeries() {
    if (!inst) return;
    const ss = sessionState(now()), t = now();
    refreshSummaries(true);
    for (const [und, s] of summaries) {
      const ex = inst.unds.get(und)?.exch;
      if (!ss[ex]?.open || !(s.spot > 0)) continue;
      let pts = series.get(und);
      if (!pts) series.set(und, (pts = []));
      pts.push(seriesPoint(s, t));
    }
  }
  async function saveSeries() {
    const d = day; if (!d || !series.size) return;
    const rows = [...series].filter(([, p]) => p.length);
    for (let i = 0; i < rows.length; i += 100) {
      const part = rows.slice(i, i + 100);
      const vals = part.map((_, j) => `($${j * 3 + 1}, $${j * 3 + 2}::date, $${j * 3 + 3}::jsonb, now())`).join(",");
      await pool.query(`insert into tas_deriv_series (und, date, pts, updated_at) values ${vals} on conflict (und, date) do update set pts = excluded.pts, updated_at = now()`, part.flatMap(([und, p]) => [und, d, JSON.stringify(p)]));
    }
  }
  /** Store each underlying's session (exchanges in session, or at their close). */
  async function saveSnapshots(exchanges) {
    if (!inst) return;
    const list = [...inst.unds.values()].filter((u) => exchanges.includes(u.exch));
    let n = 0;
    for (let i = 0; i < list.length; i += 25) {
      const part = list.slice(i, i + 25).map((u) => ({ u, d: liveDayOf(u.und) })).filter((x) => x.d?.spot > 0 && x.d.options.concat(x.d.futures).some((o) => o.oi != null));
      if (!part.length) continue;
      const vals = part.map((_, j) => `($${j * 7 + 1}, $${j * 7 + 2}, $${j * 7 + 3}::date, $${j * 7 + 4}, $${j * 7 + 5}, $${j * 7 + 6}, $${j * 7 + 7}::jsonb, now())`).join(",");
      const params = part.flatMap(({ u, d }) => [u.und, u.exch, d.date, u.kind, d.spot, u.lot, JSON.stringify({ ...encodeDay(d), spotEstimated: d.spotEstimated || undefined, live: true })]);
      await pool.query(`insert into tas_deriv_snapshot (und, exch, date, kind, spot, lot, data, updated_at) values ${vals} on conflict (und, date) do update set spot = excluded.spot, lot = excluded.lot, data = excluded.data, updated_at = now()`, params);
      n += part.length;
    }
    stats.snapshots += n;
    if (n) log(`[kite-deriv] stored ${n} sessions (${exchanges.join(", ")})`);
  }

  // ------------------------------------------------------------------ main loop
  let lastLogged = "", lastLoggedAt = 0;
  let lastSnap = {}, closedSaved = {}, lastSeriesSave = 0, busy = false, lastSessionCheck = 0, offSavedRound = -1, offSaved = {};
  async function tick() {
    if (busy || !running) return;
    busy = true;
    try {
      const ss = sessionState(now()), m = istMinutes(now()), today = istDate(now());
      const anyNear = Object.values(ss).some((x) => x.near);
      if (!anyNear && inst && inst.date === today && lastFullSweepAt > 0) { if (sockets.length) closeSockets(); return; }
      if (!inst || inst.date !== today) { if (m < 8 * 60 + 30 && inst) return; await loadInstruments(); sweepPos = 0; }
      if (now() - lastSessionCheck > 10 * 60_000) { lastSessionCheck = now(); await getSession().catch(() => {}); }
      // before the plan exists, quote spots and futures so the plan knows where the money is
      if (!planned.length || now() - plannedAt > 10 * 60_000) { if (!planned.length) { sweepPos = 0; await sweepStep(false); } replan(); if (anyNear) startSockets(); }
      if (anyNear && !sockets.length) startSockets();
      // pre-open: the OI on the board is the previous close's, which is tomorrow's OI-change base
      for (const [x, st] of Object.entries(ss)) if (st.pre) for (const c of inst.contracts) if (c.exch === x && !prevOi.has(c.token)) { const q = quotes.get(c.token); if (q?.oi != null) prevOi.set(c.token, q.oi); }
      // REST sweep: before the first full round take everything (circuits, depth of streamed contracts too)
      await sweepStep(sweepRounds > 0);
      if (now() - lastSeriesSave > 5 * 60_000) { lastSeriesSave = now(); await saveSeries().catch((e) => log(`[kite-deriv] series save: ${e.message}`)); }
      // off-hours: once the first full round is in, store the last session of every exchange (once per session date),
      // with the OI-change base taken from the session BEFORE it
      if (!anyNear && sweepRounds > 0 && offSavedRound !== sweepRounds) {
        offSavedRound = sweepRounds; findLastSessions();
        const dates = Object.values(lastSess).map((x) => x.date).sort();
        if (dates.length && dates[0] < today) { prevOi.clear(); prevPx.clear(); await loadPrevOi(dates[0]).catch((e) => log(`[kite-deriv] previous OI: ${e.message}`)); }
        const todo = Object.keys(lastSess).filter((x) => offSaved[x] !== lastSess[x].date);
        if (todo.length) { await saveSnapshots(todo).catch((e) => log(`[kite-deriv] last-session snapshot: ${e.message}`)); todo.forEach((x) => { offSaved[x] = lastSess[x].date; }); }
        summariesAt = 0; refreshSummaries(true);
      }
      const openEx = Object.entries(ss).filter(([, s]) => s.open).map(([x]) => x);
      const due = openEx.filter((x) => now() - (lastSnap[x] || 0) > 15 * 60_000);
      if (due.length && sweepRounds > 0) { due.forEach((x) => { lastSnap[x] = now(); }); await saveSnapshots(due).catch((e) => log(`[kite-deriv] snapshot: ${e.message}`)); }
      // after each exchange's close: one more full round, then the closing snapshot (once a day)
      for (const [x, c] of Object.entries(KITE_DERIV_EXCHANGES)) {
        if (m > c.close + 5 && ss[x].near && closedSaved[x] !== today && lastFullSweepAt > 0 && now() - lastFullSweepAt < 60_000) { closedSaved[x] = today; await saveSnapshots([x]).catch((e) => log(`[kite-deriv] closing snapshot: ${e.message}`)); await saveSeries().catch(() => {}); }
      }
    } catch (e) {
      stats.restErrors++; stats.lastError = e.message;
      if (e.message !== lastLogged || now() - lastLoggedAt > 10 * 60_000) { lastLogged = e.message; lastLoggedAt = now(); log(`[kite-deriv] ${e.message}`); }
      await new Promise((r) => setTimeout(r, session ? 5000 : 30_000));
    } finally { busy = false; }
  }

  function start() {
    if (!cfg.enabled || running) return false;
    running = true; stats.startedAt = new Date(now()).toISOString();
    const loop = async () => { if (!running) return; await tick(); timers[0] = setTimeout(loop, 200); };
    loop();
    timers[1] = setInterval(() => { if (Object.values(sessionState(now())).some((x) => x.open)) sampleSeries(); }, 60_000);
    log("[kite-deriv] started");
    return true;
  }
  function stop() { running = false; clearTimeout(timers[0]); clearInterval(timers[1]); closeSockets(); }

  // ------------------------------------------------------------------ reads for the routes
  const need = () => { if (!inst) throw Object.assign(new Error(cfg.enabled ? (sessionErr ? `Live derivatives feed not ready: ${sessionErr}` : "Live derivatives feed is starting") : "Live derivatives feed is not configured"), { status: 503 }); };
  function status() {
    const ss = sessionState(now());
    const byEx = {};
    if (inst) for (const x of Object.keys(KITE_DERIV_EXCHANGES)) {
      const cs = inst.contracts.filter((c) => c.exch === x);
      byEx[x] = { name: KITE_DERIV_EXCHANGES[x].name, contracts: cs.length, futures: cs.filter((c) => c.type === "FUT").length, options: cs.filter((c) => c.cp).length, underlyings: [...inst.unds.values()].filter((u) => u.exch === x).length, streamed: cs.filter((c) => streamSet.has(c.token)).length, quoted: cs.filter((c) => quotes.has(c.token)).length, ...ss[x] };
    }
    return {
      enabled: cfg.enabled, connected: !!inst && !!session, session: session ? { source: session.source, user: session.user || null, since: new Date(session.at).toISOString() } : null, sessionError: sessionErr,
      instrumentsAt: inst ? new Date(inst.at).toISOString() : null, day, exchanges: byEx,
      stream: { connections: sockets.map((s) => ({ n: s.i + 1, connected: s.connected, instruments: s.tokens.length, lastMsgAgoSec: s.lastMsg ? Math.round((now() - s.lastMsg) / 1000) : null })), planned: planned.length, budget: cfg.budget, ticks: stats.ticks, lastTickAgoSec: stats.lastTickAt ? Math.round((now() - stats.lastTickAt) / 1000) : null },
      sweep: { rounds: sweepRounds, position: sweepPos, lastFullAgoSec: lastFullSweepAt ? Math.round((now() - lastFullSweepAt) / 1000) : null, lastRoundSec: stats.sweepMs ? Math.round(stats.sweepMs / 1000) : null, requests: stats.restReqs, quotes: stats.restQuotes, errors: stats.restErrors },
      tape: { prints: prints.length, optionPrints: optPrints.length, contractsWithTrades: trades.size },
      prevOiContracts: prevOi.size, snapshotsStored: stats.snapshots, lastError: stats.lastError,
    };
  }
  function underlyings() {
    need(); refreshSummaries();
    return [...summaries.values()].map((s) => ({ ...s, streamed: inst.unds.get(s.und)?.futures.some((f) => streamSet.has(f.token)) || false }));
  }
  function chain(und) { need(); const d = liveDayOf(und); if (!d) throw Object.assign(new Error(`no contracts for ${und}`), { status: 404 }); return d; }
  function contract(token) {
    need();
    const c = inst.byToken.get(+token) || null;
    const q = quotes.get(+token) || null;
    if (!c && !q) throw Object.assign(new Error("unknown contract"), { status: 404 });
    const fp = footprint.get(+token);
    return { contract: c, quote: q, streamed: streamSet.has(+token), prevOi: prevOi.get(+token) ?? null, trades: (trades.get(+token) || []).slice().reverse(), cvd: cvd.get(+token) ?? null, footprint: fp ? [...fp].map(([px, [b, s]]) => ({ px, buy: b, sell: s })).sort((a, b) => b.px - a.px) : [] };
  }
  function tape({ und = null, limit = 300, blocksOnly = false, cp = null } = {}) {
    need();
    let p = prints;
    if (und) p = p.filter((x) => x.und === und);
    if (blocksOnly) p = p.filter((x) => x.block);
    if (cp) p = p.filter((x) => x.cp === cp);
    const since = now() - 30 * 60_000;
    const sw = findSweeps(optPrints.filter((x) => x.t >= since && (!und || x.und === und)));
    return { prints: p.slice(-limit).reverse(), sweeps: sw.slice(0, 100), streamed: planned.length, note: "Prints are seen on streamed contracts only (the nearest strikes and every future); side is classified from the previous best bid / ask, else by the tick rule." };
  }
  function futures() {
    need();
    const out = [];
    for (const u of inst.unds.values()) {
      if (!u.futures.length) continue;
      const day = liveDayOf(u.und), sq = u.spot ? quotes.get(u.spot.token) : null;
      for (const f of day.futures) {
        const c = inst.byToken.get(f.token) || {}, q = quotes.get(f.token) || {};
        const best = { bid: q.depth?.b?.[0]?.[1] > 0 ? q.depth.b[0][0] : null, ask: q.depth?.s?.[0]?.[1] > 0 ? q.depth.s[0][0] : null };
        out.push({ und: u.und, exch: u.exch, name: u.name, kind: u.kind, token: f.token, sym: f.sym, expiry: f.expiry, lot: c.lot, ltp: f.close, prevClose: f.prevClose, chg: f.close > 0 && f.prevClose > 0 ? f.close / f.prevClose - 1 : null, open: f.open, high: f.high, low: f.low, vol: f.vol, atp: f.atp, oi: f.oi, chgOi: f.chgOi, oiH: f.oiH, oiL: f.oiL, units: day.units, ...best, totBuy: f.totBuy, totSell: f.totSell, ltt: f.ltt, uc: f.uc, lc: f.lc, spot: sq?.ltp ?? null, basis: sq?.ltp > 0 && f.close > 0 ? f.close / sq.ltp - 1 : null, streamed: streamSet.has(f.token), at: f.at });
      }
    }
    return out;
  }
  function unusual({ exch = null, limit = 400 } = {}) {
    need();
    const out = [];
    for (const u of inst.unds.values()) { if (exch && u.exch !== exch) continue; const d = liveDayOf(u.und); if (d) out.push(...unusualLive(d)); }
    return out.sort((a, b) => b.premium - a.premium).slice(0, limit);
  }
  async function seriesOf(und, date) {
    const today = istDate(now());
    if (!date || date === today) return { date: today, pts: series.get(und) || [] };
    const { rows } = await pool.query(`select pts from tas_deriv_series where und = $1 and date = $2`, [und, date]);
    return { date, pts: rows[0]?.pts || [] };
  }
  const histCache = new Map(); let lastHist = 0;
  async function candles(token, { interval = "minute", days = 1, oi = true } = {}) {
    const okI = ["minute", "3minute", "5minute", "10minute", "15minute", "30minute", "60minute", "day"];
    if (!okI.includes(interval)) throw Object.assign(new Error("bad interval"), { status: 400 });
    const span = Math.min(interval === "day" ? 2000 : interval === "minute" ? 30 : 100, Math.max(1, +days || 1));
    const key = `${token}|${interval}|${span}`, hit = histCache.get(key);
    if (hit && now() - hit.at < 30_000) return hit.v;
    const wait = 340 - (now() - lastHist); if (wait > 0) await new Promise((r) => setTimeout(r, wait)); lastHist = now();
    const fmt = (ms) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 19).replace("T", "+");
    const to = now(), from = to - span * 86400_000;
    const data = await kite(`/instruments/historical/${+token}/${interval}?from=${fmt(from)}&to=${fmt(to)}${oi ? "&oi=1" : ""}`);
    const v = { token: +token, interval, candles: (data?.candles || []).map((c) => ({ t: Date.parse(String(c[0]).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")), o: c[1], h: c[2], l: c[3], c: c[4], v: c[5], oi: c[6] ?? null })) };
    histCache.set(key, { at: now(), v }); if (histCache.size > 500) histCache.delete(histCache.keys().next().value);
    return v;
  }
  async function snapshotDates(und) { const { rows } = await pool.query(`select date::text d from tas_deriv_snapshot where und = $1 order by date`, [und]); return rows.map((r) => r.d); }
  async function snapshot(und, date) {
    const { rows } = await pool.query(`select und, date::text date, kind, spot, lot, data from tas_deriv_snapshot where und = $1 and date = $2`, [und, date]);
    if (!rows[0]) throw Object.assign(new Error("no stored session"), { status: 404 });
    const d = inContracts(decodeDay(rows[0])); const { exch } = splitUndKey(und);
    return { ...d, exch };
  }
  async function snapshotUnderlyings() { const { rows } = await pool.query(`select und, exch, kind, max(date)::text latest, count(*)::int sessions from tas_deriv_snapshot group by und, exch, kind order by und`); return rows; }

  return { start, stop, status, underlyings, chain, contract, tape, futures, unusual, series: seriesOf, candles, snapshotDates, snapshot, snapshotUnderlyings, reconnect: async () => { session = null; await getSession(true); restartSockets(); return status(); }, _test: { apply, quotes, prevOi, tick: async () => { running = true; await tick(); }, get inst() { return inst; }, set inst(v) { inst = v; } } };
}
