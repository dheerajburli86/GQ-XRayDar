// Shareholders above 1% (quarterly shareholding pattern): kind of holder in plain words, and what changed between two filings. Pure helpers.
export function holderGroup(kind = "") {
  if (/MutualFund/i.test(kind)) return "Mutual fund";
  if (/Insurance/i.test(kind)) return "Insurance";
  if (/AlternativeInvestment/i.test(kind)) return "Indian fund (AIF)";
  if (/Provident|Pension/i.test(kind)) return "Pension fund";
  if (/ForeignPortfolio|InstitutionsForeign|ForeignInst|ForeignDirect|ForeignVenture|SovereignWealth|OverseasDeposit/i.test(kind)) return "Foreign fund";
  if (/Individual|NonResidentIndian|HinduUndivided|KeyManagerial|ForeignNational|Directors|Relatives/i.test(kind)) return "Person";
  if (/BodiesCorporate|ForeignCompan|Compan/i.test(kind)) return "Company";
  return "Other";
}
/** Percent now and before (null = not named in that filing) -> the change in points and its name. A move under 0.05 points is no change. */
export function stakeChange(pct, prev) {
  const diff = Math.round(((pct ?? 0) - (prev ?? 0)) * 100) / 100;
  return { diff, change: prev == null && pct != null ? "New above 1%" : pct == null ? "Now below 1%" : Math.abs(diff) < 0.05 ? "No change" : diff > 0 ? "Raised" : "Cut" };
}
/** Filing lines of followed names -> one line per company and holder: the newest filing against the one before. */
export function latestStakes(lines) {
  const dates = new Map(), by = new Map(), key = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().split(" ").sort().join(" ");
  for (const l of lines) { if (!dates.has(l.symbol)) dates.set(l.symbol, new Set()); dates.get(l.symbol).add(l.d); const k = `${l.symbol}|${key(l.h)}`; if (!by.has(k)) by.set(k, []); by.get(k).push(l); }
  return [...by.values()].map((a) => { a.sort((x, y) => (x.d < y.d ? 1 : -1)); const now = a.find((x) => x.latest), prev = now ? a.find((x) => x.d < now.d) : a[0]; return { ...(now || prev), pct: now?.pct ?? null, prev: prev?.pct ?? null, d: (now || prev).d, ...stakeChange(now?.pct ?? null, prev?.pct ?? null) }; });
}
