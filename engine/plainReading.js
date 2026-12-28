// The figures of a page said in plain sentences, for someone who does not know the terms. It only words numbers that are already on the page:
// no new measure, no forecast, no advice. A figure that is missing is left out, never guessed.
const n1 = (x) => (Math.abs(x) >= 10 ? Math.round(x) : Math.round(x * 10) / 10);
const num = (x) => typeof x === "number" && Number.isFinite(x);
const move = (x) => (Math.abs(x) < 0.05 ? "flat" : `${x > 0 ? "up" : "down"} ${n1(Math.abs(x))}%`);

/** How many stocks take part. { pct50, pct200, newHigh, newLow, flag } -> { tone: "good" | "bad" | "mixed", lines } */
export function breadthReading({ pct50, pct200, newHigh, newLow, flag } = {}) {
  const lines = [];
  if (num(pct50)) lines.push(`${n1(pct50)} of every 100 stocks are above their 50-day average, so ${pct50 >= 60 ? "most stocks are rising with the market" : pct50 <= 40 ? "most stocks have been falling lately" : "stocks are split about evenly"}.`);
  if (num(pct200)) lines.push(`Over the longer run (200-day average) it is ${n1(pct200)} of every 100.`);
  if (num(newHigh) && num(newLow) && newHigh + newLow > 0) lines.push(`${newHigh} stock${newHigh === 1 ? "" : "s"} touched a new one-year high and ${newLow} a new one-year low.`);
  if (flag) lines.push("The index has been holding up better than the average stock, so a few large companies are carrying it.");
  const tone = !num(pct50) ? null : pct50 >= 60 && !flag ? "good" : pct50 <= 40 ? "bad" : "mixed";
  return { tone, word: { good: "Broad strength", bad: "Broad weakness", mixed: "Mixed" }[tone] || null, lines };
}

/** The market's own index in words, then who takes part. Changes are in %. */
export function marketReading({ name, d1, m1, m3, ew1m, ...breadth } = {}) {
  const b = breadthReading(breadth), lines = [];
  if (num(m1)) lines.push(`${name} is ${move(m1)} over the last month${num(m3) ? ` and ${move(m3)} over three months` : ""}${num(d1) ? `; on the latest day it was ${move(d1)}` : ""}.`);
  if (num(m1) && num(ew1m) && Math.abs(ew1m - m1) >= 0.5) lines.push(ew1m > m1 ? "The average stock did better than the biggest ones." : "The biggest stocks did better than the average one.");
  return { ...b, lines: [...lines, ...b.lines] };
}

/** One stock from its screen row. */
export function stockReading(f, country) {
  if (!f) return { lines: [] };
  const lines = [], y = f.ret12M, above = f.above200, r = f.rsRank, h = f.pctFromHigh52, pe = f.pe;
  if (num(y)) lines.push(`The price is ${move(y)} over one year${num(f.ret1M) ? ` and ${move(f.ret1M)} over one month` : ""}.`);
  if (typeof above === "boolean") lines.push(above ? "It is above its 200-day average, which people read as a rising long-term trend." : "It is below its 200-day average, which people read as a weak long-term trend.");
  if (num(r)) lines.push(`It has done better than ${Math.max(0, Math.min(99, Math.round(r)))} of every 100 stocks in ${country || "its country"}.`);
  if (num(h)) lines.push(Math.abs(h) < 1 ? "It is at its highest price of the last year." : `It is ${n1(Math.abs(h))}% below its highest price of the last year.`);
  if (num(pe) && pe > 0) lines.push(`The price is ${n1(pe)} times the yearly profit per share (P/E).`);
  return { lines };
}

/** Sector rotation: names per box. */
export function rotationReading(items = []) {
  const by = (q) => items.filter((s) => s.quadrant === q).map((s) => s.name), list = (a) => (a.length > 4 ? `${a.slice(0, 4).join(", ")} and ${a.length - 4} more` : a.join(", "));
  const out = [], add = (q, t) => { const a = by(q); if (a.length) out.push(`${t}: ${list(a)}.`); };
  add("Leading", "Ahead of the market and still gaining"); add("Weakening", "Ahead, but losing speed"); add("Improving", "Behind, but catching up"); add("Lagging", "Behind and still losing ground");
  return { lines: out };
}
