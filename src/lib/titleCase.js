// Title Case for menu items, page titles, tabs and card headings (Shankar Sir, Dec 2026: "Top Down Explorer",
// "Strategy Builder"). Only lower-case first letters are raised: GLOCOM, ETF, RSIMMA, 1D, ₹ and "iShares" stay as
// written. Short joining words stay lower case unless they open the title or follow a colon / dash / bracket.
const SMALL = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "per", "the", "to", "vs", "via", "with", "into", "over"]);
const KEEP = /^(e\.g\.|i\.e\.|etc\.?|x|ms|px|bp|bps|n|mn|cr)$/;
/** Hyphenated names written as the owner spells them ("Pre-built Screens", 9 Dec 2026). */
const HYPHEN_KEEP = new Map([["pre-built", "Pre-built"]]);
export function titleCase(s) {
  if (typeof s !== "string" || !s) return s;
  let start = true;
  return s.replace(/[A-Za-z][\w'’.]*|[:([—–·/|]|\s-\s/g, (w) => {
    if (!/^[A-Za-z]/.test(w)) { start = true; return w; }
    const first = start; start = false;
    if (!/^[a-z]/.test(w)) return w; // already capitalised or an acronym
    if (/[A-Z]/.test(w)) return w; // iShares, eToro, mRNA
    if (KEEP.test(w)) return w;
    if (!first && SMALL.has(w)) return w;
    return w[0].toUpperCase() + w.slice(1);
  }).replace(/\b([A-Za-z]+)-([a-z])/g, (m, a, b) => (/^[A-Z]/.test(a) ? `${a}-${b.toUpperCase()}` : m))
    .replace(/\b([A-Za-z]+-[A-Za-z]+)\b/g, (m) => HYPHEN_KEEP.get(m.toLowerCase()) || m);
}
