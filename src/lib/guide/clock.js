// Is the Indian and the US market open right now? Regular hours only (holidays are not known here), so a closed market
// shows its usual hours instead of promising when it opens next.
import { EXCHANGES, exchangeState } from "../../../engine/openingRange.js";
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export function marketClock(now = new Date()) {
  return ["NSE", "NYSE"].map((k) => {
    const ex = EXCHANGES.find((e) => e.key === k), s = exchangeState(ex, now.getTime());
    const open = s.state === "open", [a, b] = ex.sessions[0];
    return { name: k, open, text: open ? `open until ${s.until}` : `closed, usually ${hm(a)} to ${hm(b)}${k === "NYSE" ? " New York" : ""}` };
  });
}
