// GLOCOM / LOCOM is for in-house members only (owner, 9 Dec 2026). For an outside member every API answer, including
// what the GQ Agent reads through the XRayDar tool, has its GLOCOM / LOCOM parts removed: keys that carry a band, rank
// or rank move, and sentences that name GLOCOM or LOCOM. In-house members' answers are untouched.
const KEY = /glocom|locom|rankjump|^band(code|move)?$|^prev(code|label)$/i;
/** A screen field that carries a GLOCOM / LOCOM band or rank: an outside member may not read, filter or sort by it. */
export const isGlocomField = (k) => KEY.test(String(k || "")) || /^(industry|sector)(glocom|rank)/i.test(String(k || ""));
const WORD = /\b(GLOCOM|LOCOM)\b/i;
const BAND = /\b(US 80 80|US 60 60|LTS 80|LTS 60|UW 30 30|UW 40 40|LTW 30|LTW 40|Neutral 40 60)\b/;

/** A sentence-level clean of free text (chart reads, reviews, briefs). */
export function stripGlocomText(s) {
  if (typeof s !== "string" || !(WORD.test(s) || BAND.test(s))) return s;
  return s.split("\n").map((line) => line.split(/(?<=[.!?;])\s+/).filter((x) => !(WORD.test(x) || BAND.test(x))).join(" "))
    .filter((line, i, all) => line.trim() || !all[i].trim()).join("\n");
}

/** Deep copy of an API answer without its GLOCOM / LOCOM parts. Arrays of GLOCOM rows (e.g. group lists) keep their other fields. */
export function stripGlocom(v, depth = 0) {
  if (depth > 40 || v == null) return v;
  if (typeof v === "string") return stripGlocomText(v);
  if (Array.isArray(v)) return v.map((x) => stripGlocom(x, depth + 1));
  if (typeof v !== "object") return v;
  // a database date (or any value that writes itself as text) is one value, not an object to walk: walking it turned every date an outside member received into {}
  if (typeof v.toJSON === "function") return stripGlocom(v.toJSON(), depth + 1);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (KEY.test(k)) continue;
    out[k] = stripGlocom(x, depth + 1);
  }
  return out;
}
