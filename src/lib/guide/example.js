// An account with no portfolio (or watchlist) yet would find every tab of those pages missing in the demonstration. So the
// guide makes an example first and takes it away at the end. It is only ever made when there is none, it carries its own
// id, and it is removed only while it is still exactly as the guide made it: anything the person added is kept.
import { load, save } from "../storage.js";
export const EXAMPLE_ID = "guide-example";
const NEEDS = { portfolio: "portfolios", pms: "portfolios", watchlists: "watchlists" };
const day = (back) => new Date(Date.now() - back * 86400000).toLocaleDateString("en-CA");

export function makeExample(key, d) {
  const doc = NEEDS[key]; if (!doc || !d.rows?.length) return false;
  const now = load(doc, null), empty = !now || (Array.isArray(now) ? !now.length : !Object.keys(now).length);
  if (!empty) return false;
  const want = d.settings?.market === "US" ? "United States" : "India";
  const big = (c) => d.rows.filter((r) => r.sec.assetClass === "Stock" && r.sec.country === c && r.flat.close > 0).sort((a, b) => (b.sec.capUsdNow || b.sec.capUsd || 0) - (a.sec.capUsdNow || a.sec.capUsd || 0)).slice(0, 6);
  const top = big(want).length > 3 ? big(want) : d.rows.filter((r) => r.sec.assetClass === "Stock" && r.flat.close > 0).slice(0, 6);
  if (!top.length) return false;
  if (doc === "watchlists") { save(doc, { [EXAMPLE_ID]: { name: "Example (made by the guide)", ids: top.map((r) => r.id), weights: {} } }); return true; }
  const txs = [{ id: "gx0", date: day(371), type: "cash_in", amount: 1000000 }];
  top.forEach((r, i) => { const p = r.flat.close / (1 + (r.flat.ret12M || 0) / 100); txs.push({ id: `gx${i + 1}`, date: day(365), type: "buy", ref: `s:${r.id}`, qty: Math.max(1, Math.round(140000 / p)), price: +p.toFixed(2), fees: 0 }); });
  save(doc, [{ id: EXAMPLE_ID, name: "Example (made by the guide)", base: top[0].sec.currency || "INR", benchmark: null, targets: {}, txs, cashAccount: true, createdAt: new Date().toISOString() }]);
  return true;
}
export function clearExample() {
  const p = load("portfolios", null);
  if (Array.isArray(p) && p.some((x) => x.id === EXAMPLE_ID && (x.txs || []).every((t) => String(t.id).startsWith("gx")))) save("portfolios", p.filter((x) => x.id !== EXAMPLE_ID));
  const w = load("watchlists", null);
  if (w?.[EXAMPLE_ID]?.name === "Example (made by the guide)") { const next = { ...w }; delete next[EXAMPLE_ID]; save("watchlists", next); }
}
