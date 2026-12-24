// Everything a person owns on one page: what the trades already give (stocks, ETFs, cash) plus mutual fund units and assets with no daily price
// (AIF, PMS, bonds, deposits, gold, property ...), which the person values by hand. Pure helpers; amounts are in the asset's own currency until `fx`.
import { xirr } from "./portfolio.js";
export const OTHER_ASSETS_VERSION = "1.0";
export const ASSET_KINDS = [["mf", "Mutual fund"], ["aif", "AIF"], ["pms", "PMS"], ["bond", "Bond"], ["fd", "Fixed deposit"], ["cash", "Cash and savings"], ["gold", "Gold and silver"], ["realestate", "Property"], ["nps", "NPS / PF"], ["other", "Other"]];
export const kindLabel = (k) => ASSET_KINDS.find(([v]) => v === k)?.[1] || "Other";
const num = (v) => { const n = typeof v === "string" ? Number(v.replace(/,/g, "")) : v; return v === "" || v == null || !Number.isFinite(n) ? null : n; };
/** A form -> a stored asset, or a plain message about what is missing. */
export function cleanAsset(f) {
  const a = { kind: ASSET_KINDS.some(([k]) => k === f.kind) ? f.kind : "other", name: String(f.name || "").trim().slice(0, 120), ccy: f.ccy || "INR", cost: num(f.cost), date: f.date || null, note: String(f.note || "").trim().slice(0, 200) || null };
  if (!a.name) throw new Error("Give it a name.");
  if (a.cost != null && a.cost < 0) throw new Error("The amount invested cannot be below zero.");
  if (a.kind === "mf") { a.units = num(f.units); a.code = f.code || null; a.ccy = "INR"; if (!a.code) throw new Error("Pick the fund from the list."); if (!(a.units > 0)) throw new Error("Enter the number of units you hold."); }
  else { a.value = num(f.value); a.valueDate = f.valueDate || null; if (a.value == null || a.value < 0) throw new Error("Enter what it is worth now."); }
  return a;
}
/** Assets with today's value, gain and yearly return. `nav(code)` -> {nav, date}; `fx(ccy)` -> rate into the page's currency or null. */
export function valueAssets(assets, { nav = () => null, fx = () => 1, today }) {
  return (assets || []).map((a) => {
    const n = a.kind === "mf" ? nav(a.code) : null, own = a.kind === "mf" ? (n?.nav != null && a.units != null ? n.nav * a.units : null) : a.value, asOf = a.kind === "mf" ? n?.date || null : a.valueDate || null, r = fx(a.ccy || "INR");
    const value = own != null && r != null ? own * r : null, cost = a.cost != null && r != null ? a.cost * r : null, gain = own != null && a.cost > 0 ? own / a.cost - 1 : null;
    const end = asOf || today, days = a.date && end ? (Date.parse(end) - Date.parse(a.date)) / 86400_000 : 0;
    const yearly = gain != null && days >= 365 ? xirr([{ date: a.date, amount: -a.cost }, { date: end, amount: own }]) : null;
    return { ...a, own, asOf, value, cost, costOwn: a.cost, gain, yearly, old: a.kind !== "mf" && (!asOf || (Date.parse(today) - Date.parse(asOf)) / 86400_000 > 100) };
  });
}
/** One list by class, with its share of everything. */
export function byClass(parts) {
  const m = new Map(); let total = 0;
  for (const p of parts) { if (p.value == null) continue; m.set(p.label, (m.get(p.label) || 0) + p.value); total += p.value; }
  return { total, rows: [...m].map(([label, value]) => ({ label, value, share: total > 0 ? value / total : null })).sort((a, b) => b.value - a.value) };
}
