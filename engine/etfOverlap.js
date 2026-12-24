// How much two funds hold the same things: the sum, over the companies both hold, of the smaller of the two weights. Pure.
const key = (h) => String(h.symbol || h.name || "").toUpperCase().replace(/\.(NS|BO)$/, "").replace(/[^A-Z0-9]/g, "");
export function overlap(a, b) {
  const m = new Map(a.map((h) => [key(h), h])), common = [];
  for (const h of b) { const x = m.get(key(h)); if (x && key(h)) common.push({ symbol: h.symbol || h.name, name: h.name || x.name || "", a: x.weight, b: h.weight, both: Math.min(x.weight, h.weight) }); }
  common.sort((x, y) => y.both - x.both);
  const s = (l) => l.reduce((t, h) => t + (h.weight || 0), 0);
  return { pct: common.reduce((t, c) => t + c.both, 0), common, seenA: s(a), seenB: s(b) };
}
