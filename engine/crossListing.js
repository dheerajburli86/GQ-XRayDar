// One company, one place in the cross-market indices. Many foreign companies trade in the US as well as at home (TSMC: Taiwan and New York), so a
// Global or regional index that adds up countries would hold them twice. This finds the pairs and says which listing is the home one; the other keeps
// its price, charts, screens and its own country's index, and is left out of everything that adds countries together. Pure.
export const CROSS_LISTING_VERSION = 1;
const WORDS = /\b(incorporated|inc|corporation|corp|company|co|limited|ltd|plc|public|lp|llc|nv|sa|ag|se|as|ab|asa|oyj|spa|sab|cv|kgaa|holdings?|group|the|de|and)\b/g;
/** A name without what the listing adds to it: "Sanofi American Depositary Shares (Each ...)" and "Sanofi SA" -> "sanofi" */
export function companyKey(name) {
  let s = String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  s = s.replace(/\(.*$/, " ").replace(/\b(american deposit[ao]ry|sponsored|ads|adrs?|each represent\w*|class [a-c]\b|ordinary shares?|common (?:stock|shares?)|subordinate voting|registered shares?).*$/, " ");
  s = s.replace(/\b([a-z])\.(?=[a-z]\b)/g, "$1").replace(/\./g, "").replace(/\ba\/s\b/g, " ").replace(/&/g, " and ").replace(WORDS, " ");
  return s.replace(/[^a-z0-9]/g, "");
}
const near = (a, b, k) => a > 0 && b > 0 && a / b < k && b / a < k;
/**
 * secs: [{ id, name, country, isin, capUsd, homeCountry? }]. homeCountry = where the company itself says it is (US listings, two-letter code).
 * -> Map(id of the second listing -> id of the home listing). The proof is the same ISIN, or the same name AND a close market value.
 */
export function crossListed(secs) {
  const out = new Map(), by = (key) => { const m = new Map(); for (const s of secs) { if (!(s.capUsd > 0)) continue; const k = key(s); if (k) (m.get(k) || m.set(k, []).get(k)).push(s); } return m; };
  const home = (list) => {
    const score = (s) => (s.country === "United States" ? (s.homeCountry && s.homeCountry !== "US" ? 0 : 3) : s.isin && ISO[s.isin.slice(0, 2)] === s.country ? 2 : 1);
    return [...list].sort((a, b) => score(b) - score(a) || b.capUsd - a.capUsd || String(a.id).localeCompare(String(b.id)))[0];
  };
  const pair = (list) => { if (new Set(list.map((s) => s.country)).size < 2) return; const h = home(list); for (const s of list) if (s !== h && s.country !== h.country && !out.has(s.id) && !out.has(h.id)) out.set(s.id, h.id); };
  for (const l of by((s) => s.isin || null).values()) if (l.length > 1) pair(l);
  // by name only when one side is a US listing: two companies on two other exchanges can share a short name and even a size (KSB, BTS, Delta)
  for (const l of by((s) => { const k = companyKey(s.name); return k.length > 1 ? k : null; }).values()) {
    const left = l.filter((s) => !out.has(s.id)), us = left.filter((s) => s.country === "United States").sort((a, b) => b.capUsd - a.capUsd), abroad = left.filter((s) => s.country !== "United States");
    for (const u of us) {
      const foreign = !!u.homeCountry && u.homeCountry !== "US"; // the company itself says it is foreign, so a looser match on value is enough
      const x = abroad.filter((s) => !out.has(s.id) && near(s.capUsd, u.capUsd, foreign ? 1.6 : 1.12)).sort((a, b) => Math.abs(Math.log(a.capUsd / u.capUsd)) - Math.abs(Math.log(b.capUsd / u.capUsd)))[0];
      if (x) { if (foreign) out.set(u.id, x.id); else out.set(x.id, u.id); }
    }
  }
  return out;
}
const ISO = { CA: "Canada", GB: "United Kingdom", IE: "Ireland", FR: "France", DE: "Germany", NL: "Netherlands", BE: "Belgium", CH: "Switzerland", ES: "Spain", IT: "Italy", SE: "Sweden", NO: "Norway", DK: "Denmark", FI: "Finland", IL: "Israel", JP: "Japan", KR: "South Korea", TW: "Taiwan", HK: "Hong Kong", CN: "China", IN: "India", AU: "Australia", NZ: "New Zealand", SG: "Singapore", BR: "Brazil", MX: "Mexico", AR: "Argentina", CL: "Chile", ZA: "South Africa", PT: "Portugal", AT: "Austria", PL: "Poland", GR: "Greece", TR: "Turkey", TH: "Thailand", MY: "Malaysia", ID: "Indonesia", PH: "Philippines", US: "United States" };
