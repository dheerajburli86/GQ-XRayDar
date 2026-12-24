// India macro figures: official series (tas_macro_point) and the RBI's policy rate, which changes only at its meetings and is kept here by hand.
export const MACRO_SERIES = {
  cpi: { label: "Consumer price inflation", unit: "%", every: "month", from: "Ministry of Statistics", note: "Change in consumer prices on a year ago, all India." },
  gdp: { label: "GDP growth", unit: "%", every: "quarter", from: "Ministry of Statistics", note: "Change in real GDP on the same quarter a year ago." },
  iip: { label: "Factory output growth (IIP)", unit: "%", every: "month", from: "Ministry of Statistics", note: "Change in industrial production on a year ago." },
  in10y: { label: "10-year government bond yield", unit: "%", every: "month", from: "OECD", note: "Monthly average. It arrives a few months late." },
  repo: { label: "RBI repo rate", unit: "%", every: "meeting", from: "Reserve Bank of India", note: "The rate at which the RBI lends to banks." },
};
export const REPO = [["2019-10-04", 5.15], ["2020-03-27", 4.4], ["2020-05-22", 4], ["2022-05-04", 4.4], ["2022-06-08", 4.9], ["2022-08-05", 5.4], ["2022-09-30", 5.9], ["2022-12-07", 6.25], ["2023-02-08", 6.5], ["2025-02-07", 6.25], ["2025-04-09", 6], ["2025-06-06", 5.5], ["2025-12-05", 5.25], ["2026-10-07", 5.5], ["2026-12-04", 6]];
/** points: [{k, d, v}] -> one entry per series, oldest first, with its last value, the one before and a year earlier. */
export function macroCards(points, today) {
  const by = new Map();
  for (const p of points || []) (by.get(p.k) || by.set(p.k, []).get(p.k)).push([p.d, +p.v]);
  by.set("repo", [...REPO, ...(today > REPO.at(-1)[0] ? [[today, REPO.at(-1)[1]]] : [])]);
  return Object.entries(MACRO_SERIES).filter(([k]) => by.get(k)?.length).map(([k, def]) => {
    const s = by.get(k).sort((a, b) => (a[0] < b[0] ? -1 : 1)), last = s.at(-1), changed = k === "repo" ? REPO.at(-1)[0] : last[0], prev = k === "repo" ? REPO.at(-2) : s.at(-2) || null;
    const yr = `${+last[0].slice(0, 4) - 1}${last[0].slice(4)}`, ago = [...s].reverse().find(([d]) => d <= yr) || null;
    return { key: k, ...def, time: s.map((x) => x[0]), values: s.map((x) => x[1]), last: last[1], date: changed, prev: prev?.[1] ?? null, yearAgo: ago?.[1] ?? null };
  });
}
/** Inflation-adjusted policy rate: the repo rate less the latest inflation. */
export const realRate = (cards) => { const r = cards.find((c) => c.key === "repo"), i = cards.find((c) => c.key === "cpi"); return r && i ? r.last - i.last : null; };
