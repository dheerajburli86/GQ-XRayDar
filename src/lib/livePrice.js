// The latest price on a chart while the market is open (owner's list 44e, 17 Dec 2026).
// A solid line at the live price (green above the previous close, red below) and a dotted grey line at the previous close,
// each with its own axis label, so the two can never be mixed up. It follows the shared live-quote poll (every 3 s in market hours);
// when the market is closed nothing is drawn and the chart shows the stored closes only. The lines are updated in place, never rebuilt.
import { useMemo } from "react";
import { useLiveQuotes } from "./live.js";
import { SERVER_ON } from "./server.js";
import { marketOf } from "../../engine/intraday.js";

/** { price, prevClose, live } for a security whose market is open and whose feed has a price; null otherwise. */
export function useLiveLine(sec) {
  const market = sec ? marketOf(sec) : null;
  const { quotes, markets } = useLiveQuotes(sec?.id && SERVER_ON ? [sec.id] : []);
  const q = quotes?.[sec?.id], st = markets?.[market];
  const price = q?.price, prev = q?.prevClose, late = !!q?.delayed, open = late ? !!q.open : !!(market && (st?.live || st?.open)), live = !late && !!st?.live;
  return useMemo(() => (open && Number.isFinite(price) && price > 0 ? { price, prevClose: Number.isFinite(prev) && prev > 0 ? prev : null, live } : null), [open, live, price, prev]);
}
