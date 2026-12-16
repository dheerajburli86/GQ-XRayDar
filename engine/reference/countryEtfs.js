// Single-country ETFs listed in the US are filed under the US (their listing country) in the nightly security master, so a
// portfolio of EWY / EWZ / UAE read as "Region US, Country United States". Their exposure is the country they track.
// Country -> region uses the same names the rest of the app does (Israel sits in Asia, Turkey in Europe, Canada is Other Americas).
const REGION = {
  "South Korea": "Asia", Japan: "Asia", "Hong Kong": "Asia", Taiwan: "Asia", China: "Asia", India: "Asia", Australia: "Asia", "New Zealand": "Asia", Singapore: "Asia",
  Malaysia: "Asia", Thailand: "Asia", Indonesia: "Asia", Philippines: "Asia", Vietnam: "Asia", Israel: "Asia", "United Arab Emirates": "Asia", "Saudi Arabia": "Asia", Qatar: "Asia",
  Germany: "Europe", France: "Europe", Italy: "Europe", Spain: "Europe", Netherlands: "Europe", Belgium: "Europe", Switzerland: "Europe", Sweden: "Europe", Norway: "Europe", Denmark: "Europe",
  Finland: "Europe", Austria: "Europe", Ireland: "Europe", Poland: "Europe", Greece: "Europe", Turkey: "Europe", "United Kingdom": "Europe",
  Brazil: "LATAM", Mexico: "LATAM", Chile: "LATAM", Argentina: "LATAM", Peru: "LATAM", Canada: "Other Americas", "South Africa": "Africa",
};
const NAME = [
  [/\bUAE\b|United Arab Emirates/i, "United Arab Emirates"], [/Saudi/i, "Saudi Arabia"], [/Qatar/i, "Qatar"], [/South Korea|Korea/i, "South Korea"], [/Hong Kong/i, "Hong Kong"],
  [/United Kingdom/i, "United Kingdom"], [/New Zealand/i, "New Zealand"], [/South Africa/i, "South Africa"], [/Switzerland/i, "Switzerland"], [/Netherlands/i, "Netherlands"],
  [/\bChina\b/i, "China"], [/\bIndia\b/i, "India"], [/Vietnam/i, "Vietnam"], [/Philippines/i, "Philippines"], [/Thailand/i, "Thailand"], [/Indonesia/i, "Indonesia"], [/Malaysia/i, "Malaysia"],
  [/Singapore/i, "Singapore"], [/Taiwan/i, "Taiwan"], [/\bJapan\b/i, "Japan"], [/Australia/i, "Australia"], [/Israel/i, "Israel"], [/Turkey/i, "Turkey"], [/Greece/i, "Greece"],
  [/Germany/i, "Germany"], [/France/i, "France"], [/Italy/i, "Italy"], [/Spain/i, "Spain"], [/Belgium/i, "Belgium"], [/Sweden/i, "Sweden"], [/Norway/i, "Norway"], [/Denmark/i, "Denmark"],
  [/Finland/i, "Finland"], [/Austria/i, "Austria"], [/Ireland/i, "Ireland"], [/Poland/i, "Poland"], [/Brazil/i, "Brazil"], [/Mexico/i, "Mexico"], [/Chile/i, "Chile"], [/Argentina/i, "Argentina"],
  [/Peru/i, "Peru"], [/Canada/i, "Canada"],
];
/** {country, region} a US-listed single-country ETF tracks, or null when the name does not say. Only ETFs the master files under the US. */
export function trackedCountry(sec) {
  if (!sec || sec.assetClass !== "ETF" || sec.country !== "United States") return null;
  const name = String(sec.name || "");
  // "iShares MSCI <Country> ...", "Global X MSCI <Country> ...", "VanEck <Country> ETF", "iShares China Large-Cap", "WisdomTree India Earnings"
  if (!/\bMSCI\b|VanEck|China Large|WisdomTree India|Peru and Global/i.test(name)) return null;
  if (/emerging|world|\bEAFE\b|ACWI|Europe\b(?! )|Asia|Pacific|Frontier|All Country|Global (?!Exposure)/i.test(name.replace(/Peru and Global Exposure/i, ""))) return null;
  const hit = NAME.find(([re]) => re.test(name));
  return hit ? { country: hit[1], region: REGION[hit[1]] || "Other" } : null;
}
export const holdingGeo = (sec) => trackedCountry(sec) || { country: sec?.country || "Other", region: sec?.region || "Other" };
