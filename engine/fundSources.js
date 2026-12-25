// Where each fund house publishes its month-end portfolio (the pages AMFI itself points to). Only houses whose page lists its files in plain sight.
import { dateIn } from "./fundPortfolio.js";
export const FUND_SOURCES = [
  { amc: "SBI Mutual Fund", edge: "source-probe" }, // SBI's site does not answer our server: a small Supabase function fetches its one public all-schemes file
  { amc: "Nippon India Mutual Fund", page: "https://mf.nipponindiaim.com/investor-service/downloads/factsheet-portfolio-and-other-disclosures", match: /MONTHLY-PORTFOLIO/i },
  { amc: "DSP Mutual Fund", page: "https://www.dspim.com/mandatory-disclosures/portfolio-disclosures", match: /month-?end[-_]portfolio/i },
  { amc: "Tata Mutual Fund", page: "https://www.tatamutualfund.com/schemes-related/portfolio", match: /Monthly(?:%20| )Portfolio/i },
  { amc: "PPFAS Mutual Fund", page: "https://amc.ppfas.com/downloads/portfolio-disclosure/", match: /[A-Z]{4,6}_PPFAS_Monthly_Portfolio_Report/i },
  { amc: "Helios Mutual Fund", page: "https://www.heliosmf.in/portfolio-disclosure/", match: /monthly-portfolio/i },
  { amc: "Baroda BNP Paribas Mutual Fund", page: "https://www.barodabnpparibasmf.in/downloads/monthly-portfolio-scheme", match: /^Monthly_Portfolio/i, undated: true },
  { amc: "HDFC Mutual Fund", page: "https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio", match: /^Monthly HDFC/i },
  { amc: "Groww Mutual Fund", page: "https://www.growwmf.in/statutory-disclosure/portfolio", match: /^Monthly Portfolio/i },
];
const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], ORD = (n) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
export function monthEnd(now, back = 1) { const e = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 0)); return { iso: e.toISOString().slice(0, 10), day: e.getUTCDate(), ord: ORD(e.getUTCDate()), month: M[e.getUTCMonth()], y: e.getUTCFullYear() }; }
const dec = (u) => { try { return decodeURIComponent(u); } catch { return u; } };
/** The files of one month on a page: every link to a spreadsheet or ZIP whose name has the month's last day */
export function portfolioLinks(html, page, match, iso, undated = false) {
  const out = new Set();
  for (const m of String(html).matchAll(/["'(]([^"'()<>\\]+?\.(?:xlsx?|zip)(?:\?[^"'()<>\\]*)?)(?=["')\\])/gi)) { const u = m[1].trim(); if (!u.includes("/")) continue; // a bare file name is the link's text, not an address
    const file = dec(u.split("?")[0]).split("/").pop().replace(/(20\d\d)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]+(?=\.)/i, "$1"); if (!(match.test(u) || match.test(file)) || /fortnight/i.test(file)) continue; let d = dateIn(file); if (!d && undated) { const x = /(\d{1,2})(?:st|nd|rd|th)?_([A-Z][a-z]{2})[a-z]*_\d{4,6}\./.exec(file); if (x) d = dateIn(`${x[1]} ${x[2]} ${iso.slice(0, 4)}`); } if (d && d.slice(0, 7) === iso.slice(0, 7) && +d.slice(8) >= 27) { try { out.add(new URL(u, page).href); } catch { /* not an address */ } } }
  return [...out];
}
