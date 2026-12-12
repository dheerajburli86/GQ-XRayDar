// Weinstein alerts (owner, Dec 2026): a stage change, a Stage 2A breakout, a Stage 2B pullback,
// Mansfield RS crossing above zero, or a stock becoming top-down aligned (market, sector, stock).
// Read from the nightly screen fields (engine/fields.js weinXxx), so the browser preview and the
// server's alert tick decide the same way. Each event carries a key that is the same for the whole
// calendar week, so it fires ONCE a week at most (the weekly candle is "the week so far" until Friday);
// the server's tas_alert_event UNIQUE key does the de-duplication.
// "Became aligned" is an edge: the server records every aligned week (quietly when the week before was
// aligned too), so a stock that stays aligned is announced once, not every week.
import { FIELD } from "./fields.js";
import { periodKey } from "./calendar.js";
import { STAGE_INFO } from "./weinstein.js";

export const WEIN_ALERT_EVENTS = {
  stage: { label: "Stage change", text: "The weekly stage changes (to any stage, or to the one you pick)." },
  s2a: { label: "Stage 2A breakout", text: "Weekly close above base resistance in Stage 2, Mansfield RS above zero and rising, volume at least 1.5x its 10-week average." },
  s2b: { label: "Stage 2B pullback", text: "An established Stage 2 stock dips to within 3% of its rising 30-week average on lighter volume and closes the week up." },
  crossup: { label: "Mansfield RS crosses above zero", text: "Relative strength against the market turns positive on the 52-week base this week." },
  aligned: { label: "Becomes top-down aligned", text: "Market, sector and stock all pass the guide's top-down check (announced once when it starts)." },
};

const V = (row, k) => { const f = FIELD[k]; const v = f ? f.get(row) : null; return v === undefined ? null : v; };
const addDays = (iso, n) => { const t = new Date(`${iso}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

/**
 * Does a Weinstein alert rule match this screen row now?
 * rule: {event: stage|s2a|s2b|crossup|aligned, toStage?: 1-4}; row: {sec, flat} (server) or {sec, snap} (browser).
 * Returns null, or {key, text, prevKey?} where prevKey (aligned only) is the key the same state had the week before.
 */
export function weinAlertCheck(rule, row, asOf = null) {
  const st = V(row, "weinStage");
  if (!st) return null;
  const d = row.flat?.asOf || row.snap?.asOf || asOf;
  if (!d) return null;
  const wk = periodKey(d, "W");
  const mrs = V(row, "weinMrsMarket");
  const tail = mrs == null ? "" : ` · Mansfield RS ${mrs > 0 ? "+" : ""}${mrs}`;
  switch (rule.event) {
    case "stage": {
      const since = V(row, "weinSince");
      if (!since || periodKey(since, "W") !== wk) return null; // the stage did not begin this week
      if (rule.toStage && +rule.toStage !== st) return null;
      return { key: `st${st}:${wk}`, text: `Weinstein: entered ${STAGE_INFO[st].label} (${STAGE_INFO[st].name})${tail}` };
    }
    case "s2a": return V(row, "weinBreakout2A") ? { key: `2A:${wk}`, text: `Weinstein Stage 2A breakout${tail}` } : null;
    case "s2b": return V(row, "weinPullback2B") ? { key: `2B:${wk}`, text: `Weinstein Stage 2B pullback${tail}` } : null;
    case "crossup": return V(row, "weinMrsCrossUp") ? { key: `x:${wk}`, text: `Mansfield RS crossed above zero${tail}` } : null;
    case "aligned": {
      if (!V(row, "weinAligned")) return null;
      const sc = V(row, "weinScore");
      return { key: `ok:${wk}`, prevKey: `ok:${periodKey(addDays(d, -7), "W")}`, text: `Weinstein top-down aligned (market, sector, stock)${sc != null ? ` · score ${sc}` : ""}` };
    }
    default: return null;
  }
}

/** Instruments a rule watches: explicit ids, a watchlist, a country, else every stock. */
export function weinRuleRows(rule, rows, watchlists = {}) {
  const t = rule.target || {};
  if (t.ids?.length) { const s = new Set(t.ids.map(String)); return rows.filter((r) => s.has(String(r.sec.id))); }
  if (t.watchlistId) { const s = new Set((watchlists[t.watchlistId]?.ids || []).map(String)); return rows.filter((r) => s.has(String(r.sec.id))); }
  return rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && (!t.country || r.sec.country === t.country));
}

/** Plain-English name of a rule. */
export function describeWeinRule(rule) {
  const e = WEIN_ALERT_EVENTS[rule.event]?.label || "Weinstein";
  return rule.event === "stage" && rule.toStage ? `Weinstein: enters Stage ${rule.toStage}` : `Weinstein: ${e}`;
}
