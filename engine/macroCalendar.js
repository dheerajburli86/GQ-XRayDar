// Dates of the big economic releases, copied from the official calendars (checked 24 December 2026). Add the next year's dates when they are published.
export const MACRO_SOURCES = {
  rbi: { name: "Reserve Bank of India", url: "https://www.rbi.org.in/scripts/annualpolicy.aspx" },
  mospi: { name: "Ministry of Statistics (advance release calendar)", url: "https://www.mospi.gov.in/uploads/documents/releaseCalender/1796812454321-ARC%202026-27%20updated%20till%20November%202026.pdf" },
  fed: { name: "US Federal Reserve", url: "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" },
};
const E = (d, country, what, src) => ({ d, country, what, src });
export const MACRO_EVENTS = [
  E("2026-12-28", "India", "Industrial production (IIP)", "mospi"), E("2027-01-07", "India", "First advance estimate of GDP, 2026-27", "mospi"), E("2027-01-12", "India", "Consumer price inflation (CPI)", "mospi"), E("2027-01-27", "US", "Federal Reserve rate decision", "fed"), E("2027-01-28", "India", "Industrial production (IIP)", "mospi"),
  E("2027-02-05", "India", "RBI interest rate decision", "rbi"), E("2027-02-12", "India", "Consumer price inflation (CPI)", "mospi"), E("2027-02-26", "India", "GDP for October-December and second advance estimate", "mospi"), E("2027-02-28", "India", "Industrial production (IIP)", "mospi"),
  E("2027-03-12", "India", "Consumer price inflation (CPI)", "mospi"), E("2027-03-17", "US", "Federal Reserve rate decision", "fed"), E("2027-03-28", "India", "Industrial production (IIP)", "mospi"), E("2027-04-28", "US", "Federal Reserve rate decision", "fed"), E("2027-06-09", "US", "Federal Reserve rate decision", "fed"), E("2027-07-28", "US", "Federal Reserve rate decision", "fed"), E("2027-09-15", "US", "Federal Reserve rate decision", "fed"), E("2027-11-17", "US", "Federal Reserve rate decision", "fed"),
];
/** Events from `today` onwards, nearest first, each with the days still to go. */
export function upcoming(today, limit = 12) {
  return MACRO_EVENTS.filter((e) => e.d >= today).sort((a, b) => (a.d < b.d ? -1 : 1)).slice(0, limit).map((e) => ({ ...e, inDays: Math.round((Date.parse(e.d) - Date.parse(today)) / 864e5) }));
}
