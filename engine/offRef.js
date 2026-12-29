// Things a portfolio can hold that have no row in the price tables: options, and shares we keep no prices for (a Hong Kong ETF, an OTC line). The reference itself
// carries what is needed to name and value them: "o:<currency>|OPT|<stock>|<expiry>|<C or P>|<strike>|<shares per contract>" or "o:<currency>|STK|<symbol>|<ISIN>"
// (no name: a broker writes it differently from one year to the next, and it must stay one holding).
// An option's quantity is in contracts and its price is for ONE CONTRACT (quote x 100), so every sum in the portfolio code works as it does for a share.
// Between trades it is valued at the last price it was traded at: the page says so, because that is not a market price.
const clean = (s) => String(s ?? "").replace(/[|,]/g, " ").replace(/\s+/g, " ").trim();
export const optionRef = ({ ccy, under, expiry, right, strike, mult = 100 }) => `o:${clean(ccy)}|OPT|${clean(under)}|${expiry}|${right}|${+strike}|${+mult}`;
export const unlistedRef = ({ ccy, symbol, isin }) => `o:${clean(ccy)}|STK|${clean(symbol)}|${clean(isin)}`;
export const isOff = (ref) => String(ref || "").startsWith("o:");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function parseOff(ref) {
  if (!isOff(ref)) return null;
  const a = String(ref).slice(2).split("|"), ccy = a[0];
  if (a[1] === "OPT") { const [y, m, d] = a[3].split("-"), kind = a[4] === "P" ? "Put" : "Call"; return { type: "option", ccy, under: a[2], expiry: a[3], right: a[4], strike: +a[5], mult: +a[6] || 100, symbol: `${a[2]} ${+a[5]} ${kind} ${+d} ${MON[+m - 1]} ${y.slice(2)}`, name: `${a[2]} option: ${kind.toLowerCase()} at ${+a[5]}, expires ${+d} ${MON[+m - 1]} ${y}` }; }
  return { type: "unlisted", ccy, symbol: a[2], name: `${a[2]} (${ccy}), no market prices here`, isin: a[3] || null };
}
/** The option of an Interactive Brokers symbol ("USO   270115C00115000"), when the file has no strike / expiry columns. */
export function parseOcc(s) { const m = String(s || "").toUpperCase().match(/^([A-Z.]+)\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/); return m ? { under: m[1], expiry: `20${m[2]}-${m[3]}-${m[4]}`, right: m[5], strike: +m[6] / 1000 } : null; }
/** The price shown for such a holding: its last trade. No previous close, so it never adds to the day's change. */
export function offQuote(ref, txs) { const s = offSeries((txs || []).filter((t) => t.ref === ref)).get(ref); return s ? { price: s.close.at(-1), prevClose: null, currency: s.currency, date: s.time.at(-1), live: false, note: "last trade, no market price" } : null; }
/** Price series made from the portfolio's own trades: Map(ref -> {time, close, currency}). */
export function offSeries(txs) {
  const by = new Map();
  for (const t of txs || []) if (isOff(t.ref) && (t.type === "buy" || t.type === "sell") && +t.price >= 0) { if (!by.has(t.ref)) by.set(t.ref, new Map()); by.get(t.ref).set(t.date, +t.price); }
  return new Map([...by].map(([ref, m]) => { const time = [...m.keys()].sort(), close = time.map((d) => m.get(d)); return [ref, { time, close, high: close, low: close, currency: parseOff(ref).ccy }]; }));
}
