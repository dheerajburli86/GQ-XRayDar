// Where sales come from, by place and by product, as companies report it. Names differ from company to company; they are put into a few places by
// fixed rules, and a name that fits none is "Not stated". Pure.
export const REVENUE_MIX_VERSION = 1;
export const PLACES = ["United States", "Rest of the Americas", "Europe", "China", "India", "Japan", "Rest of Asia", "Middle East & Africa", "Not stated"];
const R = [
  [/^(u\.?\s?s\.?(\s?a\.?)?|usa|united states.*|domestic|us .*|.*\bunited states\b.*)$/i, "United States"], [/\b(north america|americas|canada|mexico|brazil|latin america|south america|argentina|chile)\b/i, "Rest of the Americas"],
  [/\b(china|hong kong|taiwan)\b/i, "China"], [/\bindia\b/i, "India"], [/\bjapan\b/i, "Japan"], [/\b(asia|apac|korea|singapore|australia|vietnam|thailand|malaysia|indonesia|philippines|pacific)\b/i, "Rest of Asia"],
  [/\b(europe|emea|uk|united kingdom|germany|france|italy|spain|netherlands|ireland|switzerland|euro|nordic|sweden|belgium|poland|russia)\b/i, "Europe"], [/\b(middle east|africa|israel|saudi|uae|emirates|turkey)\b/i, "Middle East & Africa"]];
export function placeOf(name) { const n = String(name || "").replace(/\b(segment|region|member|geographic|operations?)\b/gi, "").replace(/[_]+/g, " ").trim(); if (/^(non|outside|other|rest|foreign|international)/i.test(n)) return /asia/i.test(n) ? "Rest of Asia" : /americ/i.test(n) ? "Rest of the Americas" : /europ|emea/i.test(n) ? "Europe" : "Not stated"; return R.find(([re]) => re.test(n))?.[1] || "Not stated"; }
/** rows [{name, value}] -> [{name: place, value, share}] largest first. "North America" and "Americas" hold the US too, so they never count as US sales. */
export function byPlace(rows) {
  const m = new Map(); let t = 0; for (const r of rows || []) if (r.value > 0) { const p = placeOf(r.name); m.set(p, (m.get(p) || 0) + r.value); t += r.value; }
  return [...m].map(([name, value]) => ({ name, value, share: t ? value / t : 0 })).sort((a, b) => b.value - a.value);
}
/** The shares used by the screener, in %. US share is null when the company only gives "Americas" or gives no US line at all. */
export function mixShares(geo, product) {
  const p = byPlace(geo), get = (n) => { const x = p.find((y) => y.name === n); return x ? Math.round(x.share * 1000) / 10 : null; };
  const prod = (product || []).filter((x) => x.value > 0), sum = prod.reduce((s, x) => s + x.value, 0);
  return { us: get("United States"), china: get("China"), europe: get("Europe"), topProduct: prod.length > 1 && sum ? Math.round((Math.max(...prod.map((x) => x.value)) / sum) * 1000) / 10 : null };
}
/** holdings [{weight, geo: [{name, value}] | null, country, etf: [{country, weight}] | null}] -> the places behind the whole portfolio. */
export function behind(holdings) {
  const m = new Map(); let split = 0, home = 0, total = 0;
  const add = (p, w) => m.set(p, (m.get(p) || 0) + w);
  for (const h of holdings) {
    if (!(h.weight > 0)) continue; total += h.weight;
    const g = h.geo?.length ? byPlace(h.geo) : h.etf?.length ? byPlace(h.etf.map((c) => ({ name: c.country, value: c.weight }))) : null;
    if (g?.length) { split += h.weight; g.forEach((x) => add(x.name, h.weight * x.share)); } else { home += h.weight; add(placeOf(h.country), h.weight); }
  }
  return { rows: [...m].map(([name, w]) => ({ name, weight: total ? w / total : 0 })).sort((a, b) => b.weight - a.weight), split: total ? split / total : 0, home: total ? home / total : 0 };
}
/** Plain warnings about a portfolio leaning on one place. */
export function placeWarnings(b, limit = 0.6) {
  const out = []; const top = b.rows.find((r) => r.name !== "Not stated");
  if (top && top.weight >= limit) out.push(`${Math.round(top.weight * 100)}% rests on one place: ${top.name}.`);
  const cn = b.rows.find((r) => r.name === "China"); if (cn && cn.weight >= 0.15 && cn !== top) out.push(`${Math.round(cn.weight * 100)}% comes from China, which can be hit by trade rules between countries.`);
  if (b.home > 0.5) out.push(`${Math.round(b.home * 100)}% of the money is in companies that give no split by place; they are counted in their home country, so the real picture is wider.`);
  return out;
}
