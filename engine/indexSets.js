// Builds the workbook index sets (engine/reference/indexSets.js) from series the app holds. Pure: callers pass a loader.
// Method (stated on every set): equal-weighted composite, rebalanced to equal weights each month, in USD, base 100.
// A member joins on the day it has a return; the set starts on the FIRST day any resolvable member has one (Task 21, Alok Sir:
// history as far back as the data goes, members added progressively, no blank period) and says how many members it holds on each day. A member's close is carried over a holiday for up to 7 days, longer means that member is out that day.
// Nested sets (a member that is another set) use that set's own level.
import { indexSetDefs, classifyMember } from "./reference/indexSets.js";

export const MIN_BARS = 20;
export const CARRY_DAYS = 7;
export const START_SHARE = 0;   // 0 = start with the first member that has a return (was 0.5 before Task 21)

/**
 * Equal-weight composite of several {dates, close} series. Returns {dates, close, count: members used per day} or null.
 * rebalance "monthly" (Alok Sir, 2026-11-28): weights are set equal on the first session of each calendar month across the
 * members with a close in the last `carry` days, then drift with the members' own returns until the next month ("daily" resets every session).
 * A member that first appears mid-month joins at the next rebalance; one that goes stale is held flat and drops out at the next.
 */
export function composeEqualWeight(series, { startShare = START_SHARE, carry = CARRY_DAYS, rebalance = "monthly", sizes = null } = {}) {
  const live = series.filter((s) => s && s.dates?.length >= 2);
  if (!live.length) return null;
  // `sizes` (parallel to `series`: market cap or AUM, one figure per member) turns equal weights into size weights at every rebalance.
  // It applies only when EVERY member has a size; otherwise the set stays equal-weighted (nothing is invented for a member without one).
  const liveSize = sizes ? series.map((s, i) => (s && s.dates?.length >= 2 ? sizes[i] : undefined)).filter((x) => x !== undefined) : null;
  const capWeighted = !!liveSize && liveSize.every((x) => x > 0);
  const all = [...new Set(live.flatMap((s) => s.dates))].sort();
  const maps = live.map((s) => { const m = new Map(); for (let i = 0; i < s.dates.length; i++) if (s.close[i] > 0) m.set(s.dates[i], s.close[i]); return m; });
  const last = live.map(() => null), lastAt = live.map(() => 0), val = live.map(() => 0);
  // Constant shares: a member's size on a past date = today's size x (its close then / its latest close). With today's size
  // used unchanged on every date, each rebalance reset the weights to the same split and Weight Watcher drew flat lines.
  const finalClose = live.map((s) => { for (let i = s.close.length - 1; i >= 0; i--) if (s.close[i] > 0) return s.close[i]; return null; });
  const sizeAt = (k) => (finalClose[k] > 0 && last[k] > 0 ? liveSize[k] * last[k] / finalClose[k] : liveSize[k]);
  const need = Math.max(1, Math.ceil(startShare * live.length));
  const dates = [], close = [], count = [];
  // Weight Watcher for the sets: each member's share of the set right after the first rebalance of each quarter
  const ww = { dates: [], w: live.map(() => []) };
  // Marked right after the first rebalance of each quarter (the weights the set was actually set to). No drifted last-day point: it made every line dip together at the edge.
  // Quarter-END weights were drifted by up to a month of returns, which made every member zigzag around 1/n.
  const markWeights = (d, i, atRebalance) => {
    if (!atRebalance) return;
    if (ww.dates.length && ww.dates[ww.dates.length - 1] === d) return;
    ww.dates.push(d);
    for (let k = 0; k < live.length; k++) ww.w[k].push(level > 0 && val[k] > 0 ? Math.round((val[k] / level) * 1e6) / 1e4 : null);
  };
  let level = 100, started = false, month = null, idle = false;
  const reweigh = (t) => {
    const act = []; for (let k = 0; k < live.length; k++) if (last[k] != null && (t - lastAt[k]) / 864e5 <= carry) act.push(k);
    if (!act.length) { idle = true; val.fill(0); return; }   // nobody has a fresh close: hold the level, re-weigh when a member returns
    idle = false; val.fill(0);
    if (capWeighted) { const tot = act.reduce((a, k) => a + sizeAt(k), 0); for (const k of act) val[k] = level * sizeAt(k) / tot; }
    else for (const k of act) val[k] = level / act.length;
  };
  for (let di = 0; di < all.length; di++) {
    const d = all[di];
    const t = Date.parse(d);
    const m = d.slice(0, 7);
    const rebal = started && (rebalance === "daily" || m !== month);
    // Equal-weighted set: every member is set to 1/n at each rebalance, so post-rebalance weights are identical straight lines.
    // What differs is how far each member drifted: mark the weights as they stand at the last session of each quarter, before the reset.
    if (rebal && !capWeighted && month && +month.slice(5, 7) % 3 === 0 && !idle && level > 0) markWeights(dates[dates.length - 1], di, true);
    if (rebal) { reweigh(t); if (capWeighted && (+m.slice(5, 7) - 1) % 3 === 0) markWeights(d, di, true); }
    let n = 0;
    for (let k = 0; k < live.length; k++) {
      const v = maps[k].get(d);
      if (v > 0) {
        if (last[k] != null && (t - lastAt[k]) / 864e5 <= carry) { val[k] *= v / last[k]; n++; }
        last[k] = v; lastAt[k] = t;
      }
    }
    if (!started) { if (n >= need) { started = true; reweigh(t); dates.push(d); close.push(level); count.push(n); month = m; if (capWeighted) markWeights(d, di, true); } continue; }
    month = m;
    if (idle) { if (n > 0) reweigh(t); }     // a member is back: start from the held level (its own return that day is skipped)
    else level = val.reduce((a, b) => a + b, 0);
    dates.push(d); close.push(level); count.push(n);
  }
  if (!capWeighted && dates.length && !idle) markWeights(dates[dates.length - 1], all.length, true);   // today's drifted weights
  // `live` drops series with under 2 bars, so map each kept series back to its place in the input
  const keptIdx = []; series.forEach((s, i) => { if (s && s.dates?.length >= 2) keptIdx.push(i); });
  return dates.length >= 2 ? { dates, close, count, ww: { dates: ww.dates, w: ww.w, idx: keptIdx, weighting: capWeighted ? "cap" : "equal" } } : null;
}

/**
 * Builds every set. `load(candidate)` returns {dates, close, symbol} or null. Returns [{def, series, members: [{raw, code, kind, status, symbol, bars, first, last}]}].
 * status: ok | proxy (a stand-in series) | missing | duplicate (resolves to a series another member of the set already uses).
 */
export async function buildIndexSets(load, sizeOf = null) {
  const defs = indexSetDefs();
  const byCode = new Map();
  for (const d of defs) { if (!byCode.has(d.sheet)) byCode.set(d.sheet, new Map()); byCode.get(d.sheet).set(d.code, d); }
  const done = new Map();           // `${sheet}|${code}` -> result
  const busy = new Set();
  const cache = new Map();
  const loadCached = async (c) => { const k = `${c.via}|${c.sym}`; if (!cache.has(k)) cache.set(k, await load(c)); return cache.get(k); };

  async function build(def) {
    const key = `${def.sheet}|${def.code}`;
    if (done.has(key)) return done.get(key);
    if (busy.has(key)) throw new Error(`index set ${def.code} contains itself`);
    busy.add(key);
    const members = [], used = new Map(), parts = [];
    for (const raw of def.members) {
      const c = classifyMember(def, raw, byCode);
      const info = { raw, code: c.code, kind: c.kind, status: "missing", symbol: null, bars: 0, first: null, last: null };
      let s = null;
      if (c.kind === "set") {
        const sub = await build(byCode.get(def.sheet).get(c.code));
        if (sub.series) { s = { ...sub.series, symbol: sub.def.symbol, size: sub.size }; info.status = "ok"; }
      } else {
        for (const cand of c.candidates) {
          const got = await loadCached(cand);
          if (got && got.dates?.length >= MIN_BARS) { s = { ...got, symbol: got.symbol || cand.sym, size: sizeOf ? await sizeOf(def, c, raw) : null }; info.status = cand.proxy ? "proxy" : "ok"; info.via = cand.via; break; }
        }
      }
      if (s) {
        if (used.has(s.symbol)) { info.status = "duplicate"; info.duplicateOf = used.get(s.symbol); }
        else { used.set(s.symbol, raw); parts.push(s); }
        if (s.extended) info.extendedFrom = s.extended;
        info.size = s.size > 0 ? s.size : null;
        info.symbol = s.symbol; info.bars = s.dates.length; info.first = s.dates[0]; info.last = s.dates.at(-1);
      }
      members.push(info);
    }
    const series = composeEqualWeight(parts, { sizes: sizeOf ? parts.map((p) => p.size) : null });
    const setSize = parts.length && parts.every((p) => p.size > 0) ? parts.reduce((a, p) => a + p.size, 0) : null;
    // quarterly weights of each member inside the set, keyed by the series it resolved to (for Weight Watcher)
    const wwOut = series?.ww ? { weighting: series.ww.weighting, dates: series.ww.dates, children: series.ww.idx.map((pi, j) => ({ key: parts[pi].symbol, weights: series.ww.w[j] })).filter((c) => c.weights.some((x) => x != null)) } : null;
    busy.delete(key);
    const res = { def, series, members, ww: wwOut, size: setSize };
    done.set(key, res);
    return res;
  }
  const out = [];
  for (const d of defs) out.push(await build(d));
  return out;
}

/**
 * Puts an older series in front of a newer one without a jump: the older bars are scaled so that on the first date both have
 * (the older series' last bar on or before the newer one's first date, at most `maxGap` days earlier) the two agree.
 * Returns {dates, close, from, ratio} where `from` is the first date the older source supplies, or the primary unchanged
 * (from null) when the two do not touch. Neither series is altered.
 */
export function spliceBack(primary, older, { maxGap = 10 } = {}) {
  if (!older?.dates?.length) return { ...(primary || { dates: [], close: [] }), from: null, ratio: null };
  if (!primary?.dates?.length) return { dates: older.dates, close: older.close, from: older.dates[0], ratio: 1 };
  const first = primary.dates[0];
  if (older.dates[0] >= first) return { ...primary, from: null, ratio: null };
  let k = -1; for (let i = 0; i < older.dates.length && older.dates[i] <= first; i++) k = i;
  if (k < 0 || older.close[k] <= 0 || (Date.parse(first) - Date.parse(older.dates[k])) / 864e5 > maxGap) return { ...primary, from: null, ratio: null };
  const ratio = primary.close[0] / older.close[k];
  const dates = older.dates.slice(0, k + 1).concat(primary.dates.slice(older.dates[k] === first ? 1 : 0));
  const close = older.close.slice(0, k + 1).map((v) => v * ratio).concat(primary.close.slice(older.dates[k] === first ? 1 : 0));
  if (older.dates[k] === first) close[k] = primary.close[0];
  return { dates, close, from: older.dates[0], ratio };
}

/**
 * What a set holds over time, from the per-day member count of composeEqualWeight: the first date each member count was reached
 * (so a reader sees "1 member from 1990, 5 from 1996, all 11 from 2004") and the first date every resolved member was in.
 * Returns {steps: [{n, date}], fullFrom, peak, start}.
 */
export function coverageOf(series, resolved) {
  if (!series?.dates?.length) return { steps: [], fullFrom: null, peak: 0, start: null };
  const steps = []; let top = 0, fullFrom = null;
  for (let i = 0; i < series.dates.length; i++) {
    const n = series.count[i];
    if (n > top) { top = n; steps.push({ n, date: series.dates[i] }); }
    if (fullFrom == null && n >= resolved && resolved > 0) fullFrom = series.dates[i];
  }
  return { steps, fullFrom, peak: Math.max(...series.count), start: series.dates[0] };
}

/**
 * Plain-language limits of one set, for the page: members that could not be found, stand-ins, members whose data starts later
 * than the set (and so join then), and how many members the earliest years rest on. `members` are buildIndexSets' infos.
 */
export function limitationsOf(members, series, cov) {
  const out = [];
  if (!series) return ["None of the members has data, so no history can be built."];
  const held = members.filter((m) => m.status === "ok" || m.status === "proxy");
  const miss = members.filter((m) => m.status === "missing").map((m) => m.raw);
  if (miss.length) out.push(`No data held for ${miss.join(", ")}: not in the set at any date.`);
  const prox = members.filter((m) => m.status === "proxy").map((m) => `${m.raw} (${m.symbol})`);
  if (prox.length) out.push(`Stand-in series: ${prox.join(", ")}.`);
  const later = held.filter((m) => m.first && m.first > series.dates[0]).sort((a, b) => a.first.localeCompare(b.first));
  if (later.length) out.push(`Members join as their data starts: ${later.slice(0, 8).map((m) => `${m.raw} ${m.first}`).join(", ")}${later.length > 8 ? `, and ${later.length - 8} more` : ""}.`);
  const an = held.filter((m) => /^(USD:)?AN:/.test(m.symbol || ""));
  if (an.length) out.push(`From the owner's Analyst file (daily to Apr 2021, then about every 3rd session; no updates after the file's last date): ${an.map((m) => `${m.raw} to ${m.last}`).join(", ")}.`);
  const ext = held.filter((m) => m.extendedFrom);
  if (ext.length) out.push(`${ext.length} member${ext.length > 1 ? "s" : ""} extended back with older exchange / provider history (${ext.slice(0, 6).map((m) => m.raw).join(", ")}${ext.length > 6 ? ", ..." : ""}).`);
  const first = cov.steps[0], total = held.length;
  if (first && cov.fullFrom && cov.fullFrom > series.dates[0]) out.push(`${series.dates[0]} to ${cov.fullFrom} rests on fewer members: ${first.n} at the start, all ${total} only from ${cov.fullFrom}.`);
  else if (first && !cov.fullFrom && total > cov.peak) out.push(`At most ${cov.peak} of ${total} held members are in at any one date.`);
  return out;
}

/**
 * Provider level breaks: an index series that changes scale overnight (FMP's OMXC20: 294 -> 28,946 on 2009-06-08, x100 and it
 * stays) would add that jump to every set holding it. A break is a step of x`maxRatio` or more whose new level persists (median
 * of the next 5 bars vs the previous 5); every bar BEFORE it is rescaled by the step, so the latest scale (the one the app's own
 * series uses) is kept and the history is continuous. Single-day spikes that come back are not breaks and are left alone.
 * Returns {dates, close, fixed: [{date, factor}]}.
 */
export function repairLevelBreaks(dates, close, { maxRatio = 8, win = 5 } = {}) {
  const c = close.slice(), fixed = [];
  const med = (a) => { const b = a.filter((x) => x > 0).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
  for (let i = 1; i < c.length; i++) {
    if (!(c[i] > 0 && c[i - 1] > 0)) continue;
    const step = c[i] / c[i - 1];
    if (step < maxRatio && step > 1 / maxRatio) continue;
    const before = med(c.slice(Math.max(0, i - win), i)), after = med(c.slice(i, i + win));
    if (!before || !after) continue;
    const lvl = after / before;
    if (lvl < maxRatio && lvl > 1 / maxRatio) continue;      // it came back: a bad print, not a new scale
    for (let j = 0; j < i; j++) c[j] *= step;
    fixed.push({ date: dates[i], factor: step });
  }
  return { dates, close: c, fixed };
}
