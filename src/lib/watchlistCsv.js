// Watchlist import with when / at what price a stock was added. Wraps the engine's parseListText (symbols, target,
// stop, note) and reads the optional Date and Price columns here, so the engine itself is untouched.
import { parseListText } from "../../engine/watchlist.js";
import { parseDate } from "../../engine/portfolio.js";

const split = (s) => s.split(/[,;\t]/).map((x) => x.trim().replace(/^"|"$/g, ""));
const DATE = ["date", "added", "added on", "trade date", "buy date"];
const PRICE = ["price", "added price", "buy price", "avg price", "average price", "rate"];

export function parseWatchlistImport(text, resolve) {
  const out = parseListText(text, resolve);
  const lines = String(text || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  if (lines.length < 2) return out;
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const sc = head.findIndex((h) => ["symbol", "ticker", "tradingsymbol", "scrip", "instrument"].includes(h));
  const dc = DATE.map((n) => head.indexOf(n)).find((i) => i >= 0);
  const pc = PRICE.map((n) => head.indexOf(n)).find((i) => i >= 0);
  if (sc < 0 || (dc == null && pc == null)) return out;
  const by = new Map();
  for (const ln of lines.slice(1)) {
    const r = split(ln); const sym = String(r[sc] || "").toUpperCase().replace(/^(NSE|BSE|NASDAQ|NYSE):/, "").trim();
    if (!sym || by.has(sym)) continue;
    const e = {}; const d = dc != null && r[dc] ? parseDate(r[dc]) : null; if (d) e.addedAt = d;
    const p = pc != null ? parseFloat(String(r[pc] || "").replace(/[₹$,\s]/g, "")) : NaN; if (p > 0) e.addedPrice = p;
    by.set(sym, e);
  }
  return { ...out, items: out.items.map((it) => ({ ...it, ...(by.get(it.symbol) || {}) })) };
}
