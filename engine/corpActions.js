// Corporate actions as filed ("Bonus 3:1", "Face Value Split ... From Rs 10/- To Rs 2/-", "Interim Dividend - Rs 8.50 Per Share"): what each did
// to one share. ratio = shares held after for each share before (engine convention of tas_nse_ca_factor).
const N = (s) => parseFloat(String(s).replace(/,/g, ""));
export function actionInfo(cat, text) {
  const t = String(text || "");
  if (cat === "Bonus") { const m = t.match(/bonus\D{0,30}?(\d+)\s*:\s*(\d+)/i); if (m && +m[2]) return { ratio: (+m[1] + +m[2]) / +m[2], note: `${m[1]} free for every ${m[2]} held` }; }
  if (cat === "Split" || cat === "Consolidation") { const m = t.match(/(?:from\s+)?r[se]s?\.?\s*([\d.]+)\D+?to\s+r[se]s?\.?\s*([\d.]+)/i); if (m && N(m[2])) return { ratio: N(m[1]) / N(m[2]), note: `Face value ₹${N(m[1])} to ₹${N(m[2])}` }; }
  if (cat === "Rights") { const m = t.match(/(\d+)\s*:\s*(\d+)/), p = t.match(/(?:premium|@|at)\D{0,12}r?s?\.?\s*([\d.]+)/i); if (m) return { ratio: null, note: `Right to buy ${m[1]} for every ${m[2]} held${p ? `, premium ₹${N(p[1])}` : ""}` }; }
  if (cat === "Dividend") { const a = [...t.matchAll(/r[se]s?\.?\s*-?\s*([\d,]+(?:\.\d+)?)\s*(?:\/-)?\s*(?:per|p\/?s|ps)/gi)].map((m) => N(m[1])).filter((v) => v > 0); if (a.length) return { ratio: null, dividend: a.reduce((s, v) => s + v, 0), note: `₹${+a.reduce((s, v) => s + v, 0).toFixed(4)} a share` }; }
  return { ratio: null, note: "" };
}
/** Holding of 100 shares after every bonus / split / consolidation from the first action listed to the last. */
export const growthOf100 = (rows) => rows.reduce((s, r) => { const x = actionInfo(r.cat, r.text).ratio; return x > 0 ? s * x : s; }, 100);
