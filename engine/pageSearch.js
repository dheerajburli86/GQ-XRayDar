// Finds words in a long document that is held page by page, and names the page for every hit. Pure, no AI.
export const PAGE_SEARCH_VERSION = 1;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 'capital "order book"' -> ["order book", "capital"] : quoted words stay together */
export function termsOf(q) {
  const out = []; const rest = String(q || "").replace(/["“]([^"”]+)["”]/g, (_, x) => { if (x.trim()) out.push(x.trim()); return " "; });
  return [...out, ...rest.split(/\s+/).filter((w) => w.length > 1)].slice(0, 12);
}
/** Pages that hold EVERY term, best first. Each hit: { page, count, snippets: [{ before, hit, after }] } */
export function searchPages(pages, q, { limit = 60, around = 130 } = {}) {
  const terms = termsOf(q); if (!terms.length) return [];
  const res = terms.map((t) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(t).replace(/\s+/g, "\\s+")}`, "giu")), out = [];
  pages.forEach((raw, i) => {
    const text = String(raw || "").replace(/\s+/g, " "), found = res.map((r) => [...text.matchAll(r)]);
    if (found.some((f) => !f.length)) return;
    const all = found.flat().sort((a, b) => a.index - b.index), snippets = []; let end = -1;
    for (const m of all) { if (m.index < end) continue; const to = m.index + m[0].length; snippets.push({ before: text.slice(Math.max(0, m.index - around), m.index), hit: m[0], after: text.slice(to, to + around) }); end = to + around; if (snippets.length === 3) break; }
    out.push({ page: i + 1, count: all.length, snippets });
  });
  return out.sort((a, b) => b.count - a.count || a.page - b.page).slice(0, limit);
}
/** Ready searches for the parts of a report most people look for. */
export const REPORT_TOPICS = [["Related parties", '"related party transactions"'], ["Contingent liabilities", '"contingent liabilities"'], ["Auditor's report", '"independent auditor"'], ["Key audit matters", '"key audit matter"'], ["Risk factors", '"risk"  "mitigation"'], ["Capital spending", '"capital expenditure"'], ["Order book", '"order book"'], ["Customers", '"customers" "revenue"'], ["Segment results", '"segment" "revenue"'], ["Remuneration", '"remuneration" "director"'], ["Pledged shares", '"pledged"'], ["Use of the money raised", '"objects of the offer"'], ["Legal cases", '"litigation"']];
