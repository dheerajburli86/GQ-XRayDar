// Daily signal cards (tracker 3.6-01): what turned up in the latest data, grouped into plain cards. Every card is one printed rule on the stored
// screen fields; a card says what happened, never what to do. rows = screen rows ({id, sec, flat}).
import { insiderNet } from "./insider.js";
export const SIGNAL_CARDS_VERSION = 1;
const f = (r) => r.flat || {};
export const SIGNALS = [
  { key: "ath", tone: "up", title: "New all-time highs", rule: "Closed above every earlier price held", test: (r) => f(r).athBreak === true },
  { key: "high52", tone: "up", title: "New 52-week highs", rule: "At the highest price of the last year", test: (r) => f(r).atHigh52 === true && f(r).athBreak !== true },
  { key: "bovol", tone: "up", title: "Broke out on strong volume", rule: "New 20-day high on well above usual volume", test: (r) => f(r).breakoutVolume === true },
  { key: "patup", tone: "up", title: "Chart pattern broke upwards", rule: "A classic pattern (triangle, double bottom ...) completed upwards on the daily chart", test: (r) => f(r).chartPatternBreakUpD === true },
  { key: "golden", tone: "up", title: "50-day average crossed above the 200-day", rule: "Golden cross in the last 3 sessions", test: (r) => f(r).goldenCross === "bull" },
  { key: "mmaup", tone: "up", title: "Moving averages just turned up", rule: "Daily short averages moved above the long ones", test: (r) => f(r).mmaNewBullD === true },
  { key: "deliv", tone: "up", title: "Unusually high delivery", rule: "Delivery 10+ points above its 20-day average, on 1.5 times the delivered shares (India)", test: (r) => f(r).delivHigh === true, value: (r) => `${f(r).delivPct}% delivered` },
  { key: "result", tone: "up", title: "Strong results in the last 3 days", rule: "Sales up 10%+ and profit up 15%+ on the year (India)", test: (r) => f(r).resDays != null && f(r).resDays <= 3 && f(r).resSalesYoY >= 10 && f(r).resProfitYoY >= 15, value: (r) => `profit +${f(r).resProfitYoY}%` },
  { key: "oversold", tone: "watch", title: "Oversold", rule: "Daily RSI below 30: it has fallen fast", test: (r) => f(r).rsiD != null && f(r).rsiD < 30, value: (r) => `RSI ${Math.round(f(r).rsiD)}` },
  { key: "overbought", tone: "watch", title: "Overbought", rule: "Daily RSI above 75: it has risen fast", test: (r) => f(r).rsiD > 75, value: (r) => `RSI ${Math.round(f(r).rsiD)}` },
  { key: "pledge", tone: "down", title: "Promoter pledge went up", rule: "Pledged part of the promoters' shares rose by 1 point or more at the last update (India)", test: (r) => f(r).pledgeChg >= 1, value: (r) => `+${f(r).pledgeChg} points` },
  { key: "patdown", tone: "down", title: "Chart pattern broke downwards", rule: "A classic pattern completed downwards on the daily chart", test: (r) => f(r).chartPatternBreakDownD === true },
  { key: "death", tone: "down", title: "50-day average crossed below the 200-day", rule: "Death cross in the last 3 sessions", test: (r) => f(r).goldenCross === "bear" },
  { key: "low52", tone: "down", title: "New 52-week lows", rule: "At the lowest price of the last year", test: (r) => f(r).atLow52 === true },
];
/** [{key, tone, title, rule, items: [{id, sec, value, ret}]}], each list largest company first; empty cards are left out. */
export function signalCards(rows, { sizeOf = () => 0 } = {}) {
  const live = rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && !r.sec.dormant);
  return SIGNALS.map((s) => ({ key: s.key, tone: s.tone, title: s.title, rule: s.rule, items: live.filter(s.test).sort((a, b) => sizeOf(b.sec) - sizeOf(a.sec)).map((r) => ({ id: r.id, sec: r.sec, value: s.value ? s.value(r) : null, ret: f(r).ret1D ?? null })) })).filter((c) => c.items.length);
}
/** Cards from the exchange's files of the latest day: large net buying and special filings. deals = engine/deals.js dealsByStock rows. */
export function fileCards({ deals = [], filings = [], insiders = [] }, secById) {
  const out = [], sec = (id) => secById.get(id);
  const buy = deals.filter((x) => x.net >= 5 && sec(x.instrument_id)).sort((a, b) => b.net - a.net), sell = deals.filter((x) => x.net <= -5 && sec(x.instrument_id)).sort((a, b) => a.net - b.net);
  const deal = (x) => ({ id: x.instrument_id, sec: sec(x.instrument_id), value: `₹${Math.round(Math.abs(x.net)).toLocaleString("en-IN")} Cr`, ret: null });
  if (buy.length) out.push({ key: "bulkbuy", tone: "up", title: "Large buying in bulk and block deals", rule: "Bought minus sold by named buyers is ₹5 crore or more", items: buy.map(deal) });
  if (sell.length) out.push({ key: "bulksell", tone: "down", title: "Large selling in bulk and block deals", rule: "Sold minus bought is ₹5 crore or more", items: sell.map(deal) });
  const ins = insiderNet(insiders).filter((x) => Math.abs(x.net) >= 1e7 && sec(x.instrument_id)), it = (x) => ({ id: x.instrument_id, sec: sec(x.instrument_id), value: `₹${(Math.abs(x.net) / 1e7).toFixed(1)} Cr`, ret: null });
  if (ins.some((x) => x.net > 0)) out.push({ key: "insbuy", tone: "up", title: "Insiders bought on the market", rule: "Promoters, directors and staff bought ₹1 crore or more, net, in filings of the last week", items: ins.filter((x) => x.net > 0).map(it) });
  if (ins.some((x) => x.net < 0)) out.push({ key: "inssell", tone: "down", title: "Insiders sold on the market", rule: "They sold ₹1 crore or more, net, in filings of the last week", items: ins.filter((x) => x.net < 0).map(it) });
  const seen = new Set(), fl = filings.filter((x) => sec(x.instrument_id) && !seen.has(x.instrument_id + x.cat) && seen.add(x.instrument_id + x.cat));
  if (fl.length) out.push({ key: "filing", tone: "watch", title: "Special filings", rule: "Buyback, open offer, merger, bonus, split, fund raising and similar", items: fl.map((x) => ({ id: x.instrument_id, sec: sec(x.instrument_id), value: x.cat, ret: null })) });
  return out;
}
