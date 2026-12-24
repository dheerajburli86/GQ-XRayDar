// Margins between a raw material and what is made from it, and two price ratios, from the futures series held (dollars). Pure.
const G = 42; // gallons in a barrel
export const SPREADS = [
  { key: "gascrack", name: "Petrol margin over crude ($ a barrel)", legs: ["RBUSD", "CLUSD"], f: (rb, cl) => rb * G - cl, who: "refiners" },
  { key: "dieselcrack", name: "Diesel margin over crude ($ a barrel)", legs: ["HOUSD", "CLUSD"], f: (ho, cl) => ho * G - cl, who: "refiners" },
  { key: "brentwti", name: "Brent minus WTI crude ($ a barrel)", legs: ["BZUSD", "CLUSD"], f: (b, w) => b - w, who: "buyers of Brent-linked crude" },
  { key: "goldsilver", name: "Gold price in ounces of silver (times)", legs: ["GCUSD", "SIUSD"], f: (g, s) => g / s, who: "jewellers and precious-metal sellers" },
  { key: "copperalu", name: "Copper price against aluminium (times)", legs: ["HGUSD", "ALIUSD"], f: (c, a) => (c * 2204.62) / a, who: "cable and wire makers" },
];
/** series: {key: {time, close}} -> one line per spread on the days both legs have a price: {key, name, time, values, now, monthAgo, yearAgo} */
export function spreads(series) {
  const out = [];
  for (const s of SPREADS) {
    const a = series[s.legs[0]], b = series[s.legs[1]];
    if (!a?.time?.length || !b?.time?.length) continue;
    const bm = new Map(b.time.map((t, i) => [t, b.close[i]])), time = [], values = [];
    a.time.forEach((t, i) => { const y = bm.get(t), x = a.close[i]; if (x > 0 && y > 0) { time.push(t); values.push(s.f(x, y)); } });
    if (values.length < 20) continue;
    const at = (days) => { const d = new Date(Date.parse(time.at(-1)) - days * 864e5).toISOString().slice(0, 10); let i = time.length - 1; while (i > 0 && time[i] > d) i--; return time[i] <= d ? values[i] : null; };
    out.push({ key: s.key, name: s.name, who: s.who, time, values, now: values.at(-1), monthAgo: at(30), yearAgo: at(365) });
  }
  return out;
}
