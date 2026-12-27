// Watchlist alerts: one rule per watchlist that watches every stock on it.
//
//   {kind:"watchlist", watchlistId, events:{move?: pct, target?: true, stop?: true, high52?: true, low52?: true}}
//
//   move     the day's change is at least `move` % either way (once per stock, day and direction)
//   target   the price reached the target set on the list (once per target value: change the target to re-arm it)
//   stop     the price fell to the stop set on the list (once per stop value)
//   high52   a new 52-week high (once per day)        low52   a new 52-week low (once per day)
//
// The price is the live quote while India / US markets trade (the heatmap's Kite / Massive feed via server/lib/live.mjs),
// else the stored close of the last engine run. Like every rule, the first look is a silent seed and each event is
// written to tas_alert_event before it is sent, so nothing already true is announced and nothing is sent twice.

import { insiderText } from "../../engine/insider.js";
export const WL_EVENTS = {
  move: "Big daily move",
  target: "Target reached",
  stop: "Stop hit",
  high52: "New 52-week high",
  low52: "New 52-week low",
  filing: "New company filing",
  result: "Quarterly result",
  deal: "Bulk or block deal",
  pledge: "Promoter pledge went up",
  insider: "Insider bought or sold on the market",
};
const r2 = (x) => Math.round(x * 100) / 100;
const fmtP = (x) => (x == null ? "" : x >= 1000 ? x.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : String(r2(x)));
const dateOfMs = (ms) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10); // session day near enough for a key (IST)

/** The rule in words, for lists and the Telegram text. */
export function describeWatchRule(rule, listName = "watchlist") {
  const e = rule?.events || {};
  const parts = [];
  if (e.move > 0) parts.push(`moves every ${e.move}% step in a day (up or down)`);
  if (e.target) parts.push("reaches its target");
  if (e.stop) parts.push("hits its stop");
  if (e.high52) parts.push("makes a 52-week high");
  if (e.low52) parts.push("makes a 52-week low");
  if (e.filing) parts.push("makes an important filing");
  if (e.result) parts.push("files its quarterly result");
  if (e.deal) parts.push("has a bulk or block deal");
  if (e.insider) parts.push("has an insider buying or selling on the market");
  if (e.pledge) parts.push("has more promoter shares pledged");
  return `${listName}: any stock that ${parts.length ? parts.join(", ").replace(/, ([^,]*)$/, " or $1") : "(no events chosen)"}`;
}

/** Filing kinds worth a message: routine ones (meetings, newspaper copies, analyst calls, "Other") are left to the page. */
export const FILING_ALERT_CATS = ["Buyback", "Open offer", "Large holding change", "Delisting", "Merger / demerger", "Insolvency", "New shares / fund raising", "Bonus / split", "Acquisition", "Sale / closure", "Order won", "Results / board meeting", "Credit rating", "Risk / legal", "Business update"];
/** rows = tas_filing rows of one stock -> events, one per filing. */
export const filingEvents = (rows) => rows.map((f) => ({ event: "filing", key: `filing:${f.id}`, asOf: String(f.at).slice(0, 10), text: `${f.cat}: ${String(f.text || f.topic || "").replace(/\s+/g, " ").slice(0, 300)}${f.url ? ` ${f.url}` : ""}` }));

/** Events of one stock from {results (with text), deals, pledges}. A result is keyed by quarter and basis, so the standalone and the consolidated one are separate. */
export function exchangeEventsFor(x, id) {
  const inr = (v) => `₹${v >= 100 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(1)} Cr`;
  return [
    ...x.results.filter((r) => r.id === id).map((r) => ({ event: "result", key: `result:${r.qe}:${r.cons ? "c" : "s"}`, asOf: String(r.at).slice(0, 10), text: r.text, photo: r.photo })),
    ...x.deals.filter((d) => d.iid === id).map((d) => ({ event: "deal", key: `deal:${d.id}`, asOf: d.d, text: `${d.client} ${d.side === "BUY" ? "bought" : "sold"} ${Math.round(d.qty).toLocaleString("en-IN")} shares at ₹${d.price} (${inr(d.value_cr)}, ${d.kind} deal)` })),
    ...(x.insiders || []).filter((r) => r.iid === id).map((r) => ({ event: "insider", key: `insider:${r.id}`, asOf: String(r.at).slice(0, 10), text: insiderText(r) })),
    ...x.pledges.filter((p) => p.iid === id).map((p) => ({ event: "pledge", key: `pledge:${p.seen}`, asOf: p.seen, text: `${(+p.now_pct).toFixed(1)}% of the promoters' shares are pledged, up from ${(+p.was_pct).toFixed(1)}%` })),
  ];
}

/**
 * Events for one stock. row = server screen row ({sec, flat}); quote = live quote or null; meta = the list's notes for it.
 * Returns [{event, key, text, value, asOf}].
 */
export function watchEvents(rule, { row, quote, meta = {}, asOf: runAsOf, nowMs = Date.now() }) {
  const e = rule?.events || {};
  const f = row?.flat || {};
  const live = quote && quote.price > 0 && nowMs - (quote.asOf || 0) < 20 * 60_000;
  const price = live ? quote.price : f.close;
  if (!(price > 0)) return [];
  const asOf = live ? dateOfMs(quote.asOf) : runAsOf;
  if (!live && asOf && (nowMs - Date.parse(asOf)) / 86400000 > 6) return []; // stale stored close: never announce
  const chgPct = live ? quote.changePct : f.ret1D ?? null; // stored returns are in % already
  const out = [];
  const tag = live ? "live" : `close ${asOf}`;
  // every whole step of the day's change: with a 1% step, +1%, +2%, +3% ... and −1%, −2% ... each fire once a day
  // (owner, 15 Dec 2026). Only the level reached now is sent; a level already sent today never repeats.
  if (e.move > 0 && chgPct != null && Math.abs(chgPct) >= e.move) {
    const up = chgPct > 0, level = Math.floor(Math.abs(chgPct) / e.move + 1e-9), lv = r2(level * e.move);
    out.push({ event: "move", key: `move:${asOf}:${up ? "up" : "down"}:${lv}`, text: `${up ? "Up" : "Down"} ${lv}%+ today (${up ? "+" : "−"}${Math.abs(r2(chgPct))}%) at ${fmtP(price)} (${tag})`, value: price, asOf });
  }
  if (e.target && meta.target > 0 && price >= meta.target) out.push({ event: "target", key: `target:${meta.target}`, text: `Reached its target ${fmtP(meta.target)}: now ${fmtP(price)} (${tag})`, value: price, asOf });
  if (e.stop && meta.stop > 0 && price <= meta.stop) out.push({ event: "stop", key: `stop:${meta.stop}`, text: `Hit its stop ${fmtP(meta.stop)}: now ${fmtP(price)} (${tag}). Review it; nothing was sold.`, value: price, asOf });
  // 52-week levels from the stored run (in %): high = close / (1 + %fromHigh/100); a live price beyond it is a new high
  const hi = f.close > 0 && f.pctFromHigh52 != null && f.pctFromHigh52 > -100 ? f.close / (1 + f.pctFromHigh52 / 100) : null;
  const lo = f.close > 0 && f.pctFromLow52 != null && f.pctFromLow52 > -100 ? f.close / (1 + f.pctFromLow52 / 100) : null;
  const newHigh = live ? hi != null && price > hi : f.atHigh52 === true;
  const newLow = live ? lo != null && price < lo : f.atLow52 === true;
  if (e.high52 && newHigh) out.push({ event: "high52", key: `high52:${asOf}`, text: `New 52-week high at ${fmtP(price)} (${tag})`, value: price, asOf });
  if (e.low52 && newLow) out.push({ event: "low52", key: `low52:${asOf}`, text: `New 52-week low at ${fmtP(price)} (${tag})`, value: price, asOf });
  return out;
}
