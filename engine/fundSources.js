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
  // these pages fill their list in later, from a public address that answers with the list itself
  { amc: "UTI Mutual Fund", list: (e) => ({ url: `https://www.utimf.com/api/get-consolidate-portfolio-disclosure?year=${e.y}&month=${e.month}` }), pick: (j, e) => (j?.rows || []).filter((r) => String(r.month) === e.month && +r.year === e.y).map((r) => r.url || r.doc) },
  { amc: "Mirae Asset Mutual Fund", list: () => ({ url: "https://www.miraeassetmf.co.in/AjaxService/GetDownloadsData", body: { request: { modulename: "portfolio_tab1", pgno: 1, pgsize: 200 } } }), pick: (j, e) => (j?.Data || []).filter((r) => dateIn(r.Title) === e.iso).map((r) => new URL(r.URL, "https://www.miraeassetmf.co.in").href) },
  { amc: "Invesco Mutual Fund", list: (e) => ["equity", "fixed income", "fund of funds", "exchange traded fund", "hybrid", "index funds"].map((c) => ({ url: `https://www.invescomutualfund.com/api/CompleteMonthlyHoldings?year=${e.y}&classification=${encodeURIComponent(c)}` })), pick: (j, e) => (Array.isArray(j) ? j : []).map((r) => r[`${e.month.slice(0, 3)}Url`]) },
  { amc: "HSBC Mutual Fund", page: "https://www.assetmanagement.hsbc.co.in/en/mutual-funds/investor-resources/information-library", links: (html, page, e) => { const day = `${String(e.day).padStart(2, "0")}${e.iso.slice(5, 7)}${e.y}`; return [...new Set([...html.matchAll(/href="([^"]*\/portfolios\/document-(\d{8})\/[^"]+)"/gi)].filter((m) => m[2] === day).map((m) => new URL(m[1].replace(/&amp;/g, "&"), page).href))]; } },
  // these two name their one all-schemes file by a pattern; the first name that answers is read
  { amc: "Aditya Birla Sun Life Mutual Fund", names: (e) => { const d = `${String(e.day).padStart(2, "0")}${e.iso.slice(5, 7)}${e.y}`, b = `https://mutualfund.adityabirlacapital.com/-/media/bsl/files/resources/monthly-portfolio/${e.y}/`, m = e.month.toLowerCase(); return [`${d}_abslmf_monthlydisclosure`, `${d}_abslmf--monthlydisclosure`, `${d}_abslmf_monthly-portfolio`, `monthly-portfolio-${d}_abslmf`, `monthly-portfolio-${e.day}-${m}-${e.y}`, `monthly-disclosure-${m}-${e.day}-${e.y}`].map((x) => `${b}${x}.zip`); } },
  { amc: "Motilal Oswal Mutual Fund", names: (e) => { const n = new Date(Date.parse(e.iso) + 86400e3), b = `https://www.motilaloswalmf.com/content/dam/motilal-mf/downloads/mf/month-end-portfolio/${n.getUTCFullYear()}/${M[n.getUTCMonth()].slice(0, 3).toLowerCase()}/`; return ["", "1", "2"].map((x) => `${b}${encodeURIComponent(`Scheme Portfolio Details ${e.month} ${e.y}${x}`)}.xlsx`); } },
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
/** The files of one month in a list the fund house answers with: only https addresses of a spreadsheet or ZIP, each once */
export function pickedLinks(source, json, end) { return [...new Set((source.pick(json, end) || []).filter((u) => /^https:\/\/[^\s]+\.(xlsx?|zip)(\?|$)/i.test(String(u || ""))))]; }
/** Fund houses whose site does not give its files to a server. A person downloads the month-end file there and adds it on the Mutual Funds page. */
export const HAND_SOURCES = [
  { amc: "ICICI Prudential Mutual Fund", page: "https://www.icicipruamc.com/media-center/downloads?currentTabFilter=OtherSchemeDisclosures", how: "Document Type: Monthly Portfolio Disclosures, Apply, then Download on the month you need." },
  { amc: "Kotak Mahindra Mutual Fund", page: "https://www.kotakmf.com/Information/forms-and-downloads", how: "Portfolios: Consolidated & Fortnightly Portfolio, then the month-end file." },
  { amc: "Axis Mutual Fund", page: "https://www.axismf.com/statutory-disclosures", how: "8. Portfolios, 1. Monthly Scheme Portfolios, pick the year and month, then Monthly Portfolio." },
  { amc: "Bandhan Mutual Fund", page: "https://bandhanmutual.com/statutory-disclosures", how: "Disclosure of Detailed Scheme Portfolios, then Monthly and Half Yearly." },
  { amc: "Edelweiss Mutual Fund", page: "https://www.edelweissmf.com/statutory/portfolio-of-schemes", how: "Monthly Portfolio and Risk-o-Meter, pick the month." },
];
/** The last day of a date's month */
export const monthEndOf = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7), 0)).toISOString().slice(0, 10);
/** Which funds of a house the names in a file belong to. `funds` = [{ amc, key }]; also says when the names fit another house better. */
export function matchHouse(keys, amc, funds) {
  const by = new Map(); for (const f of funds) { if (!by.has(f.amc)) by.set(f.amc, new Set()); by.get(f.amc).add(f.key); }
  const hits = (a) => keys.filter((k) => by.get(a)?.has(k)).length, matched = hits(amc); let other = null, best = matched;
  for (const a of by.keys()) { const n = a === amc ? 0 : hits(a); if (n > best) { best = n; other = a; } }
  return { matched, of: keys.length, other, ok: keys.length > 0 && !other && matched / keys.length >= 0.6 };
}
