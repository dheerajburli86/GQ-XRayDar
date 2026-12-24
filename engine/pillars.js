// Six fundamental pillars, each 0-100 with its own plain sentence (tracker 1.2-03, 1.2-05), and a 0-100 momentum score with bands (2.6-02).
// Pillars read reported statements (engine/fundCharts.js shape); momentum reads the stored screen fields. Fixed scales, printed on the page; a pillar
// or part whose numbers are not held is left out, never scored as zero. Descriptions, not advice.
import { cagr } from "./fundCharts.js";
export const PILLARS_VERSION = 1;
const num = (v) => typeof v === "number" && Number.isFinite(v), clamp = (x) => Math.max(0, Math.min(1, x));
const sc = (v, lo, hi) => (num(v) ? clamp((v - lo) / (hi - lo)) : null);
const mean = (a) => { const x = a.filter(num); return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null; };
export const bandOf = (v) => (v == null ? "Not available" : v >= 67 ? "Strong" : v >= 40 ? "Middling" : "Weak");

export function sixPillars(fs, { pe = null } = {}) {
  const a = fs?.annual?.m, P = fs?.annual?.periods || []; if (!a?.netProfit) return null;
  let n = P.length - 1; while (n >= 0 && !num(a.netProfit[n])) n--; if (n < 0) return null;
  const v = (k, i = n) => (i >= 0 && num(a[k]?.[i]) ? a[k][i] : null), div = (x, y) => (num(x) && num(y) && y > 0 ? x / y : null), lender = !!fs.lender;
  const sum3 = (k) => { const x = [n, n - 1, n - 2].map((i) => v(k, i)); return x.every(num) ? x[0] + x[1] + x[2] : null; };
  const g = (k) => (n >= 3 ? cagr([a[k]?.[n - 3] ?? null, a[k]?.[n] ?? null], [P[n - 3], P[n]]) : null);
  const pct = (x) => (num(x) ? x * 100 : null), F = (x, u, d = 1) => `${x.toFixed(d)}${u}`;
  const part = (label, raw, lo, hi, unit, d) => ({ label, raw, points: sc(raw, lo, hi), text: num(raw) ? `${label} ${F(raw, unit, d)}` : null });
  const debt = v("debt"), eq = v("equity"), int = v("interest");
  const defs = [
    ["growth", "Growth", [part("sales growth", g("revenue"), 0, 20, "% a year"), part("profit growth", g("netProfit"), 0, 25, "% a year")], "How fast sales and profit grew over three years"],
    ["profit", "Profitability", [part("return on equity", pct(div(v("netProfit"), eq)), 5, 25, "%"), part("net margin", pct(div(v("netProfit"), v("revenue"))), 0, 20, "%")], "How much profit it makes on its money and its sales"],
    ["efficiency", "Efficiency", lender ? [] : [part("sales per unit of assets", div(v("revenue"), v("assets")), 0.2, 1.5, "×", 2), part("days customers take to pay", num(v("receivables")) && v("revenue") > 0 ? (v("receivables") / v("revenue")) * 365 : null, 150, 20, " days", 0)], "How hard its assets work and how fast it is paid"],
    ["solvency", "Solvency", lender ? [] : [part("debt to equity", eq > 0 && num(debt) ? debt / eq : null, 2, 0, "×", 2), part("interest cover", num(int) && num(v("opProfit")) ? (int > 0 ? v("opProfit") / int : 20) : null, 1, 8, "×")], "Whether it can carry its debt"],
    ["quality", "Quality of profit", [...(lender ? [] : [part("cash made for each unit of profit", div(sum3("cfo"), sum3("netProfit")), 0.3, 1.1, "×", 2)]), part("share of profit that is other income", v("pbt") > 0 && num(v("otherIncome")) ? (v("otherIncome") / v("pbt")) * 100 : null, 60, 10, "%", 0)], "Whether the profit is real cash from the business"],
    ["value", "Value", [part("P/E", num(pe) && pe > 0 ? pe : null, 60, 10, "×")], "How low the price is against profit"],
  ];
  const pillars = defs.map(([key, label, parts, what]) => {
    const m = mean(parts.map((x) => x.points)), score = m == null ? null : Math.round(m * 100), have = parts.filter((x) => x.points != null);
    return { key, label, what, score, band: bandOf(score), parts, sentence: score == null ? (lender && !parts.length ? "Not used for banks and lenders." : "The numbers for this are not held.") : `${bandOf(score)}: ${have.map((x) => x.text).join(", ")}.` };
  });
  const have = pillars.filter((x) => x.score != null), score = have.length >= 3 ? Math.round(mean(have.map((x) => x.score))) : null;
  const best = [...have].sort((x, y) => y.score - x.score)[0], worst = [...have].sort((x, y) => x.score - y.score)[0];
  return { score, band: bandOf(score), used: have.length, asOf: P[n], pillars, sentence: score == null ? "Too few pillars have numbers for an overall score." : `${bandOf(score)} overall. Strongest on ${best.label.toLowerCase()}, weakest on ${worst.label.toLowerCase()}.` };
}

/** get(key) returns a stored screen field. Five equal parts; needs three. */
export function momentumScore(get) {
  const avg = (keys, lo, hi) => mean(keys.map((k) => sc(get(k), lo, hi))), yes = (keys) => mean(keys.map((k) => { const v = get(k); return v === true ? 1 : v === false ? 0 : null; }));
  const parts = [["RSI", avg(["rsiD", "rsiW", "rsiM"], 30, 70)], ["Returns", mean([sc(get("ret1M"), -10, 10), sc(get("ret3M"), -20, 20), sc(get("ret6M"), -30, 30)])], ["Against the market", sc(get("rscChg_country_3M"), -15, 15)], ["Closeness to the year's high", sc(get("pctFromHigh52"), -35, 0)], ["Averages and MACD", yes(["above50", "above200", "macdD", "macdW"])]].filter((x) => x[1] != null).map(([label, v]) => ({ label, score: Math.round(v * 100) }));
  return parts.length < 3 ? { score: null, band: null, parts } : { score: Math.round(mean(parts.map((p) => p.score))), band: momentumBand(mean(parts.map((p) => p.score))), parts };
}
export const MOMENTUM_BANDS = ["Bearish", "Neutral", "Bullish"];
export const momentumBand = (v) => (v == null ? null : v >= 65 ? "Bullish" : v <= 35 ? "Bearish" : "Neutral");

/** One plain sentence for a headline score. parts: [{label, score}] of what it is made of (optional). */
export function scoreSentence(kind, v, parts = []) {
  if (v == null) return "No score: the numbers for it are not held.";
  const p = parts.filter((x) => num(x.score)).sort((a, b) => b.score - a.score), tail = p.length > 1 && p[0].score - p.at(-1).score >= 10 ? ` Best on ${p[0].label.toLowerCase()} (${Math.round(p[0].score)}), weakest on ${p.at(-1).label.toLowerCase()} (${Math.round(p.at(-1).score)}).` : "";
  const W = { technical: ["The price trend and strength mostly agree on the up side.", "The price signals are mixed.", "The price trend and strength are mostly weak."], fundamental: ["Growth, margins and returns are mostly good.", "Some business figures are good, others are not.", "Growth, margins or returns are mostly weak."],
    combined: ["Both the price and the business read well.", "Price and business together are in the middle.", "Price and business together read weak."], momentum: ["The price has been moving up with force.", "No clear direction in the price.", "The price has been moving down."] }[kind];
  return `${W[v >= 67 ? 0 : v >= 40 ? 1 : 2]}${tail}`;
}
