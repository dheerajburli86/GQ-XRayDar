// NSE / BSE choice per Indian stock (owner's list 44g, 17 Dec 2026). price_history holds one exchange for each stock; for a stock listed on both,
// a person can pick the other one for the charts. The pick is remembered per stock (synced doc "exchange.pref"), so it is asked only once.
// The other exchange's history is fetched by the server (server/lib/exchangeHistory.mjs) the first time it is wanted.
import { useEffect, useState } from "react";
import { api, SERVER_ON } from "./server.js";
import { load, usePersistent } from "./storage.js";

const KEY = "exchange.pref";
const optCache = new Map(), barCache = new Map();
export const getExchangePref = (id) => load(KEY, {})?.[id] || null;
const isIndia = (sec) => !!sec && sec.universe === "india_stocks";

/** { stored, dual, alt, altMeta } for an Indian stock, or null (other markets, no server, not found). Cached for the session. */
export function exchangeOptions(sec) {
  if (!SERVER_ON || !isIndia(sec)) return Promise.resolve(null);
  if (!optCache.has(sec.id)) optCache.set(sec.id, api("GET", `/api/exchange/options?id=${encodeURIComponent(sec.id)}`).catch(() => null));
  return optCache.get(sec.id);
}

/** The chosen exchange's bars when it is not the stored one: { time, open, high, low, close, volume, exchange } | { error, exchange } | null (use the normal history). */
export async function barsForPref(sec) {
  const pref = sec ? getExchangePref(sec.id) : null;
  if (!pref) return null;
  const o = await exchangeOptions(sec);
  if (!o?.dual || pref === o.stored) return null;
  const k = `${sec.id}|${pref}`;
  if (!barCache.has(k)) barCache.set(k, api("GET", `/api/exchange/bars?id=${encodeURIComponent(sec.id)}&ex=${pref}`).catch((e) => ({ error: e.message || String(e), exchange: pref })));
  const b = await barCache.get(k);
  if (b?.error) { barCache.delete(k); return { error: b.error, exchange: pref }; }
  return b;
}

/** For a chart page: which exchange is shown, whether it is still to be chosen, and how to choose. */
export function useExchange(sec) {
  const [prefs, setPrefs] = usePersistent(KEY, {});
  const [opt, setOpt] = useState(null);
  useEffect(() => { let on = true; setOpt(null); exchangeOptions(sec).then((o) => on && setOpt(o)); return () => { on = false; }; }, [sec?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const pref = sec ? prefs?.[sec.id] || null : null;
  const stored = opt?.stored || (isIndia(sec) ? sec.exchange || null : null);
  const dual = !!opt?.dual;
  const chosen = dual ? pref || stored : stored;
  return {
    india: isIndia(sec), opt, stored, dual, pref, chosen, needsPrompt: dual && !pref,
    key: dual && pref && pref !== stored ? pref : "", // for effect dependencies: changes when the chart's data source changes
    choose: (ex) => sec && setPrefs({ ...(prefs || {}), [sec.id]: ex }),
  };
}
