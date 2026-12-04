// Live derivatives from the TA server's Kite feed (server/lib/kiteDeriv.mjs): every future and option on NSE F&O,
// BSE F&O, MCX and currency. Reads only; polling pauses while the tab is hidden.
import { useEffect, useRef, useState } from "react";
import { api, SERVER_ON } from "./server.js";

const g = (path) => api("GET", path);
const enc = encodeURIComponent;
export const liveApi = {
  on: SERVER_ON,
  status: () => g("/api/deriv/live/status"),
  underlyings: () => g("/api/deriv/live/underlyings"),
  chain: (und) => g(`/api/deriv/live/chain?und=${enc(und)}`),
  contract: (token) => g(`/api/deriv/live/contract?token=${enc(token)}`),
  tape: ({ und = "", limit = 300, blocks = false, cp = "" } = {}) => g(`/api/deriv/live/tape?und=${enc(und)}&limit=${limit}&blocks=${blocks ? 1 : ""}&cp=${cp}`),
  futures: () => g("/api/deriv/live/futures"),
  unusual: (exch = "") => g(`/api/deriv/live/unusual?exch=${enc(exch)}`),
  series: (und, date = "") => g(`/api/deriv/live/series?und=${enc(und)}&date=${enc(date)}`),
  candles: (token, interval = "minute", days = 1) => g(`/api/deriv/live/candles?token=${enc(token)}&interval=${interval}&days=${days}`),
  snapshots: () => g("/api/deriv/snapshots"),
  snapshotDates: (und) => g(`/api/deriv/snapshot/dates?und=${enc(und)}`),
  snapshot: (und, date) => g(`/api/deriv/snapshot?und=${enc(und)}&date=${enc(date)}`),
};

/** Poll `fn` every `ms` (null = load once). Keeps the last good data across a failed poll. */
export function usePoll(fn, deps, ms) {
  const [st, setSt] = useState({ data: null, error: null, loading: true, at: 0 });
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  useEffect(() => {
    let alive = true, timer = null, got = false;
    setSt((s) => ({ ...s, loading: true, data: null, error: null }));
    const run = async () => {
      if (!alive) return;
      if (typeof document === "undefined" || !document.hidden || !got) {
        try { const data = await fnRef.current(); got = true; if (alive) setSt({ data, error: null, loading: false, at: Date.now() }); }
        catch (error) { if (alive) setSt((s) => ({ ...s, error, loading: false })); }
      }
      if (alive && ms) timer = setTimeout(run, ms);
    };
    run();
    return () => { alive = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, ms]);
  return st;
}

let statusSnap = null, statusAt = 0, statusP = null;
/** Feed status, shared by every component (refreshed at most every 20 s). */
export function useLiveStatus() {
  const [s, setS] = useState(statusSnap);
  useEffect(() => {
    if (!SERVER_ON) return undefined;
    let alive = true;
    const load = () => {
      if (Date.now() - statusAt < 20_000 && statusSnap) { setS(statusSnap); return; }
      statusP = statusP || liveApi.status().then((x) => { statusSnap = x; statusAt = Date.now(); return x; }).catch((e) => ({ enabled: false, error: e.message })).finally(() => { statusP = null; });
      statusP.then((x) => { if (alive) setS(x); });
    };
    load();
    const t = setInterval(load, 20_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return s;
}
export const liveReady = (s) => !!(s?.connected && s?.day);
/** Any derivative exchange in session (poll fast then). */
export const anyOpen = (s) => Object.values(s?.exchanges || {}).some((x) => x.open);
export const pollMs = (s) => (anyOpen(s) ? 4000 : 60000);

export const istTime = (ms) => (ms ? new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }) : "—");
/** lightweight-charts time (seconds) shown in IST wall clock. */
export const chartTime = (ms) => Math.floor(ms / 1000) + 19800;
export const EXCH_NAME = { NFO: "NSE F&O", BFO: "BSE F&O", MCX: "MCX", CDS: "NSE currency", BCD: "BSE currency" };
