// Large mutual funds sold in the US that anybody can look up, by what they invest in. Names, prices, assets and holdings are never written here: they
// are read from Yahoo Finance (prices with distributions added back) and the fund's own quarterly holdings report to the SEC (Form N-PORT).
export const US_FUNDS = {
  "US large companies": "VFIAX FXAIX SWPPX AGTHX FCNTX AIVSX DODGX VWNFX PRGFX TRBCX FBGRX VIGAX VPMAX AMCPX FDGRX VTSAX FSKAX SWTSX VWUSX",
  "US value and dividend": "VVIAX AWSHX PRFDX VEIPX VHYAX AMRMX MEIAX OAKMX TWEIX PRBLX VDIGX",
  "US mid and small companies": "VIMAX VSMAX PRNHX RPMGX FLPSX VEXAX FSMAX FSSNX VSGAX VSIAX DFSVX PRDMX PRSVX NAESX",
  "World and international": "VTIAX FTIHX FSPSX AEPGX SMCWX ANCFX CWGIX DODFX VTMGX VWILX FIGRX PRITX OAKIX ANWPX NEWFX VEMAX FEMKX ARTKX HAINX MIEIX SWISX",
  "Sectors": "VGHCX FSPHX FSELX FSCSX PRHSX VGSLX FRESX FSENX VITAX PRMTX CSRSX",
  "Bonds": "VBTLX FXNAX PIMIX PTTRX DODIX ABNDX MWTIX VBILX VFSUX VIPSX VTABX VWEAX FAGIX VWITX TGLMX BCOIX PRCIX LSBRX WATFX",
  "Mixed and target date": "VBIAX VWELX VWINX FBALX ABALX CAIBX AMECX PRWCX FPURX VTTSX VTHRX VFORX FFFFX DODBX",
};
export const FUND_LIST = Object.entries(US_FUNDS).flatMap(([cat, s]) => s.split(" ").map((symbol) => ({ symbol, cat })));
const DAY = 86400e3, back = (d, y, m = 0) => { const t = new Date(`${d}T00:00:00Z`); return new Date(Date.UTC(t.getUTCFullYear() - y, t.getUTCMonth() - m, Math.min(t.getUTCDate(), 28))).toISOString().slice(0, 10); };
/** Returns in % to the last price; above one year they are per year. Prices have distributions added back. */
export function fundReturns(dates, px) {
  const n = dates.length, end = dates[n - 1], at = (d) => { if (dates[0] > d) return null; let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (dates[m] <= d) lo = m; else hi = m - 1; } return (new Date(d) - new Date(dates[lo])) / DAY > 12 ? null : px[lo]; };
  const r = (from, yrs = 0) => { const p = at(from); return p > 0 ? ((yrs > 1 ? (px[n - 1] / p) ** (1 / yrs) : px[n - 1] / p) - 1) * 100 : null; };
  let peak = 0, dd = 0; const y5 = back(end, 5); for (let i = 0; i < n; i++) if (dates[i] >= y5) { peak = Math.max(peak, px[i]); dd = Math.min(dd, px[i] / peak - 1); }
  const y3 = back(end, 3), lr = []; for (let i = 1; i < n; i++) if (dates[i] > y3) lr.push(Math.log(px[i] / px[i - 1])); const av = lr.reduce((a, b) => a + b, 0) / (lr.length || 1), vol = lr.length > 400 ? Math.sqrt(lr.reduce((a, b) => a + (b - av) ** 2, 0) / (lr.length - 1)) * Math.sqrt(252) * 100 : null;
  return { r1m: r(back(end, 0, 1)), r3m: r(back(end, 0, 3)), r6m: r(back(end, 0, 6)), ytd: r(`${+end.slice(0, 4) - 1}-12-31`), r1y: r(back(end, 1)), r3y: r(back(end, 3), 3), r5y: r(back(end, 5), 5), r10y: r(back(end, 10), 10), dd: dd * 100, vol };
}
/** Yahoo's chart answer -> { name, dates, px, nav }; a price jump of over 40% in a day that stays is a unit split the feed missed, and the fund is refused. */
export function yahooFund(j) {
  const r = j?.chart?.result?.[0], a = r?.indicators?.adjclose?.[0]?.adjclose, q = r?.indicators?.quote?.[0]?.close; if (!r || !a) return null; const m = new Map();
  (r.timestamp || []).forEach((t, i) => { if (a[i] > 0 && q?.[i] > 0) m.set(new Date((t + (r.meta?.gmtoffset || 0)) * 1000).toISOString().slice(0, 10), [a[i], q[i]]); });
  const dates = [...m.keys()].sort(), px = dates.map((d) => m.get(d)[0]); if (dates.length < 60) return null; for (let i = Math.max(1, dates.length - 2600); i < px.length; i++) if (Math.abs(px[i] / px[i - 1] - 1) > 0.4) return null;
  return { name: r.meta?.longName || r.meta?.shortName || null, currency: r.meta?.currency || "USD", dates, px, nav: m.get(dates.at(-1))[1] };
}
const tag = (x, t) => { const m = new RegExp(`<(?:\\w+:)?${t}>([^<]*)<`).exec(x); return m ? m[1].replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").trim() : null; };
const KIND = { EC: "Shares", EP: "Preferred shares", DBT: "Bonds", "ABS-MBS": "Mortgage bonds", "ABS-O": "Asset-backed bonds", "ABS-CBDO": "Asset-backed bonds", "ABS-APCP": "Asset-backed bonds", STIV: "Cash and money market", RA: "Cash and money market", LON: "Loans" };
/** Form N-PORT (XML) -> { date, assets, n, holdings: top 50 [{ name, pct, kind, country }], countries, kinds } */
export function readNport(xml) {
  const net = +tag(xml, "netAssets"), date = tag(xml, "repPdDate"); if (!(net > 0) || !date) return null;
  const all = [], C = {}, K = {}; for (const m of String(xml).matchAll(/<(?:\w+:)?invstOrSec>([\s\S]*?)<\/(?:\w+:)?invstOrSec>/g)) { const b = m[1], pct = +tag(b, "pctVal"); if (!Number.isFinite(pct)) continue; const kind = KIND[tag(b, "assetCat")] || (/<(?:\w+:)?derivativeInfo>/.test(b) ? "Futures and other contracts" : "Other"), country = tag(b, "invCountry") || ""; const t = tag(b, "title"), nm = tag(b, "name"); all.push({ name: nm && !/^n\/a$/i.test(nm) ? nm : t || "", title: t || "", pct, kind, country }); C[country] = (C[country] || 0) + pct; K[kind] = (K[kind] || 0) + pct; }
  const top = (o) => Object.entries(o).filter(([k]) => k).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => ({ k, pct: +v.toFixed(2) }));
  return { date, assets: net, n: all.length, holdings: all.sort((a, b) => b.pct - a.pct).slice(0, 50).map((h) => ({ ...h, pct: +h.pct.toFixed(3) })), countries: top(C), kinds: top(K) };
}
