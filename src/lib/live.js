// Live quotes for whatever is on screen, from the TA server (/api/live/*), which reads the heatmap's Zerodha Kite
// (India) and Massive (US) feeds. One shared poll for the whole app: every 5 s while a market is open, every 60 s
// otherwise, paused while the tab is hidden. Quotes outside India / US stocks and ETFs do not exist (no feed).
import { useEffect, useSyncExternalStore } from "react";
import { api, SERVER_ON } from "./server.js";

const want = new Map();           // id -> number of components that show it
let snap = { quotes: {}, markets: {}, asOf: 0, error: null };
const listeners = new Set();
let timer = null, inflight = null;

const emit = () => listeners.forEach((f) => f());
const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
const getSnap = () => snap;

async function pollOnce() {
  if (inflight || !SERVER_ON) return inflight;
  const ids = [...want.keys()];
  inflight = (async () => {
    try {
      const quotes = {};
      let markets = snap.markets, asOf = snap.asOf;
      if (!ids.length) { const r = await api("GET", "/api/live/status"); markets = r.markets; asOf = r.asOf; }
      for (let i = 0; i < ids.length; i += 1500) {
        const r = await api("POST", "/api/live/quotes", { ids: ids.slice(i, i + 1500) });
        Object.assign(quotes, r.quotes); markets = r.markets; asOf = r.asOf;
      }
      snap = { quotes: { ...snap.quotes, ...quotes }, markets, asOf, error: null };
    } catch (e) { snap = { ...snap, error: e.message }; }
    finally { inflight = null; emit(); }
  })();
  return inflight;
}
function schedule() {
  clearTimeout(timer);
  if (!listeners.size) return;
  const open = Object.values(snap.markets || {}).some((m) => m?.open);
  timer = setTimeout(async () => { if (!document.hidden) await pollOnce(); schedule(); }, open ? 5000 : 60000);
}

/** {quotes: {id: quote}, markets: {IN, US}} for these instrument ids, kept fresh while mounted. */
export function useLiveQuotes(ids) {
  const key = [...new Set((ids || []).filter(Boolean))].sort().join(",");
  useEffect(() => {
    if (!SERVER_ON) return undefined;
    const list = key ? key.split(",") : [];
    for (const id of list) want.set(id, (want.get(id) || 0) + 1);
    pollOnce().then(schedule);
    return () => {
      for (const id of list) { const n = (want.get(id) || 1) - 1; if (n > 0) want.set(id, n); else want.delete(id); }
    };
  }, [key]);
  return useSyncExternalStore(subscribe, getSnap);
}

/** Market states only (open / live / last update), for badges. */
export function useMarkets() { return useLiveQuotes([]).markets; }

export const fmtClock = (ms, tz) => {
  if (!ms) return "";
  try { return new Date(ms).toLocaleString("en-IN", { timeZone: tz, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return new Date(ms).toLocaleString(); }
};
export const MARKET_TZ = { IN: "Asia/Kolkata", US: "America/New_York" };

/** The calendar date (YYYY-MM-DD) of a timestamp in a market's own time zone. */
export const sessionDate = (ms, tz) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms); } catch { return new Date(ms).toISOString().slice(0, 10); } };
