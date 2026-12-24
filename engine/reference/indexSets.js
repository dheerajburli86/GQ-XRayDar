// The two index sets from the owner's workbook "New_Index_Creation.xlsx" (Alok Sir's item 21):
//   1. "Exchange Major Indices"  -> the GQ... sets (country equity indices, commodities, nested composites)
//   2. "US ETF Indices"          -> the GQETF... sets (country / region / asset-class ETF baskets)
// Membership comes from the workbook (indexSetsData.js, generated). This file says how each workbook ticker is
// resolved to a series the app holds, what each set is called, and which sheet it belongs to.
// Everything is built in USD (a "$" ticker is the USD version in the old software; futures and ETFs are USD already).
import { EXCHANGE_SETS, EXCHANGE_COUNTRY, ETF_SETS } from "./indexSetsData.js";

export const SET_PREFIX = "GQSET:";
export const SHEETS = {
  exchange: { key: "exchange", title: "Exchange major indices (GQ set)", sheet: "Exchange Major Indices" },
  etf: { key: "etf", title: "US ETF indices (ETF set)", sheet: "US ETF Indices" },
};

export const SET_NAMES = {
  "GQALLEQUITY2$": "All equity, by country (incl. US tech / non-tech)", GQAPEC: "Asia-Pacific equity", GQAGRI: "Agriculture commodities",
  GQMETAL: "Metals", GQCMDTY: "All commodities", GQMEAST: "Middle East equity", GQAFRICA: "Africa equity", GQIMTL: "Industrial metals",
  GQPMTL: "Precious metals", GQCMDTY2: "Commodities (agri, industrial metals, precious metals, oil)", GQENERGY: "Energy",
  GQCMDTY1: "Commodities (agri, energy, industrial and precious metals)", "GQEMERGE$": "Emerging-market equity", "GQETOTAL$": "Europe equity",
  "GQALLEQUITY$": "All equity (Europe, emerging, Japan, US)", "GQALLASSET$": "All assets (equity, commodities, REIT, US Treasuries)",
  GQETFEQ: "Country equity ETFs (all)", GQETFEM: "Emerging-market country ETFs", GQETFEUROPE: "Europe country ETFs", GQETFLATAM: "Latin America ETFs",
  GQETFASIA: "Asia, Middle East and emerging ETFs", GQETFCOMB: "Combined: Asia, Europe, LatAm, Australia, Japan, US", GQETFCOMM: "Commodity ETFs",
  GQETFPR: "Precious-metal ETFs", GQETFASSET: "Multi-asset ETFs (world equity, bonds, commodities, REIT)",
};

/** Workbook spellings that mean another ticker (typos / the "$"-less name of the same member). */
export const ALIAS = {
  NGASS: "NGAS",                       // GQENERGY says NGASS, GQCMDTY says NGAS
  HK: "HK$", INDONESIA: "INDONESIA$", MALAYSIA: "MALAYSIA$", PHILIPPINESPSE: "PHILIPPINES$", SENSEX: "SENSEX$",
  SEOULKOSPI: "SEOUL$", "SET-BANGKOK": "SET$", SINGAPORESTRAI: "SINGAPORE$", TAIWANSTOCKEX: "TAIWAN$", SAFRICA: "SAFRICA$",
};

const x = (sym) => ({ via: "x", sym });
const etf = (sym, proxy = true) => ({ via: "etf", sym, proxy });
const house = (key) => ({ via: "house", sym: key });
const fut = (sym) => ({ via: "x", sym });

/**
 * Workbook ticker -> candidates, tried in order (first one with at least 20 bars wins).
 * A candidate flagged proxy is a stand-in (an MSCI country ETF for an MSCI index the app cannot hold, a Treasury ETF for "USTBOND"):
 * the set page says so, so nobody reads it as the official index.
 */
export const LEAF = {
  "AEX$": [x("USD:^AEX")], "AUSTRALIAN$": [x("USD:GL:^AXJO")], "BELGIEN$": [x("USD:^BFX")], "BRAZIL$": [x("USD:GL:^BVSP")],
  "CAC$": [x("USD:GL:^FCHI")], "CHINA$": [x("USD:GL:000001.SS")], "DAXI$": [x("USD:GL:^GDAXI")], "DENAMRK$": [x("USD:GL:^OMXC20")],
  "FTSE$": [x("USD:GL:^FTSE")], "HK$": [x("USD:GL:^HSI")], "IBEX$": [x("USD:GL:^IBEX")], "INDONESIA$": [x("USD:GL:^JKSE")],
  "ITALY$": [x("USD:FTSEMIB.MI")], "MALAYSIA$": [x("USD:^KLSE")], "MEXICO$": [x("USD:GL:^MXX")], "NIKKEI$": [x("USD:GL:^N225")],
  "OMX30$": [x("USD:GL:^OMXS30")], "PHILIPPINES$": [x("USD:PSEI.PS"), etf("EPHE")], "RUSSIA$": [x("USD:GL:IMOEX.ME"), x("RTSI.ME")],
  "SAFRICA$": [x("USD:^J203.JO"), etf("EZA")], "SENSEX$": [x("USD:IN:SENSEX")], "SEOUL$": [x("USD:GL:^KS11")], "SET$": [x("USD:^SET.BK")],
  "SINGAPORE$": [x("USD:GL:^STI")], "SMI$": [x("USD:GL:^SSMI")], "TAIWAN$": [x("USD:GL:^TWII")], "TURKEY$": [x("USD:XU100.IS")],
  USTECH: [house("CW|USD|C:United States|T:Technology")], USNONTECH: [house("CW|USD|C:United States|T:Non Technology")],
  USTOTAL: [house("CW|USD|C:United States")],
  // MSCI index levels are licensed and not held: the iShares / Global X MSCI country ETF stands in
  MSCIARGENTINA: [etf("ARGT")], MSCICHILE: [etf("ECH")], MSCICOLOMBIA: [etf("COLO")], MSCIPERU: [etf("EPU")], MSCIFINLAND: [etf("EFNL")],
  MSCIGREECE: [etf("GREK")], MSCINORWAY: [etf("ENOR")], MSCIPOLAND: [etf("EPOL")],
  // Middle East / Africa: only what is held; the rest is reported missing, never invented
  // AN:<ticker> = the owner's Analyst file (daily to Apr 2021, then about every 3rd session, ends with the file), USD:AN:<ticker> its USD copy.
  // A live series, where one exists, is tried first; the Analyst series fills the members nothing else covers.
  EGYPT: [x("USD:^CASE30"), x("USD:AN:EGYPT")], ISRAEL: [x("USD:^TA125.TA")], QATAR: [etf("QAT"), x("USD:AN:QATAR")],
  SAUDI: [x("USD:^TASI.SR"), etf("KSA"), x("USD:AN:SAUDI")], UAE: [etf("UAE")],
  ABU: [x("USD:AN:ABU")], BAHARIN: [x("USD:AN:BAHARIN")], DUBAI: [x("USD:AN:DUBAI")], JORDAN: [x("USD:AN:JORDAN")], KUWAIT: [x("USD:AN:KUWAIT")],
  LEBANON: [x("USD:AN:LEBANON")], MAURITIUS: [x("USD:AN:MAURITIUS")], MUSCAT: [x("USD:AN:MUSCAT")],
  KENYA: [x("USD:AN:KENYA")], MOROCCO: [x("USD:AN:MOROCCO")], NAMIBIA: [], NIGERIA: [x("USD:AN:NIGERIA")], TUNISIA: [x("USD:AN:TUNISIA")],
  // commodities: FMP futures (USD)
  ALUM: [fut("ALIUSD")], COPPER: [fut("HGUSD")], GOLD: [fut("GCUSD")], PALLD: [fut("PAUSD")], PLATINUM: [fut("PLUSD")], SILVER: [fut("SIUSD")],
  ZINC: [fut("ZNUSD")], COCOA: [fut("CCUSD")], COFFEE: [fut("KCUSX")], CORN: [fut("ZCUSX")], LUMBER: [fut("LBUSD")], OATS: [fut("ZOUSX")],
  ORANGE: [fut("OJUSX")], RICE: [fut("ZRUSD")], SOYA: [fut("ZSUSX")], SUGAR: [fut("SBUSD")], WHEAT: [fut("KEUSX")],
  HEATINGOIL: [fut("HOUSD")], NGAS: [fut("NGUSD")], OIL: [fut("CLUSD")],
  // no live series at FMP: the owner's Analyst file (USD already)
  NICKLE: [x("AN:NICKLE")], STEELMED: [x("AN:STEELMED")], HRC: [x("HRC=F"), x("AN:HRC")], LEAD: [x("AN:LEAD")], COTTON: [x("CT=F"), x("AN:COTTON")],
  // the two members the workbook uses but never defines (the ETF sheet's multi-asset set uses the same four asset classes)
  GQREIT: [etf("VNQ")], USTBOND: [etf("IEF")],
};

const NAME_OF = (code) => SET_NAMES[code] || code;
const setLabel = (code) => `${code} · ${NAME_OF(code)} (USD)`;

/** All sets with sheet, label and members; the workbook order is kept. */
export function indexSetDefs() {
  const out = [];
  for (const s of EXCHANGE_SETS) out.push({ sheet: "exchange", code: s.code, symbol: SET_PREFIX + s.code, label: setLabel(s.code), members: s.members });
  for (const s of ETF_SETS) out.push({ sheet: "etf", code: s.code, symbol: SET_PREFIX + s.code, label: setLabel(s.code), members: s.members });
  return out;
}

/**
 * Classify one workbook member of a set: {kind: 'set'|'leaf'|'etf', code, candidates}. Sets of the same sheet are looked up first,
 * then the resolution table, then (ETF sheet) the member is an ETF ticker itself.
 */
export function classifyMember(def, rawMember, byCode) {
  const m = ALIAS[rawMember] || rawMember;
  if (byCode.get(def.sheet)?.has(m) && m !== def.code) return { kind: "set", code: m, raw: rawMember };
  if (def.sheet === "etf") return { kind: "etf", code: m, raw: rawMember, candidates: [etf(m, false)] };
  if (Object.prototype.hasOwnProperty.call(LEAF, m)) return { kind: "leaf", code: m, raw: rawMember, candidates: LEAF[m] };
  return { kind: "leaf", code: m, raw: rawMember, candidates: [], unknown: true };
}

export const COUNTRY_OF = EXCHANGE_COUNTRY;

/**
 * Country whose total market cap (tas_security.cap_usd_now, today) sizes a leaf of the exchange sheet, for the size-weighted sets
 * (Alok Sir 2026-12-07: "market cap weighted", ETFs by today's AUM). A leaf with no entry here (Russia, Egypt, Saudi, the Gulf, Colombia, Peru ...)
 * has no size, so every set that holds it stays equal-weighted: nothing is invented.
 */
export const CAP_COUNTRY = {
  "AEX$": "Netherlands", "AUSTRALIAN$": "Australia", "BELGIEN$": "Belgium", "BRAZIL$": "Brazil", "CAC$": "France", "CHINA$": "China", "DAXI$": "Germany",
  "DENAMRK$": "Denmark", "FTSE$": "United Kingdom", "HK$": "Hong Kong", "IBEX$": "Spain", "INDONESIA$": "Indonesia", "ITALY$": "Italy", "MALAYSIA$": "Malaysia",
  "MEXICO$": "Mexico", "NIKKEI$": "Japan", "OMX30$": "Sweden", "SAFRICA$": "South Africa", "SENSEX$": "India", "SEOUL$": "South Korea", "SET$": "Thailand",
  "SINGAPORE$": "Singapore", "SMI$": "Switzerland", "TAIWAN$": "Taiwan", "TURKEY$": "Turkey", ISRAEL: "Israel",
  MSCIARGENTINA: "Argentina", MSCICHILE: "Chile", MSCIFINLAND: "Finland", MSCIGREECE: "Greece", MSCINORWAY: "Norway", MSCIPOLAND: "Poland",
};

/**
 * Longer history for exchange indices the heatmap holds only from 2015 and whose USD copy only from 2010 (tas_fx starts then):
 * the index in its own currency from FMP (full history) times a long FMP currency series. Keyed by the LEAF candidate symbol.
 * local = FMP symbol of the index; ccy = the currency it is quoted in. An index quoted in USD needs no entry.
 */
export const LONG_HISTORY = {
  "USD:^AEX": { local: "^AEX", ccy: "EUR" }, "USD:GL:^AXJO": { local: "^AXJO", ccy: "AUD" }, "USD:^BFX": { local: "^BFX", ccy: "EUR" },
  "USD:GL:^BVSP": { local: "^BVSP", ccy: "BRL" }, "USD:GL:^FCHI": { local: "^FCHI", ccy: "EUR" }, "USD:GL:000001.SS": { local: "000001.SS", ccy: "CNY" },
  "USD:GL:^GDAXI": { local: "^GDAXI", ccy: "EUR" }, "USD:GL:^OMXC20": { local: "^OMXC20", ccy: "DKK" }, "USD:GL:^FTSE": { local: "^FTSE", ccy: "GBP" },
  "USD:GL:^HSI": { local: "^HSI", ccy: "HKD" }, "USD:GL:^IBEX": { local: "^IBEX", ccy: "EUR" }, "USD:GL:^JKSE": { local: "^JKSE", ccy: "IDR" },
  "USD:FTSEMIB.MI": { local: "FTSEMIB.MI", ccy: "EUR" }, "USD:^KLSE": { local: "^KLSE", ccy: "MYR" }, "USD:GL:^MXX": { local: "^MXX", ccy: "MXN" },
  "USD:GL:^N225": { local: "^N225", ccy: "JPY" }, "USD:GL:^OMXS30": { local: "^OMXS30", ccy: "SEK" }, "USD:PSEI.PS": { local: "PSEI.PS", ccy: "PHP" },
  "USD:GL:IMOEX.ME": { local: "IMOEX.ME", ccy: "RUB" }, "USD:^J203.JO": { local: "^J203.JO", ccy: "ZAR" }, "USD:IN:SENSEX": { local: "^BSESN", ccy: "INR" },
  "USD:GL:^KS11": { local: "^KS11", ccy: "KRW" }, "USD:^SET.BK": { local: "^SET.BK", ccy: "THB" }, "USD:GL:^STI": { local: "^STI", ccy: "SGD" },
  "USD:GL:^SSMI": { local: "^SSMI", ccy: "CHF" }, "USD:GL:^TWII": { local: "^TWII", ccy: "TWD" }, "USD:XU100.IS": { local: "XU100.IS", ccy: "TRY" },
  "USD:^CASE30": { local: "^CASE30", ccy: "EGP" }, "USD:^TA125.TA": { local: "^TA125.TA", ccy: "ILS" }, "USD:^TASI.SR": { local: "^TASI.SR", ccy: "SAR" },
};
/** Older stand-in for a series the app holds only from 2010 (labelled as such on the set page). */
export const LONG_PROXY = { "house:CW|USD|C:United States": { local: "^GSPC", ccy: "USD", note: "S&P 500 (price) before the house index starts" } };
/** Storage names of the long copies in tas_xasset_bars (kept apart from the series the app already shows). */
export const longKey = (sym) => `LONG:${sym}`;
export const longFxKey = (ccy) => `LONGFX:${ccy}`;
export const etfOldKey = (sym) => `ETFH:${sym}`;
