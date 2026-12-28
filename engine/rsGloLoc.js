// RS GloLoc Umbrella Strategy (Relative Strength + GLOCOM / LOCOM), Shankar Sir's coding instructions RSGL-DB-V1.2-24DEC2026
// (rules and targets identical to v1.1 of 23 Dec 2026; V1.2 fixed the names and the order of the seven sub-strategies).
// A line-by-line port of the specification's reference Python: the same EMA recursion (pandas ewm, adjust=False,
// NaN handling included), the same rank(pct=True, average), the same order of tests in the state machine.
// Do not "improve" anything here: the rule is that production equals the verified back-test. NaN = pandas NaN.
//
// Layer 1  sectors / countries against their rated peers    -> layer1Universe(), layer1Backtest()
// Layer 2  top-3 stocks inside each active sector           -> weeklySnapshot(), stockPipeline(), runStockLayer(), backtestStocks()
// Section 1.5 data cleaning, in the specification's order   -> cleanGlitchWeeks (rule 4), sparseRows (3), cleanSpecialSessions (1), carryForward (2)

export const RSGL_VERSION = "1.4";
/** Last week of the back-test behind the targets ("8 Jan 2010 - 11 Dec 2026", report of 22 Dec 2026). */
export const RSGL_TARGET_TO = "2026-12-11";
export const FAST_SPANS = [3, 5, 8, 10, 12, 15];      // Yellow averages
export const SLOW_SPANS = [30, 35, 40, 45, 50, 60];   // Red averages
export const COST_RT = 0.003;                         // 30 bps on one-way turnover
export const LIQ_FLOOR = { india: 25e7, us: 50e6, global: 50e6 };
export const MARKET_REF = { india: "^CRSLDX", us: "^GSPC", global: "ACWI" };
const isN = Number.isNaN;
const num = (v) => (v == null || !Number.isFinite(+v) ? NaN : +v);
const clip = (v, lo, hi) => (isN(v) ? NaN : Math.min(hi, Math.max(lo, v)));
export const clipRet = (v) => clip(isN(num(v)) ? 0 : num(v), -0.3, 0.3);

// ------------------------------------------------------------------ pandas equivalents
/** Series.ewm(alpha, adjust=False, min_periods).mean(), ignore_na=False. */
export function ewm(x, alpha, minPeriods = 0) {
  const out = new Array(x.length).fill(NaN);
  let w = NaN, old = 1, n = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], ok = !isN(v);
    if (ok) n++;
    if (!isN(w)) {
      old *= 1 - alpha;
      if (ok) { if (w !== v) w = (old * w + alpha * v) / (old + alpha); old = 1; }
    } else if (ok) w = v;
    if (n >= Math.max(minPeriods, 1)) out[i] = w;
  }
  return out;
}
export const ewmSpan = (x, span) => ewm(x, 2 / (span + 1));

/** Equal-weight mean of the EMAs of `spans` (a missing EMA is skipped, as DataFrame.mean does). */
export function mmaAvg(x, spans) {
  const es = spans.map((s) => ewmSpan(x, s));
  return x.map((_, i) => { let s = 0, n = 0; for (const e of es) if (!isN(e[i])) { s += e[i]; n++; } return n ? s / n : NaN; });
}

export function wilderRsi14(x) {
  const d = x.map((v, i) => (i ? v - x[i - 1] : NaN));
  const gain = ewm(d.map((v) => (isN(v) ? NaN : Math.max(v, 0))), 1 / 14, 14);
  const loss = ewm(d.map((v) => (isN(v) ? NaN : Math.max(-v, 0))), 1 / 14, 14);
  return x.map((_, i) => (loss[i] === 0 || isN(loss[i]) ? NaN : 100 - 100 / (1 + gain[i] / loss[i])));
}

/** rank(pct=True, method="average") of the values that are not NaN. */
export function pctRank(vals) {
  const ix = vals.map((v, i) => i).filter((i) => !isN(vals[i])).sort((a, b) => vals[a] - vals[b]);
  const out = new Array(vals.length).fill(NaN), n = ix.length;
  for (let a = 0; a < n;) {
    let b = a; while (b + 1 < n && vals[ix[b + 1]] === vals[ix[a]]) b++;
    for (let k = a; k <= b; k++) out[ix[k]] = ((a + b) / 2 + 1) / n;
    a = b + 1;
  }
  return out;
}

const pctChange = (x, n) => x.map((v, i) => (i >= n ? v / x[i - n] - 1 : NaN));
const chain = (r) => { let p = 100; return r.map((v) => (p *= 1 + v)); };

/** Columns that depend on one group's own history: index levels, ribbons, RSI-of-RS. */
function ribbon(ret, rel) {
  const priceIdx = chain(ret), rs = chain(rel);
  const rsY = mmaAvg(rs, FAST_SPANS), rsR = mmaAvg(rs, SLOW_SPANS), rsi = wilderRsi14(rs);
  const siY = mmaAvg(rsi, FAST_SPANS), siR = mmaAvg(rsi, SLOW_SPANS);
  return { priceIdx, rs, rsY, rsR, rsi, siY, siR, spread: rsY.map((v, i) => v / rsR[i] - 1), rsBull: rsY.map((v, i) => v > rsR[i]), rsiBull: siY.map((v, i) => v > siR[i]) };
}

// ------------------------------------------------------------------ state machine F2
/** g = {rated, p13, p1y, rsBull, rsi, rsiBull, g2e} aligned arrays -> {pos, state, alert, weeks, lt} */
export function stateMachineF2(g) {
  const n = g.g2e.length;
  const pos = [], state = [], alert = [], weeks = [];
  let st = 0, c1 = 0, c2 = 0, cTrim = 0, cOut = 0, prev = null, rw = 0;
  for (let i = 0; i < n; i++) {
    const e = g.g2e[i], rsi = g.rsi[i];
    let lbl, al = "-";
    if (!g.rated[i] || isN(e) || isN(rsi)) { st = 0; c1 = c2 = cTrim = cOut = 0; lbl = "Out"; } else {
      const p13 = g.p13[i];
      c1 = g.rsiBull[i] && rsi > 52 && !isN(p13) && p13 >= 0.6 && e >= 56 ? c1 + 1 : 0;
      c2 = e >= 65 && g.rsBull[i] ? c2 + 1 : 0;
      cTrim = e < 52 && !g.rsiBull[i] ? cTrim + 1 : 0;
      cOut = e < 46 && !g.rsBull[i] ? cOut + 1 : 0;
      if (st === 0) {
        if (c2 >= 2) st = 1;
        else if (c1 >= 2) { st = 0.5; al = "W-up"; }
      } else if (st === 0.5) {
        if (c2 >= 2) st = 1;
        else if (cOut >= 2 || e < 45) st = 0;
        else al = alert[i - 1] === "W-up" ? "W-up" : "-";
      } else if (cOut >= 2 || e < 38) st = 0;
      else if (cTrim >= 2) st = 0.5;
      lbl = st === 1 ? "Strong" : st === 0.5 ? "Watch" : "Out";
    }
    rw = lbl === prev ? rw + 1 : 1; prev = lbl;
    pos.push(st); state.push(lbl); alert.push(al); weeks.push(rw);
  }
  return { pos, state, alert, weeks, lt: g.p1y ? g.p1y.map((v) => (v > 0.8 ? "LT" : "-")) : null };
}

// ------------------------------------------------------------------ rule 4
/** A week beyond +/-50% takes the RAW return of the group's previous row (0 when there is none), before the +/-30% clip.
 *  Two glitches in a row therefore leave a value still beyond 50%, which the clip then bounds: as the restated figures were made. */
export function cleanGlitchWeeks(rets, dates = [], limit = 0.5) {
  const raw = rets.map(num), log = [];
  const out = raw.map((v, i) => {
    if (isN(v) || Math.abs(v) <= limit) return v;
    const p = i && !isN(raw[i - 1]) ? raw[i - 1] : 0;
    log.push({ date: dates[i] ?? i, raw: v, used: p });
    return p;
  });
  return { rets: out, log };
}

// ------------------------------------------------------------------ Layer 1
/**
 * history = tas_glocom_weekly object {dates, groups: {name: {w, p6m, p1y, label, n}}} (fractions).
 * to = last week used (inclusive). A week in which the group had no stock is not a row, exactly as in the exported CSV.
 */
export function layer1Universe(history, { to = null, clean = true } = {}) {
  const T = history.dates.filter((d) => !to || d <= to).length, dates = history.dates.slice(0, T);
  const names = Object.keys(history.groups).sort((a, b) => (a < b ? -1 : 1));
  const glitches = [], G = [];
  for (const name of names) {
    const h = history.groups[name], ix = [];
    for (let t = 0; t < T; t++) if (h.n ? h.n[t] : (h.w[t] != null || h.label[t] != null)) ix.push(t);
    if (!ix.length) continue;
    let r = ix.map((t) => num(h.w[t]));
    if (clean) { const c = cleanGlitchWeeks(r, ix.map((t) => dates[t])); r = c.rets; for (const x of c.log) glitches.push({ group: name, ...x }); }
    G.push({ name, ix, ret: r.map(clipRet), rated: ix.map((t) => h.label[t] != null && h.label[t] !== "Not ranked"), p6m: ix.map((t) => num(h.p6m[t])), p1y: ix.map((t) => num(h.p1y[t])), label: ix.map((t) => h.label[t] ?? "Not ranked") });
  }
  const sum = new Array(T).fill(0), cnt = new Array(T).fill(0);
  for (const g of G) g.ix.forEach((t, k) => { if (g.rated[k]) { sum[t] += g.ret[k]; cnt[t]++; } });
  const mkt = sum.map((s, t) => (cnt[t] ? s / cnt[t] : 0));
  for (const g of G) {
    Object.assign(g, ribbon(g.ret, g.ret.map((r, k) => (1 + r) / (1 + mkt[g.ix[k]]) - 1)));
    g.r13 = pctChange(g.priceIdx, 13);
  }
  score(G, T, (g, k) => { const m = g.p6m[k]; return { spread: m, p13: m, p6m: m, p1y: g.p1y[k] }; });
  return { dates, mkt, groups: G, glitches };
}

/** Percentiles across the rated rows of each date, G2 score, its 2-week EMA and the state machine; writes onto each group. */
function score(G, T, fallback) {
  const at = Array.from({ length: T }, () => []);
  for (const g of G) { g.ix.forEach((t, k) => { if (g.rated[k]) at[t].push([g, k]); }); for (const c of ["p13", "pSpread", "g2"]) g[c] = new Array(g.ix.length).fill(NaN); }
  for (const rows of at) for (const [src, dst] of [["r13", "p13"], ["spread", "pSpread"]]) {
    const p = pctRank(rows.map(([g, k]) => g[src][k]));
    rows.forEach(([g, k], i) => { g[dst][k] = p[i]; });
  }
  for (const g of G) {
    for (let k = 0; k < g.ix.length; k++) {
      const f = fallback(g, k), or = (v, d) => (isN(v) ? d : v);
      g.g2[k] = 100 * (0.4 * or(g.pSpread[k], f.spread) + 0.25 * or(g.p13[k], f.p13) + 0.2 * f.p6m + 0.15 * f.p1y);
    }
    g.g2e = ewmSpan(g.g2, 2);
    Object.assign(g, stateMachineF2(g));
  }
}

/** Target weights at the newest week (Strong 1, Watch 0.5, normalised). */
export function layer1Weights(res, t = res.dates.length - 1) {
  const act = res.groups.map((g) => ({ g, k: g.ix.indexOf(t) })).filter((x) => x.k >= 0 && x.g.pos[x.k] > 0);
  const s = act.reduce((a, x) => a + x.g.pos[x.k], 0);
  return Object.fromEntries(act.map((x) => [x.g.name, x.g.pos[x.k] / s]));
}

/** Weights decided at week t earn the cleaned group return of week t+1; net = gross - 0.003 x one-way turnover.
 *  A week with no active group (only the first 15 weeks of 2010, before the averages are warm) holds all rated groups equally: not written in the
 *  specification, but the only reading that gives its yearly returns, cleaned and uncleaned, in all four universes (28 Dec 2026). */
export function layer1Backtest(res, { cost = COST_RT } = {}) {
  const T = res.dates.length, N = res.groups.length;
  const pos = res.groups.map((g) => { const a = new Array(T).fill(0); g.ix.forEach((t, k) => { a[t] = g.pos[k]; }); return a; });
  const ret = res.groups.map((g) => { const a = new Array(T).fill(0); g.ix.forEach((t, k) => { a[t] = g.ret[k]; }); return a; });
  const rated = res.groups.map((g) => { const a = new Array(T).fill(0); g.ix.forEach((t, k) => { a[t] = g.rated[k] ? 1 : 0; }); return a; });
  const out = []; let prev = new Array(N).fill(0);
  for (let t = 0; t + 1 < T; t++) {
    const s = pos.reduce((a, p) => a + p[t], 0), m = rated.reduce((a, r) => a + r[t], 0), w = pos.map((p, j) => (s ? p[t] / s : m ? rated[j][t] / m : 0));
    const gross = w.reduce((a, v, j) => a + v * ret[j][t + 1], 0), turnover = w.reduce((a, v, j) => a + Math.abs(v - prev[j]), 0) / 2;
    out.push({ date: res.dates[t + 1], gross, turnover, net: gross - cost * turnover }); prev = w;
  }
  return out;
}

/** CAGR on calendar time between the first weights and the last return, worst fall and yearly volatility of weekly net returns. */
export function perf(rows, startDate, key = "net") {
  if (!rows.length) return null;
  let v = 1, peak = 1, dd = 0, turn = 0;
  for (const r of rows) { v *= 1 + r[key]; peak = Math.max(peak, v); dd = Math.min(dd, v / peak - 1); turn += r.turnover; }
  const yrs = (Date.parse(rows.at(-1).date) - Date.parse(startDate)) / 86400000 / 365.25;
  const m = rows.reduce((a, r) => a + r[key], 0) / rows.length, sd = Math.sqrt(rows.reduce((a, r) => a + (r[key] - m) ** 2, 0) / (rows.length - 1));
  return { weeks: rows.length, cagr: v ** (1 / yrs) - 1, cagr52: v ** (52 / rows.length) - 1, growth: v, maxDrawdown: dd, vol: sd * Math.sqrt(52), turnover: turn / yrs };
}

// ------------------------------------------------------------------ Layer 2: daily data hygiene
// daily = {dates: [ISO], close: {ticker: [..]}, unadj: {ticker: [..]}, volume: {ticker: [..]}}; missing = null / NaN.
const DAY = 86400000;
const pick = (o, keep) => Object.fromEntries(Object.entries(o).map(([k, a]) => [k, keep.map((i) => num(a[i]))]));

/** Rule 3: drop a daily row if and only if fewer than 30% of the universe has a price on it. */
export function sparseRows(daily, min = 0.3) {
  const ts = Object.keys(daily.close), keep = [], dropped = [];
  daily.dates.forEach((d, i) => {
    let n = 0; for (const t of ts) if (!isN(num(daily.close[t][i]))) n++;
    if (n / ts.length >= min) keep.push(i); else dropped.push(d);
  });
  return { dates: keep.map((i) => daily.dates[i]), close: pick(daily.close, keep), unadj: pick(daily.unadj || daily.close, keep), volume: pick(daily.volume, keep), dropped };
}

const isWeekend = (d) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w === 0 || w === 6; };
/** Rule 1 (India only): on a weekend / special-session row, a jump above +50% that is back within +/-10% on the next session takes the prior close. */
export function cleanSpecialSessions(daily, special = []) {
  const sp = new Set(special), log = [], close = {};
  for (const [t, src] of Object.entries(daily.close)) {
    const a = src.map(num); close[t] = a;
    for (let i = 1; i < a.length - 1; i++) {
      if (isN(a[i]) || !(isWeekend(daily.dates[i]) || sp.has(daily.dates[i]))) continue;
      let p = i - 1; while (p >= 0 && isN(a[p])) p--;
      if (p < 0) continue;
      const prior = a[p], next = a[i + 1];
      if (a[i] / prior - 1 > 0.5 && !isN(next) && Math.abs(next / prior - 1) <= 0.1) { log.push({ ticker: t, date: daily.dates[i], bad: a[i], prior, next }); a[i] = prior; }
    }
  }
  return { ...daily, close, log };
}

const ffill = (a) => { let p = NaN; return a.map((v) => (isN(v) ? p : (p = v))); };
function rollingMean(a, n, min) {
  return a.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - n + 1); k <= i; k++) if (!isN(a[k])) { s += a[k]; c++; } return c >= min ? s / c : NaN; });
}

/**
 * Rules 3 -> 1 -> 2, then the weekly snapshot at `weeks` (ISO dates): last close and 60-session average traded value on or before each week,
 * both blank when the last REAL print (before carry-forward) is more than 10 calendar days old.
 */
export function weeklySnapshot(daily, weeks, { india = false, special = [], benchmarks = [] } = {}) {
  const stocks = Object.fromEntries(Object.entries(daily.close).filter(([t]) => !benchmarks.includes(t)));
  const kept = new Set(sparseRows({ ...daily, close: stocks }).dates);
  const keep = daily.dates.map((d, i) => i).filter((i) => kept.has(daily.dates[i]));
  let d = { dates: keep.map((i) => daily.dates[i]), close: pick(daily.close, keep), unadj: pick(daily.unadj || daily.close, keep), volume: pick(daily.volume, keep) }, log = [];
  const dropped = daily.dates.filter((x) => !kept.has(x));
  if (india) { d = cleanSpecialSessions(d, special); log = d.log; }
  const at = []; let j = -1;
  for (const w of weeks) { while (j + 1 < d.dates.length && d.dates[j + 1] <= w) j++; at.push(j); }
  const close = {}, adtv = {};
  for (const t of Object.keys(d.close)) {
    const px = d.close[t], filled = ffill(px);
    const val = ffill((d.unadj[t] || px).map((v, i) => v * num(d.volume[t]?.[i]))), av = rollingMean(val, 60, 20);
    let l = -1; const last = px.map((v, i) => (isN(v) ? l : (l = i)));
    const live = weeks.map((w, k) => at[k] >= 0 && last[at[k]] >= 0 && (Date.parse(w) - Date.parse(d.dates[last[at[k]]])) / DAY <= 10);
    close[t] = weeks.map((_, k) => (live[k] ? filled[at[k]] : NaN));
    adtv[t] = weeks.map((_, k) => (live[k] ? av[at[k]] : NaN));
  }
  return { weeks, close, adtv, dropped, log };
}

/** 2008 warm-up Fridays in front of the Layer 1 signal dates. */
export function warmupWeeks(sectorDates, from = "2008-01-04") {
  const out = [];
  for (let t = Date.parse(from); t < Date.parse(sectorDates[0]); t += 7 * DAY) out.push(new Date(t).toISOString().slice(0, 10));
  return [...out, ...sectorDates];
}

// ------------------------------------------------------------------ Layer 2: dual RS, ladder, portfolio
/**
 * One pass. close = {ticker: weekly closes}, ref(ticker) -> weekly reference returns. A stock starts at its first week with a price and a
 * weekly return and runs to the last week of the table (a stock that stopped trading keeps 0% weeks and its place in the ranking, but has no
 * close, so it cannot be picked); rated from its 27th weekly bar. Checked against Shankar Sir's compute_stock_rs_pipeline.py of 23 Dec 2026
 * (tests/fixtures/rsgl_pipeline.json). The caller clips the reference return, as in his code.
 */
export function stockPipeline(close, tickers, ref, T) {
  const G = [];
  for (const t of tickers) {
    const px = close[t], r = px.map((v, i) => (i ? v / px[i - 1] - 1 : NaN));
    const s = r.findIndex((v) => !isN(v)); if (s < 0) continue;
    const ix = []; for (let i = s; i < px.length; i++) ix.push(i);
    const ret = ix.map((i) => clipRet(r[i])), m = ref(t);
    const g = { name: t, ix, ret, rated: ix.map((_, k) => k >= 26), ...ribbon(ret, ret.map((v, k) => (1 + v) / (1 + (isN(num(m[ix[k]])) ? 0 : m[ix[k]])) - 1)) };
    g.r13 = pctChange(g.priceIdx, 13); g.r26 = pctChange(g.priceIdx, 26); g.r52 = pctChange(g.priceIdx, 52);
    g.p6m = new Array(ix.length).fill(NaN); g.p1y = new Array(ix.length).fill(NaN);
    G.push(g);
  }
  const at = Array.from({ length: T }, () => []);
  for (const g of G) g.ix.forEach((t, k) => { if (g.rated[k]) at[t].push([g, k]); });
  for (const rows of at) for (const [src, dst] of [["r26", "p6m"], ["r52", "p1y"]]) { const p = pctRank(rows.map(([g, k]) => g[src][k])); rows.forEach(([g, k], i) => { g[dst][k] = p[i]; }); }
  score(G, T, (g, k) => {
    if (isN(g.p6m[k])) g.p6m[k] = g.p13[k];
    if (isN(g.p1y[k])) g.p1y[k] = g.p6m[k];
    return { spread: g.p6m[k], p13: g.p6m[k], p6m: g.p6m[k], p1y: g.p1y[k] };
  });
  return Object.fromEntries(G.map((g) => { const st = new Array(T).fill(null), e = new Array(T).fill(NaN); g.ix.forEach((t, k) => { st[t] = g.state[k]; e[t] = g.g2e[k]; }); return [g.name, { state: st, g2e: e, rated: g.rated, ix: g.ix }]; }));
}

export const TIERS = { 1: "Tier 1: Dual-Strong", 2: "Tier 2: Strong+Watch", 3: "Tier 3: Single-Strong", 4: "Tier 4: Watch", 5: "Tier 5: Fallback" };
export function tierOf(ms, ss) {
  if (ms === "Strong" && ss === "Strong") return 1;
  if ((ms === "Strong" && ss === "Watch") || (ms === "Watch" && ss === "Strong")) return 2;
  if (ms === "Strong" || ss === "Strong") return 3;
  return ms === "Watch" || ss === "Watch" ? 4 : 5;
}
export const compG2 = (sec, mkt) => 0.5 * (isN(num(sec)) ? 0 : num(sec)) + 0.5 * (isN(num(mkt)) ? 0 : num(mkt));

/** cands = [{ticker, mktState, secState, mktG2, secG2, adtv}] -> top K by tier, then comp_g2 (stable). */
export function selectTopK(cands, K = 3) {
  return cands.map((c) => ({ ...c, tier: tierOf(c.mktState, c.secState), comp: compG2(c.secG2, c.mktG2) }))
    .sort((a, b) => a.tier - b.tier || b.comp - a.comp).slice(0, K);
}

/** Liquidity floor with its fallback: fewer than K names above the floor -> the K highest traded values, flagged. */
export function liquidityFilter(cands, floor, K = 3) {
  const ok = cands.filter((c) => c.adtv >= floor);
  if (ok.length >= K) return { list: ok, relaxed: false };
  const v = (c) => (isN(num(c.adtv)) ? -Infinity : c.adtv);
  return { list: [...cands].sort((a, b) => (v(b) === v(a) ? 0 : v(b) - v(a))).slice(0, K), relaxed: true };
}

/** One week's portfolio, built from scratch. sectorPos = {sector: 1 | 0.5}; candidates(sector) -> cands. No memory of last week by design. */
export function buildWeek(sectorPos, candidates, floor, K = 3) {
  const act = Object.entries(sectorPos).filter(([, p]) => p > 0), tot = act.reduce((a, [, p]) => a + p, 0);
  const weights = {}, picks = [];
  for (const [sector, p] of act) {
    const c = candidates(sector); if (!c?.length) continue;
    const { list, relaxed } = liquidityFilter(c, floor, K), sel = selectTopK(list, K), slice = p / tot / sel.length;
    for (const s of sel) { weights[s.ticker] = (weights[s.ticker] || 0) + slice; picks.push({ sector, ...s, slice, floorRelaxed: relaxed }); }
  }
  const sum = Object.values(weights).reduce((a, v) => a + v, 0);
  if (sum > 0) for (const t in weights) weights[t] /= sum;
  for (const p of picks) { p.weight = weights[p.ticker]; p.overlap = picks.filter((q) => q.ticker === p.ticker).length; }
  return { weights, picks };
}

/** snap = weeklySnapshot(); layer1 = layer1Universe(); lists = {sector: [tickers]}; universe = india | us | global. */
export function runStockLayer(snap, layer1, lists, universe, K = 3) {
  const T = snap.weeks.length, idx = new Map(snap.weeks.map((d, i) => [d, i]));
  const secRet = {}, secPos = {};
  for (const g of layer1.groups) {
    secRet[g.name] = new Array(T).fill(0); secPos[g.name] = new Array(T).fill(0);
    g.ix.forEach((t, k) => { const i = idx.get(layer1.dates[t]); if (i != null) { secRet[g.name][i] = g.ret[k]; secPos[g.name][i] = g.pos[k]; } });
  }
  const has = (t) => snap.close[t]?.some((v) => !isN(v));
  const all = [...new Set(Object.values(lists).flat())].sort().filter(has);
  const mk = snap.close[MARKET_REF[universe]]; if (!mk) throw new Error(`market reference ${MARKET_REF[universe]} is missing`);
  const mr = mk.map((v, i) => clipRet(i ? v / mk[i - 1] - 1 : NaN)); // clipped, blank = 0, as run_stock_layer_v1 does
  const A = stockPipeline(snap.close, all, () => mr, T), B = {};
  for (const [s, ts] of Object.entries(lists)) if (secRet[s]) B[s] = stockPipeline(snap.close, ts.filter(has), () => secRet[s], T);
  return snap.weeks.map((date, i) => ({ date, ...buildWeek(Object.fromEntries(Object.entries(secPos).map(([s, p]) => [s, p[i]])), (s) => (lists[s] || [])
    .filter((t) => B[s]?.[t]?.state[i] != null && !isN(snap.close[t][i]))
    .map((t) => ({ ticker: t, mktState: A[t].state[i], secState: B[s][t].state[i], mktG2: A[t].g2e[i], secG2: B[s][t].g2e[i], adtv: snap.adtv[t][i] })), LIQ_FLOOR[universe], K) }));
}

/** Weights of week t earn the stock returns t -> t+1; the first invested week pays its turnover from 100% cash. */
export function backtestStocks(book, close, { cost = COST_RT } = {}) {
  const out = []; let prev = {};
  for (let t = 0; t + 1 < book.length; t++) {
    const w = book[t].weights; let gross = 0, turn = 0;
    for (const k of new Set([...Object.keys(w), ...Object.keys(prev)])) {
      turn += Math.abs((w[k] || 0) - (prev[k] || 0));
      if (w[k]) { const r = close[k][t + 1] / close[k][t] - 1; if (!isN(r)) gross += w[k] * r; }
    }
    out.push({ date: book[t + 1].date, gross, turnover: turn / 2, net: gross - cost * turn / 2 }); prev = w;
  }
  return out;
}

// ------------------------------------------------------------------ the seven sub-strategies
export const RSGL_UMBRELLA = "RS GloLoc Umbrella Strategy";
/** Exact names and order from Shankar Sir's RSGL-DB-V1.2-24DEC2026: international (RS Glo) 1-5, India (RS Loc) 6-7. Never shorten, reorder or
 *  retype them. SWWS = Stocks Within Winning Sectors: 100% top-3 stocks, 0% sector ETFs. key = the id in tas_rsgl_result and in links; was = the id used before V1.2. */
export const RSGL_STRATEGIES = [
  { no: 1, key: "rs_glo_global_sectors", was: "global", name: "RS Glo — Global Sectors (V1)", holds: "Global sectors (100% Global Sector ETFs)", scope: "G|sector", layer: 1, target: 0.1802, bench: "MSCI ACWI", golden: "Global Sectors" },
  { no: 2, key: "rs_glo_us_sectors", was: "us", name: "RS Glo — US Sectors (V1)", holds: "US sectors (100% US Sector ETFs)", scope: "C:United States|sector", layer: 1, target: 0.1751, bench: "S&P 500", golden: "US Sectors" },
  { no: 3, key: "rs_glo_us_swws", was: "us_ss", name: "RS Glo US SWWS (V1)", holds: "US Stocks Within Winning Sectors (100% Top-3 stocks, 0% ETFs)", scope: "C:United States|sector", layer: 2, target: 0.1935, universe: "us", golden: "US Sectors 2.0" },
  { no: 4, key: "rs_glo_global_swws", was: "global_ss", name: "RS Glo Global SWWS (V1)", holds: "Global Stocks Within Winning Sectors (100% Top-3 stocks, 0% ETFs)", scope: "G|sector", layer: 2, target: 0.1635, universe: "global", golden: "Global Sectors 2.0" },
  { no: 5, key: "rs_glo_country", was: "country", name: "RS Glo Country (V1)", holds: "Global countries (100% Country ETFs)", scope: "G|country", layer: 1, target: 0.1297, bench: "MSCI ACWI", golden: "Global Countries" },
  { no: 6, key: "rs_loc_india_sectors", was: "india", name: "RS Loc — India Sectors (V1)", holds: "India sectors & industries (100% sector indices/ETFs)", scope: "C:India|sector", layer: 1, target: 0.2633, bench: "Nifty 500", golden: "India Sectors" },
  { no: 7, key: "rs_loc_swws", was: "india_ss", name: "RS Loc SWWS (V1)", holds: "India Stocks Within Winning Sectors (100% Top-3 stocks, 0% ETFs)", scope: "C:India|sector", layer: 2, target: 0.2363, universe: "india", golden: "India Sectors 2.0" },
];
/** The two industry universes of the golden file. They are not sub-strategies and have no target. */
export const RSGL_INDUSTRIES = [
  { key: "global_ind", name: "Global Industries (check only, not a sub-strategy)", scope: "G|industry", layer: 1, target: null, golden: "Global Industries" },
  { key: "india_ind", name: "India Industries (check only, not a sub-strategy)", scope: "C:India|industry", layer: 1, target: null, golden: "India Industries" },
];
/** A strategy by its id, its id from before V1.2, or null. */
export const rsglStrategy = (k) => [...RSGL_STRATEGIES, ...RSGL_INDUSTRIES].find((s) => s.key === k || s.was === k) || null;
/** Tickers his section 1.4.4 leaves out: no retrievable history in the verified back-test. They stay in the lists. */
export const RSGL_EXCLUDED = ["MKTX", "EA", "WBD", "CTRA"];

/** Last week that is over: Friday or later, or an earlier day already followed by a newer week. */
export function lastCompleteWeek(dates) {
  const l = dates.at(-1); if (!l) return null;
  const w = new Date(`${l}T00:00:00Z`).getUTCDay();
  return w === 5 || w === 6 || w === 0 ? l : dates.at(-2) ?? null;
}

/** The weekly calendar of the stock strategies: the warm-up Fridays of 2008-09, then the signal dates up to the last complete week. */
export const layer2Weeks = (dates) => { const last = lastCompleteWeek(dates); return warmupWeeks(dates.filter((d) => d <= last)); };

/**
 * One stock strategy, start to finish. history = tas_glocom_weekly of the sector scope; daily = {dates, close (dividend-adjusted), unadj, volume};
 * lists = {sector: [tickers]}. Returns what the page shows plus the full weekly book (every pick, for checking against the golden file).
 */
export function layer2Report(history, daily, lists, strategy, { keep = 60, closeField = "Yahoo Finance adjusted close" } = {}) {
  const u = strategy.universe, to = lastCompleteWeek(history.dates), l1 = layer1Universe(history, { to }), weeks = warmupWeeks(l1.dates), bench = MARKET_REF[u];
  const snap = weeklySnapshot(daily, weeks, { india: u === "india", benchmarks: [bench] });
  const all = runStockLayer(snap, l1, lists, u), first = weeks.indexOf(l1.dates[0]), book = all.slice(first);
  const close = Object.fromEntries(Object.entries(snap.close).map(([t, a]) => [t, a.slice(first)]));
  const bt = backtestStocks(book, close), r = (v, d = 4) => (isN(num(v)) ? null : +(+v).toFixed(d));
  const tickers = [...new Set(Object.values(lists).flat())], priced = tickers.filter((t) => daily.close[t]);
  const rows = (b) => b.picks.map((p) => ({ sector: p.sector, ticker: p.ticker, tier: p.tier, mkt: p.mktState, sec: p.secState, g2m: r(p.mktG2), g2s: r(p.secG2), comp: r(p.comp), adtv: r(p.adtv, 0), relaxed: p.floorRelaxed, slice: r(p.slice, 6), overlap: p.overlap, weight: r(p.weight, 6) }));
  let v = 100;
  const bc = close[bench], bench0 = bc.findIndex((x) => !isN(x));
  return {
    report: { key: strategy.key, name: strategy.name, layer: 2, target: strategy.target, bench, version: RSGL_VERSION, asOf: l1.dates.at(-1), prices: closeField,
      weeks: book.slice(-keep).reverse().map((b) => ({ date: b.date, rows: rows(b), holdings: Object.keys(b.weights).length })),
      perf: perf(bt, l1.dates[0]), perfGross: perf(bt, l1.dates[0], "gross"),
      curve: { dates: [l1.dates[0], ...bt.map((x) => x.date)], net: [100, ...bt.map((x) => +(v *= 1 + x.net).toFixed(3))], bench: bc.map((x) => (bench0 >= 0 && !isN(x) ? +(100 * x / bc[bench0]).toFixed(3) : null)) },
      missing: tickers.filter((t) => !daily.close[t]), priced: priced.length, listed: tickers.length, droppedDays: snap.dropped.length, repaired: snap.log },
    book: book.map((b) => ({ date: b.date, rows: rows(b) })),
  };
}

/** What the page shows for one Layer 1 strategy: the six production columns for the last `keep` weeks, and the back-test. */
export function layer1Report(history, strategy, { keep = 60, to = null, clean = true } = {}) {
  const res = layer1Universe(history, { clean, to: to || lastCompleteWeek(history.dates) }), T = res.dates.length;
  const from = Math.max(0, T - keep), weeks = [];
  const r = (v, d = 6) => (isN(v) ? null : +v.toFixed(d));
  for (let t = T - 1; t >= from; t--) {
    const w = layer1Weights(res, t);
    weeks.push({ date: res.dates[t], rows: res.groups.filter((g) => g.ix.includes(t)).map((g) => { const k = g.ix.indexOf(t); return { group: g.name, g2_ema2: r(g.g2e[k]), g2: r(g.g2[k]), state: g.state[k], alert: g.alert[k], weeks: g.weeks[k], lt: g.lt[k], weight: r(w[g.name] ?? 0), ret_1w: r(g.ret[k]), rs: r(g.rs[k]), spread: r(g.spread[k]), rsi: r(g.rsi[k]), band: g.label[k] }; }) });
  }
  const bt = layer1Backtest(res);
  // the target runs to the last week the specification had, so the comparison does too
  const early = strategy.target == null || res.dates.at(-1) <= RSGL_TARGET_TO ? null : layer1Universe(history, { clean, to: RSGL_TARGET_TO }), atTarget = early ? perf(layer1Backtest(early), early.dates[0]).cagr : null;
  return { key: strategy.key, name: strategy.name, target: strategy.target, targetTo: RSGL_TARGET_TO, atTarget, bench: strategy.bench ?? null, version: RSGL_VERSION, asOf: res.dates.at(-1), weeks, glitches: res.glitches,
    perf: perf(bt, res.dates[0]), perfGross: perf(bt, res.dates[0], "gross"), curve: { dates: [res.dates[0], ...bt.map((x) => x.date)], net: (() => { let v = 100; return [100, ...bt.map((x) => +(v *= 1 + x.net).toFixed(3))]; })() } };
}
