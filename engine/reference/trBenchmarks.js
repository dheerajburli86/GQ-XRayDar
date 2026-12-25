// Benchmarks outside India with dividends put back in. Index companies license their own total-return levels, so each one is a large low-cost fund that
// copies the index, priced with its dividends reinvested: the return an investor really got, after the fund's small yearly cost.
export const TR_FUNDS = [
  { etf: "SPY", index: "S&P 500", country: "United States", region: "Americas" }, { etf: "QQQ", index: "Nasdaq-100", country: "United States", region: "Americas" }, { etf: "DIA", index: "Dow Jones Industrial Average", country: "United States", region: "Americas" }, { etf: "IWM", index: "Russell 2000", country: "United States", region: "Americas" }, { etf: "VTI", index: "US total market", country: "United States", region: "Americas" },
  { etf: "ACWI", index: "MSCI All Country World", country: "Global", region: "Global" }, { etf: "URTH", index: "MSCI World", country: "Global", region: "Global" }, { etf: "EFA", index: "MSCI EAFE", country: "Global", region: "Global" }, { etf: "EEM", index: "MSCI Emerging Markets", country: "Global", region: "Global" },
  { etf: "VGK", index: "Developed Europe", country: "Europe", region: "Europe" }, { etf: "EWU", index: "MSCI United Kingdom", country: "United Kingdom", region: "Europe" }, { etf: "EWG", index: "MSCI Germany", country: "Germany", region: "Europe" }, { etf: "EWQ", index: "MSCI France", country: "France", region: "Europe" }, { etf: "EWL", index: "MSCI Switzerland", country: "Switzerland", region: "Europe" },
  { etf: "EWJ", index: "MSCI Japan", country: "Japan", region: "Asia" }, { etf: "MCHI", index: "MSCI China", country: "China", region: "Asia" }, { etf: "EWH", index: "MSCI Hong Kong", country: "Hong Kong", region: "Asia" }, { etf: "EWT", index: "MSCI Taiwan", country: "Taiwan", region: "Asia" }, { etf: "EWY", index: "MSCI South Korea", country: "South Korea", region: "Asia" }, { etf: "EWS", index: "MSCI Singapore", country: "Singapore", region: "Asia" }, { etf: "INDA", index: "MSCI India", country: "India", region: "Asia" },
  { etf: "EWA", index: "MSCI Australia", country: "Australia", region: "Pacific" }, { etf: "EWC", index: "MSCI Canada", country: "Canada", region: "Americas" }, { etf: "EWZ", index: "MSCI Brazil", country: "Brazil", region: "Americas" },
];
/** Two lists of {date, close} for the same fund, plain and with dividends reinvested -> what dividends added per year, in percent; null when it makes no sense */
export function dividendLift(plain, total) {
  const p = new Map(plain.map((x) => [x.date, x.close])), both = total.filter((x) => p.has(x.date)); if (both.length < 250) return null;
  const a = both[0], b = both.at(-1), y = (Date.parse(b.date) - Date.parse(a.date)) / (365.25 * 86400e3), g = (s, e) => (e / s) ** (1 / y) - 1;
  const lift = 100 * (g(a.close, b.close) - g(p.get(a.date), p.get(b.date))); return Number.isFinite(lift) && lift > -0.05 && lift < 12 ? +lift.toFixed(2) : null;
}
