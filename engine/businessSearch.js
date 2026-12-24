// Find companies by what they make: words looked up in each company's stored business description. Plain word matching with a few common synonyms; no AI. Pure.
const STOP = new Set("a an the and or of in for to with that who which what companies company makes make making made find show me list all indian india us stocks stock firms businesses business selling sells sell produce produces producing manufacture manufactures manufacturing manufacturer manufacturers maker makers supplier suppliers provides provider".split(" "));
const SYN = { ev: ["electric vehicle"], evs: ["electric vehicle"], defence: ["defense", "military"], defense: ["defence", "military"], medicine: ["pharmaceutical", "drug"], medicines: ["pharmaceutical", "drug"], chips: ["semiconductor"], chip: ["semiconductor"], tyre: ["tire"], tyres: ["tyre", "tire"], jewellery: ["jewelry", "jewel"], solar: ["photovoltaic"], drone: ["unmanned aerial", "uav"], drones: ["drone", "unmanned aerial", "uav"], ai: ["artificial intelligence"], pcb: ["printed circuit"], pcbs: ["printed circuit", "pcb"], shoes: ["footwear"], clothes: ["garment", "apparel"] };
const stem = (w) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
export function queryTerms(q) { return [...new Set(String(q || "").toLowerCase().replace(/[^a-z0-9& -]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)))].slice(0, 8).map((w) => [...new Set([stem(w), ...(SYN[w] || [])])]); }
/** docs: [{id, text}] with lower-cased text in .low. Every term must be found; earlier and repeated mentions rank higher. */
export function searchBusiness(docs, q, limit = 60) {
  const terms = queryTerms(q); if (!terms.length) return [];
  const phrase = String(q).toLowerCase().trim(), rx = terms.map((alts) => new RegExp(`(?<![a-z])(${alts.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g")), out = [];
  for (const d of docs) {
    let score = 0, first = Infinity;
    for (const r of rx) { r.lastIndex = 0; const m = d.low.match(r); if (!m) { score = -1; break; } const at = d.low.search(r); first = Math.min(first, at); score += Math.min(m.length, 6) + Math.max(0, 6 - at / 150); }
    if (score < 0) continue;
    if (terms.length > 1 && d.low.includes(phrase)) score += 10;
    const s = Math.max(0, first - 70), cut = d.text.slice(s, s + 230).replace(/\s+/g, " ").trim();
    out.push({ id: d.id, score: Math.round(score * 10) / 10, snippet: `${s ? "…" : ""}${cut}${s + 230 < d.text.length ? "…" : ""}` });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
