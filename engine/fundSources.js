// Where each fund house publishes its month-end portfolio (the pages AMFI itself points to). Only houses whose page lists its files in plain sight.
import { dateIn } from "./fundPortfolio.js";
export const FUND_SOURCES = [
  { amc: "SBI Mutual Fund", guess: (m) => [`https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-${m.ord}-${m.month.toLowerCase()}-${m.y}.xlsx`] },
  { amc: "Nippon India Mutual Fund", page: "https://mf.nipponindiaim.com/investor-service/downloads/factsheet-portfolio-and-other-disclosures", match: /MONTHLY-PORTFOLIO/i },
  { amc: "DSP Mutual Fund", page: "https://www.dspim.com/mandatory-disclosures/portfolio-disclosures", match: /month-?end[-_]portfolio/i },
  { amc: "Tata Mutual Fund", page: "https://www.tatamutualfund.com/schemes-related/portfolio", match: /Monthly(?:%20| )Portfolio/i },
  { amc: "PPFAS Mutual Fund", page: "https://amc.ppfas.com/downloads/portfolio-disclosure/", match: /[A-Z]{4,6}_PPFAS_Monthly_Portfolio_Report/i },
  { amc: "Helios Mutual Fund", page: "https://www.heliosmf.in/portfolio-disclosure/", match: /monthly-portfolio/i },
  { amc: "Baroda BNP Paribas Mutual Fund", page: "https://www.barodabnpparibasmf.in/downloads/monthly-portfolio-scheme", match: /Monthly.?Portfolio/i },
];
const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], ORD = (n) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
export function monthEnd(now, back = 1) { const e = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 0)); return { iso: e.toISOString().slice(0, 10), day: e.getUTCDate(), ord: ORD(e.getUTCDate()), month: M[e.getUTCMonth()], y: e.getUTCFullYear() }; }
const dec = (u) => { try { return decodeURIComponent(u); } catch { return u; } };
/** The files of one month on a page: every link to a spreadsheet or ZIP whose name has the month's last day */
export function portfolioLinks(html, page, match, iso) {
  const out = new Set();
  for (const m of String(html).matchAll(/["'(]([^"'()<>\\]+?\.(?:xlsx?|zip)(?:\?[^"'()<>\\]*)?)["')]/gi)) { const u = m[1].trim(), file = dec(u).split("/").pop(); if (!(match.test(u) || match.test(file)) || /fortnight/i.test(file)) continue; const d = dateIn(file); if (d && d.slice(0, 7) === iso.slice(0, 7) && +d.slice(8) >= 27) { try { out.add(new URL(u, page).href); } catch { /* not an address */ } } }
  return [...out];
}
