// A portfolio read against fixed, printed limits (tracker 19.SE-16, 19.TL-11, 19.SE-02): what is concentrated, what is weak, what cannot be read.
// rows: [{symbol, sector, currency, weight (0-1), flat}]. Points out facts to look at; it never says buy, sell or hold. Pure.
import { concentration } from "./portfolio.js";
import { momentumScore } from "./pillars.js";
export const PORTFOLIO_REVIEW_VERSION = 1;
export const REVIEW_RULES = { top1: 0.15, top5: 0.6, sector: 0.35, below200: 0.4, bearish: 0.25, loss: 0.15, debt: 1.5, pledge: 25, pe: 60, resultFall: -25, minDaily: 500000 };
const num = (v) => typeof v === "number" && Number.isFinite(v), p0 = (v) => `${Math.round(v * 100)}%`;
export function portfolioReview(rows, R = REVIEW_RULES) {
  const w = rows.reduce((s, r) => s + (r.weight || 0), 0); if (!(w > 0)) return null;
  const rs = rows.map((r) => ({ ...r, w: (r.weight || 0) / w, f: r.flat || {}, mom: r.flat ? momentumScore((k) => r.flat[k]).score : null })), out = [];
  const add = (area, bad, title, text, names = []) => out.push({ area, state: bad ? "look" : "ok", title, text, names });
  const c = concentration(rs.map((r) => r.w)), big = [...rs].sort((a, b) => b.w - a.w), sec = new Map(); for (const r of rs) sec.set(r.sector || "Not classified", (sec.get(r.sector || "Not classified") || 0) + r.w);
  const [sn, sw] = [...sec].sort((a, b) => b[1] - a[1])[0];
  add("Spread", c.top1 > R.top1, "Largest holding", `${big[0].symbol} is ${p0(c.top1)} of the value (look above ${p0(R.top1)}).`, c.top1 > R.top1 ? [big[0].symbol] : []);
  if (rs.length > 5) add("Spread", c.top5 > R.top5, "Top five together", `${p0(c.top5)} of the value (look above ${p0(R.top5)}). It behaves like about ${c.effective.toFixed(0)} equal holdings.`);
  add("Spread", sw > R.sector, "Largest sector", `${sn} is ${p0(sw)} of the value (look above ${p0(R.sector)}).`);
  const share = (area, title, known, hit, lim, say) => { const k = rs.filter(known), kw = k.reduce((s, r) => s + r.w, 0); if (kw < 0.3) { out.push({ area, state: "na", title, text: "Known for too little of the portfolio.", names: [] }); return; } const h = k.filter(hit).sort((a, b) => b.w - a.w), hw = h.reduce((s, r) => s + r.w, 0) / kw; add(area, lim === 0 ? h.length > 0 : hw > lim, title, say(hw, h.length), h.map((r) => r.symbol)); };
  share("Price", "Below the 200-day average", (r) => typeof r.f.above200 === "boolean", (r) => !r.f.above200, R.below200, (x, n) => `${n} holdings, ${p0(x)} of the value (look above ${p0(R.below200)}).`);
  share("Price", "Falling momentum", (r) => r.mom != null, (r) => r.mom <= 35, R.bearish, (x, n) => `${n} holdings score 35 or less, ${p0(x)} of the value (look above ${p0(R.bearish)}).`);
  share("Business", "Making a loss", (r) => num(r.f.netMargin), (r) => r.f.netMargin < 0, R.loss, (x, n) => `${n} holdings, ${p0(x)} of the value (look above ${p0(R.loss)}).`);
  share("Business", "Heavy debt", (r) => num(r.f.debtToEquity), (r) => r.f.debtToEquity > R.debt, 0.25, (x, n) => `${n} holdings have debt above ${R.debt}× equity, ${p0(x)} of the value (look above 25%). Banks are normally above it.`);
  share("Business", "High price for the profit", (r) => num(r.f.pe), (r) => r.f.pe > R.pe, 0.3, (x, n) => `${n} holdings trade above ${R.pe}× profit, ${p0(x)} of the value (look above 30%).`);
  if (rs.some((r) => num(r.f.pledgePct))) { const h = rs.filter((r) => r.f.pledgePct >= R.pledge); add("Business", h.length > 0, "Promoter shares pledged", h.length ? `${h.length} holdings have ${R.pledge}% or more pledged.` : `None has ${R.pledge}% or more pledged.`, h.map((r) => r.symbol)); }
  if (rs.some((r) => num(r.f.resProfitYoY))) { const h = rs.filter((r) => r.f.resProfitYoY <= R.resultFall && r.f.resDays <= 100); add("Business", h.length > 0, "Weak latest result", h.length ? `Profit fell ${-R.resultFall}% or more on the year in ${h.length} holdings.` : "No holding's profit fell by a quarter or more in its latest quarter.", h.map((r) => r.symbol)); }
  share("Selling", "Hard to sell quickly", (r) => num(r.f.tradedValueUsd), (r) => r.f.tradedValueUsd < R.minDaily, 0.1, (x, n) => `${n} holdings trade under $0.5 million a day, ${p0(x)} of the value (look above 10%).`);
  const avg = (get) => { let a = 0, s = 0; for (const r of rs) { const v = get(r); if (num(v)) { a += v * r.w; s += r.w; } } return s >= 0.3 ? Math.round(a / s) : null; };
  return { checks: out, look: out.filter((x) => x.state === "look").length, ok: out.filter((x) => x.state === "ok").length, scores: { technical: avg((r) => r.f.scoreTech), fundamental: avg((r) => r.f.scoreFund), momentum: avg((r) => r.mom) }, rows: rs.map((r) => ({ symbol: r.symbol, momentum: r.mom })) };
}
