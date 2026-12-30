// How Yahoo Finance spells one of our listings. A listing outside the US always carries its exchange's ending: the bare ticker would be another company or its US copy.
const SUFFIX = { Argentina: ["BA"], Australia: ["AX"], Austria: ["VI"], Belgium: ["BR"], Brazil: ["SA"], Canada: ["TO", "V", "NE", "CN"], Chile: ["SN"], "Czech Republic": ["PR"], Denmark: ["CO"], Finland: ["HE"], France: ["PA"], Germany: ["DE", "F"], Greece: ["AT"],
  "Hong Kong": ["HK"], Iceland: ["IC"], Indonesia: ["JK"], Ireland: ["IR", "L"], Israel: ["TA"], Italy: ["MI"], Japan: ["T"], Malaysia: ["KL"], Mexico: ["MX"], Netherlands: ["AS"], "New Zealand": ["NZ"], Norway: ["OL"], Poland: ["WA"], Portugal: ["LS"], Singapore: ["SI"],
  "South Africa": ["JO"], "South Korea": ["KS", "KQ"], Spain: ["MC"], Sweden: ["ST"], Switzerland: ["SW"], Taiwan: ["TW", "TWO"], Thailand: ["BK"], Turkey: ["IS"], "United Kingdom": ["L"] };
/** Spellings to try, the likeliest first; [] = none is known, so the stored close stays. */
export function yahooSymbols({ symbol, country, universe }) {
  const s = String(symbol || "").trim(), u = String(universe || ""); if (!s || /^india_|_indices$|^crypto$/.test(u) || country === "India") return [];
  if (/^us_/.test(u) || country === "United States") return /^[A-Z0-9.]+$/.test(s) ? [s.replace(/\./g, "-")] : [];
  const c = String(country || "").toLowerCase().replace(/_/g, " ").replace(/\b[a-z]/g, (x) => x.toUpperCase());
  if (c === "China") return /^\d{6}$/.test(s) ? [`${s}.${/^[569]/.test(s) ? "SS" : "SZ"}`] : [];
  const ends = SUFFIX[c]; if (!ends) return [];
  const own = ends.find((e) => s.endsWith(`.${e}`)); if (own) return [s];
  const base = c === "Hong Kong" && /^\d+$/.test(s) ? s.replace(/^0+/, "").padStart(4, "0") : c === "Mexico" ? s.replace(/[^A-Za-z0-9]/g, "") : c === "Argentina" ? s.replace(/\.CI$/, "") : s.replace(/[._/ ]/g, "-");
  return ends.map((e) => `${base}.${e}`);
}
