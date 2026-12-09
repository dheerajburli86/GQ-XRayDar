// The heatmaps under "Heatmaps" (Shankar Sir, Dec 2026): one list, in the order each person chooses (drag and drop),
// with the ones they do not want hidden. The menu's dropdown, the bar on the Heatmaps page and the click on
// "Heatmaps" itself (opens the first one) all read this, so the order is the same everywhere.
import { usePersistent } from "./storage.js";

/** key -> label, icon, the route that draws it, and one line of what it is. */
export const HEATMAP_CATS = [
  { key: "xasset", label: "Cross Asset Comparison", icon: "⊕", route: ["heatmap", { cat: "xasset" }], what: "Equities, bonds, commodities, currencies and crypto side by side, with a 1-year chart." },
  { key: "india", label: "India", icon: "🇮🇳", route: ["heatmap", { cat: "india", level: "sectors", country: "India" }], what: "Indian sectors; click one for its stocks." },
  { key: "us", label: "US", icon: "🇺🇸", route: ["heatmap", { cat: "us", level: "sectors", country: "United States" }], what: "US sectors; click one for its stocks." },
  { key: "global", label: "Global", icon: "🌐", route: ["heatmap", { cat: "global", level: "countries" }], what: "Every country; click one for its sectors." },
  { key: "sector", label: "Sector heatmap", icon: "▤", route: ["heatmap", { cat: "sector", level: "sectors" }], what: "Sectors across the world (GICS), drill to stocks." },
  { key: "watchlist", label: "Watchlist heatmap", icon: "☰", route: ["heatmap", { cat: "watchlist" }], what: "The stocks of one of your watchlists." },
  { key: "portfolio", label: "Portfolio heatmap", icon: "₹", route: ["heatmap", { cat: "portfolio" }], what: "Your holdings, sized by what they are worth." },
  { key: "etfs", label: "ETFs", icon: "◴", route: ["heatmap", { cat: "etfs" }], what: "Exchange-traded funds of India, the US or the world." },
  { key: "indices", label: "Indices", icon: "≋", route: ["heatmap", { cat: "indices" }], what: "Exchange indices (Nifty, Sensex, S&P 500 ...)." },
  { key: "crypto", label: "Crypto", icon: "₿", route: ["heatmap", { cat: "crypto" }], what: "Bitcoin and ether through their US-listed funds." },
  { key: "currency", label: "Currency", icon: "¤", route: ["heatmap", { cat: "currency" }], what: "Currency funds: the dollar, euro, yen and more." },
  { key: "commodities", label: "Commodities", icon: "⛏", route: ["heatmap", { cat: "commodities" }], what: "Gold, silver, oil, metals and farm goods." },
];
export const CAT_BY_KEY = new Map(HEATMAP_CATS.map((c) => [c.key, c]));
export const DEFAULT_ORDER = HEATMAP_CATS.map((c) => c.key);

/** A saved order with unknown keys dropped and new categories appended, so adding a heatmap never needs a migration. */
export function normaliseOrder(saved) {
  const ok = (Array.isArray(saved) ? saved : []).filter((k) => CAT_BY_KEY.has(k));
  const seen = new Set(ok);
  return [...new Set(ok), ...DEFAULT_ORDER.filter((k) => !seen.has(k))];
}
/** Move `key` to just before `beforeKey` (or to the end when beforeKey is null). */
export function moveKey(order, key, beforeKey) {
  if (key === beforeKey) return order;
  const rest = order.filter((k) => k !== key);
  const i = beforeKey == null ? rest.length : rest.indexOf(beforeKey);
  rest.splice(i < 0 ? rest.length : i, 0, key);
  return rest;
}

/** [visible categories in the user's order, full order, setOrder, hidden set, setHidden] */
export function useHeatmapCats() {
  const [saved, setOrder] = usePersistent("heatmaps.order", DEFAULT_ORDER);
  const [hiddenArr, setHiddenArr] = usePersistent("heatmaps.hidden", []);
  const order = normaliseOrder(saved);
  const hidden = new Set(Array.isArray(hiddenArr) ? hiddenArr : []);
  const visible = order.filter((k) => !hidden.has(k)).map((k) => CAT_BY_KEY.get(k));
  return { visible: visible.length ? visible : [CAT_BY_KEY.get(order[0])], order, setOrder, hidden, setHidden: (set) => setHiddenArr([...set]) };
}

/** Which category a heatmap route is showing (an explicit cat, else read off the drill parameters). */
export function catOfRoute(page, q) {
  if (page === "xasset") return "xasset";
  if (q.cat && CAT_BY_KEY.has(q.cat)) return q.cat;
  if (q.country === "India") return "india";
  if (q.country === "United States") return "us";
  if (q.level === "sectors" && !q.country) return "sector";
  return q.level || q.region || q.country ? "global" : null;
}
