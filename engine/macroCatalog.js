// Macro Data: which official series we keep for India, the US and the world, and how each is read. Sources: OECD key indicators and IMF reserves (through
// DBnomics), India's Ministry of Statistics, and the policy-rate list in indiaMacro.js. A series that stopped is not shown.
export const COUNTRIES = { IND: "India", USA: "United States", EA20: "Euro area", GBR: "United Kingdom", DEU: "Germany", JPN: "Japan", CHN: "China", KOR: "South Korea", BRA: "Brazil", IDN: "Indonesia", ZAF: "South Africa", CAN: "Canada", AUS: "Australia", MEX: "Mexico" };
const S = (id, label, group, unit, freq, code, note) => ({ id, label, group, unit, freq, code, note });
// code = the OECD series code without the country, e.g. IND.M.CP.GR._Z._Z.GY
export const OECD = [
  S("cpi_yoy", "Consumer price inflation", "Prices", "%", "M", "CP.GR._Z._Z.GY", "Change in consumer prices on a year ago."),
  S("gdp_yoy", "GDP growth", "Growth", "%", "Q", "B1GQ_Q.GR._T.Y.GY", "Change in real GDP on the same quarter a year ago, seasonally adjusted."),
  S("cons_yoy", "Household spending growth", "Growth", "%", "Q", "P3_S1M_Q.GR._T.Y.GY", "Change in what households spend, after inflation, on a year ago."),
  S("capex_yoy", "Investment growth", "Growth", "%", "Q", "P51G_Q.GR._T.Y.GY", "Change in spending on machines, buildings and other fixed assets, after inflation."),
  S("govt_yoy", "Government spending growth", "Growth", "%", "Q", "P3_S13_Q.GR._T.Y.GY", "Change in what the government spends on goods and services, after inflation."),
  S("ip_yoy", "Industrial production growth", "Activity", "%", "M", "PRVM.GR.BTE.Y.GY", "Change in the output of factories, mines and power plants on a year ago."),
  S("mfg_yoy", "Manufacturing growth", "Activity", "%", "M", "PRVM.GR.C.Y.GY", "Change in factory output on a year ago."),
  S("retail_yoy", "Retail sales growth", "Activity", "%", "M", "TOVM.GR.G47.Y.GY", "Change in the volume sold by shops on a year ago."),
  S("cli", "Leading indicator", "Activity", "index", "M", "LI.IX._T.AA._Z", "OECD's early signal of turning points. Above 100 means growth is likely above its long-run pace."),
  S("bizconf", "Business confidence", "Confidence", "balance", "M", "BCICP.PB.C.Y._Z", "Factories that expect better times less those that expect worse."),
  S("bizconf_q", "Business confidence", "Confidence", "balance", "Q", "BCICP.PB.C.Y._Z", "Factories that expect better times less those that expect worse, each quarter."),
  S("conconf", "Consumer confidence", "Confidence", "balance", "M", "CCICP.PB._Z.Y._Z", "How households feel about their money and the economy."),
  S("conconf_q", "Consumer confidence", "Confidence", "balance", "Q", "CCICP.PB._Z.Y._Z", "How households feel about their money and the economy, each quarter."),
  S("unemp", "Unemployment rate", "Jobs", "%", "M", "UNEMP.PT_LF._T.Y._Z", "People without work who are looking for it, as a share of the workforce."),
  S("jobs", "People employed", "Jobs", "thousand", "M", "EMP.PS._T.Y._Z", "Number of people in work."),
  S("wages_yoy", "Factory wage growth", "Jobs", "%", "M", "H_EARN.GR.C.Y.GY", "Change in hourly pay in factories on a year ago."),
  S("rate_on", "Overnight interest rate", "Rates and money", "%", "M", "IRSTCI.PA._Z._Z._Z", "What banks charge each other for one night. It follows the central bank's rate."),
  S("rate_3m", "3-month interest rate", "Rates and money", "%", "M", "IR3TIB.PA._Z._Z._Z", "Monthly average."),
  S("rate_10y", "10-year government bond yield", "Rates and money", "%", "M", "IRLT.PA._Z._Z._Z", "Monthly average."),
  S("m1_yoy", "Money supply growth (M1)", "Rates and money", "%", "M", "MANM.GR._Z.Y.GY", "Cash and current accounts, change on a year ago."),
  S("m3_yoy", "Broad money growth (M3)", "Rates and money", "%", "M", "MABM.GR._Z.Y.GY", "Cash, deposits and near-money, change on a year ago."),
  S("fx", "Currency per US dollar", "Trade and currency", "per $", "M", "CC.XDC_USD._Z._Z._Z", "Monthly average. A higher number is a weaker currency."),
  S("exports", "Goods exports", "Trade and currency", "$ billion", "M", "EX.USD._T.Y._Z", "Goods sold abroad in the month, seasonally adjusted."),
  S("imports", "Goods imports", "Trade and currency", "$ billion", "M", "IM.USD._T.Y._Z", "Goods bought from abroad in the month, seasonally adjusted."),
  S("exports_yoy", "Export growth", "Trade and currency", "%", "M", "EX.GR._T.Y.GY", "Change in goods exports on a year ago."),
  S("imports_yoy", "Import growth", "Trade and currency", "%", "M", "IM.GR._T.Y.GY", "Change in goods imports on a year ago."),
  S("shares_yoy", "Share prices, change on a year ago", "Markets", "%", "M", "SHARE.GR._Z._Z.GY", "The country's main share index, monthly average."),
];
/** Series of India that come straight from the ministry or the IMF, or are worked out from two others. */
export const EXTRA = [
  S("wpi_yoy", "Wholesale price inflation", "Prices", "%", "M", null, "Change in wholesale prices on a year ago. Base year 2022-23 where it exists, 2011-12 before."),
  S("unemp", "Unemployment rate", "Jobs", "%", "M", null, "People aged 15 and above without work who are looking for it, all India, from the monthly labour survey."),
  S("reserves", "Foreign exchange reserves", "Trade and currency", "$ billion", "M", null, "Foreign currency, gold and other reserves held by the central bank. The free copy of the IMF's figures stops in the middle of 2025."),
  S("tradebal", "Trade balance (goods)", "Trade and currency", "$ billion", "M", null, "Goods exports less goods imports. Below zero means more is bought than sold."),
  S("repo", "Central bank policy rate", "Rates and money", "%", "meeting", null, "The rate the central bank sets."),
];
const DEF = new Map([...OECD, ...EXTRA].map((x) => [x.id, x]));
export const GROUPS = ["Growth", "Prices", "Rates and money", "Trade and currency", "Activity", "Jobs", "Confidence", "Markets"];
export const defOf = (k) => { const [c, id] = String(k).split("."); return DEF.has(id) && COUNTRIES[c] ? { ...DEF.get(id), country: c, countryName: COUNTRIES[c], key: k } : null; };
const MN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthEnd = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
/** "2026-05" or "2026-Q1" -> the last day of that month or quarter */
export function periodEndOf(p) { let m = /^(\d{4})-(\d\d)$/.exec(p); if (m) return monthEnd(+m[1], +m[2]); m = /^(\d{4})-Q([1-4])$/.exec(p); return m ? monthEnd(+m[1], +m[2] * 3) : /^\d{4}-\d\d-\d\d$/.test(p) ? p : null; }
/** One DBnomics series -> { dates, vals }, oldest first, without gaps marked "NA" */
export function dbnSeries(doc, scale = 1) {
  const dates = [], vals = []; (doc?.period || []).forEach((p, i) => { const d = periodEndOf(p), v = doc.value[i]; if (d && typeof v === "number" && Number.isFinite(v)) { dates.push(d); vals.push(v * scale); } });
  return { dates, vals };
}
/** An answer of the OECD indicator set for one country -> { "IND.cpi_yoy": { dates, vals } }; a series whose last figure is over 400 days older than today is left out. */
export function oecdSeries(country, docs, today) {
  const out = {}, by = new Map((docs || []).map((x) => [x.series_code, x])), old = new Date(new Date(today) - 400 * 86400e3).toISOString().slice(0, 10);
  for (const d of OECD) { const x = by.get(`${country}.${d.freq}.${d.code}`); if (!x) continue; const s = dbnSeries(x); if (s.dates.length > 11 && s.dates.at(-1) > old) out[`${country}.${d.id}`] = s; }
  return out;
}
/** The ministry's wholesale price records -> Map("2026-11-30" -> index), the all-items line only */
export function wpiIndex(rows) {
  const m = new Map(); for (const r of rows || []) { const g = String(r.majorgroup ?? r.major_group ?? ""), i = MN.indexOf(r.month); if (/^wholesale price index$/i.test(g) && !r.group && !r.item && i >= 0 && +r.index_value > 0) m.set(monthEnd(+r.year, i + 1), +r.index_value); }
  return m;
}
/** Change on a year ago; each month is compared inside one base year, the newer base first. */
export function yoyOf(newer, older = new Map()) {
  const all = [...new Set([...older.keys(), ...newer.keys()])].sort(), dates = [], vals = [];
  for (const d of all) { const p = monthEnd(+d.slice(0, 4) - 1, +d.slice(5, 7)); for (const m of [newer, older]) if (m.has(d) && m.has(p)) { dates.push(d); vals.push((m.get(d) / m.get(p) - 1) * 100); break; } }
  return { dates, vals };
}
/** The monthly labour survey -> unemployment of everybody aged 15 and above, town and country together */
export function unempSeries(rows) {
  const m = new Map(); for (const r of rows || []) { const i = MN.indexOf(r.month); if (i >= 0 && /all india/i.test(r.state) && /15 years and above/i.test(r.AgeGroup) && r.gender === "person" && /rural \+ urban/i.test(r.sector) && Number.isFinite(+r.value)) m.set(monthEnd(+r.year, i + 1), +r.value); }
  const dates = [...m.keys()].sort(); return { dates, vals: dates.map((d) => m.get(d)) };
}
export function minus(a, b) { const m = new Map(b.dates.map((d, i) => [d, b.vals[i]])), dates = [], vals = []; a.dates.forEach((d, i) => { if (m.has(d)) { dates.push(d); vals.push(a.vals[i] - m.get(d)); } }); return { dates, vals }; }
/** Last value, the one before and the one a year earlier */
export function readings(s) {
  const n = s.dates.length; if (!n) return null; const d = s.dates[n - 1], y = `${+d.slice(0, 4) - 1}${d.slice(4)}`; let k = -1; for (let i = n - 1; i >= 0; i--) if (s.dates[i] <= y) { k = i; break; }
  return { date: d, last: s.vals[n - 1], prev: n > 1 ? s.vals[n - 2] : null, yearAgo: k < 0 ? null : s.vals[k] };
}
