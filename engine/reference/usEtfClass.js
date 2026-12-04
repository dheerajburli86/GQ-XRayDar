// VENDORED SNAPSHOT (2026-12-04) of heatmap-dashboard/src/utils/usEtfClass.js. Do not edit by hand; copy again.
// US ETF classification for the US tile's "ETFs" view.
//
// Primary evidence is instruments.etf_category, written by
// pipeline/populate_us_etf_category.py from the provider's category CSVs. A
// row the provider files never listed (newer launches, OTC-quoted UCITS
// lines) arrives with it blank and used to publish as a fifth
// "Unclassified" bucket. Those rows now resolve, in order, through:
//
//   1. US_ETF_CATEGORY_OVERRIDES -- a curated symbol table, each entry
//      judged from the fund's own name against the provider's definitions;
//   2. a name rule mirroring those definitions, for rows not curated yet;
//   3. Equity & Commodities, the provider's catch-all for long-only funds.
//
// The provider's definitions, read off the checked-in CSVs:
//   alternative  = "Structured outcome" (buffer / floor / autocallable /
//                  laddered-hedge funds), "Hedge fund strategies",
//                  "Tactical tools"
//   long_short   = long/short hedge strategies
//   currency     = FX "Pair" / "Basket" funds
//   equity_commodities = everything long-only, INCLUDING option-income
//                  overlays (JEPI/QYLD are not in the Alternative file) and
//                  commodity funds/futures.
// So a buffer fund is Alternatives while an "options income" fund is not,
// and a fund whose name merely says "non currency hedged" is not Currency.

export const US_ETF_CATEGORY_LABEL = {
  equity_commodities: "Equity & Commodities", currency: "Currency", alternative: "Alternatives",
  leveraged_inverse: "Leveraged & Inverse", fixed_income_leveraged: "Fixed Income — Leveraged",
  long_short: "Long / Short", fixed_income: "Fixed Income",
};

const ALT = "alternative";
// Curated 2026-10-07 from the 75 active us_etfs rows with a blank
// etf_category. Only the structured-outcome funds need an entry: every other
// row in that set (UCITS equity lines, thematic equity, silver/gold/commodity
// funds, electricity futures, option-income equity) is Equity & Commodities,
// which is also the fallback, so listing them would add nothing.
export const US_ETF_CATEGORY_OVERRIDES = {
  PQV: ALT,   // PGIM S&P 500 Quarterly Buffer 5 ETF
  PQX: ALT,   // PGIM S&P 500 Quarterly Buffer 10 ETF
  PQXV: ALT,  // PGIM S&P 500 Quarterly Buffer 15 ETF
  PQXX: ALT,  // PGIM S&P 500 Quarterly Buffer 20 ETF
  PMDE: ALT,  // PGIM S&P 500 Max Buffer ETF - December
  JULI: ALT,  // AllianzIM International Equity Buffer15 Uncapped Jul ETF
  ARKE: ALT,  // ARK DIET Q3 Buffer ETF
  LADM: ALT,  // Pacer Swan SOS Laddered Moderate ETF
  MFEB: ALT,  // Pacer Swan SOS Moderate (February) ETF
  MNVR: ALT,  // Pacer Swan SOS Moderate (November) ETF
  ACYQ: ALT,  // FT Vest Autocallable Barrier & High Income ETF
};

// Structured outcome, built from the names the provider files under that
// category. Word-bounded so "Buffett" cannot match; "Buffer10/15/20" is
// AllianzIM's naming, "Swan SOS" is Pacer's hedged-outcome family, "Target
// Income" is FT Vest's (Amplify's "12% Target Income" is an option-income
// overlay, so it is deliberately NOT matched), "Structured Alt Protection"
// is Calamos's. Checked against every other provider file: no hit outside
// funds the provider itself files as "Structured outcome".
const STRUCTURED_OUTCOME = /\b(buffer\d*|buffered|floor|autocallable|barrier|defined (?:outcome|protection|wealth)|target outcome|ft vest .*target income|swan sos|structured alt|equity defined|accelerated (?:return|plus)|\d+ ?(?:yr|year|mo|month) (?:protection|buffer))\b/i;
const LONG_SHORT = /\b(long[\s/-]*short|market neutral|equity hedged)\b/i;
// A currency fund names the currency trade itself. "Non CCY hedged" /
// "currency hedged" describe an equity fund's share class, not an FX fund.
// "Hard Currency" / "Local Currency" name an EM bond fund's denomination.
const CURRENCY = /\b(currencyshares|(?<!hard |local )currency (?:etf|fund|basket|strategy)|(?:usd|dollar|yen|euro|yuan) (?:bullish|bearish|index fund))\b/i;

export function inferUsEtfCategory(e) {
  const sym = String(e.symbol || "").toUpperCase();
  if (US_ETF_CATEGORY_OVERRIDES[sym]) return US_ETF_CATEGORY_OVERRIDES[sym];
  const name = String(e.name || "");
  if (STRUCTURED_OUTCOME.test(name)) return "alternative";
  if (LONG_SHORT.test(name)) return "long_short";
  if (CURRENCY.test(name)) return "currency";
  return "equity_commodities";
}

export function usEtfClass(e) {
  const raw = String(e.etf_category || "").trim() || inferUsEtfCategory(e);
  return US_ETF_CATEGORY_LABEL[raw] || raw.charAt(0).toUpperCase() + raw.slice(1);
}
