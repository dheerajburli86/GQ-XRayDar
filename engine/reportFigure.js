// Finds a statement figure in an annual report: the page must hold the line's name AND the amount, in any of the units Indian reports use
// (crore, lakh, million, thousand, rupees) and with either way of placing commas. A figure that is not there is never pointed at. Pure.
export const REPORT_FIGURE_VERSION = 1;
const UNITS = [["crore", 1], ["lakhs", 100], ["millions", 10], ["thousands", 1e4], ["rupees", 1e7]];
const NAMES = [[/^(sales|revenue)\b/i, ["revenue from operations", "interest earned", "net sales", "income from operations", "premium earned"]], [/other income/i, ["other income"]], [/interest|finance/i, ["finance cost", "interest expended", "interest expense"]], [/depreciation/i, ["depreciation"]], [/profit before tax|^pbt/i, ["before tax"]], [/^tax/i, ["tax expense", "total tax", "current tax"]], [/net profit|^pat\b|profit after tax/i, ["profit for the year", "profit after tax", "net profit", "profit for the period"]], [/borrowing|debt/i, ["borrowings"]], [/equity (share )?capital/i, ["equity share capital", "share capital"]], [/reserves/i, ["other equity", "reserves and surplus", "reserves"]], [/total assets|total liabilities/i, ["total assets", "total equity and liabilities", "total"]], [/fixed assets|net block/i, ["property, plant and equipment", "fixed assets"]], [/cwip|work in progress/i, ["capital work"]], [/investments?$/i, ["investments"]], [/operating (activit|cash)|cash from oper/i, ["operating activities"]], [/investing/i, ["investing activities"]], [/financing/i, ["financing activities"]], [/inventor/i, ["inventories"]], [/receivable|debtor/i, ["trade receivables"]], [/cash/i, ["cash and cash equivalents", "cash and bank"]], [/eps/i, ["earnings per"]]];
export const namesFor = (label) => NAMES.find(([re]) => re.test(String(label).trim()))?.[1] || [String(label).toLowerCase().trim()];
/** -> [{ page, unit, form, snippet: { before, hit, after } }], best first. A printed number counts when, in one of the units, it equals our figure to the
 *  precision of whichever of the two is rounder; the closer it stands after the line's name, the better. */
export function findFigure(pages, label, crore, { limit = 6 } = {}) {
  if (!Number.isFinite(crore) || Math.abs(crore) < 1) return [];
  const names = namesFor(label), a = Math.abs(crore), own = 0.5 * 10 ** -(String(a).split(".")[1]?.length || 0) + 1e-9, out = [];
  (pages || []).forEach((raw, i) => {
    const t = String(raw || "").replace(/\s+/g, " "), low = t.toLowerCase(), at = names.flatMap((n) => { const r = []; for (let p = low.indexOf(n); p >= 0 && r.length < 12; p = low.indexOf(n, p + 1)) r.push(p); return r; }); if (!at.length) return;
    let best = null;
    for (const m of t.matchAll(/(?<![\d,.])\d[\d,]*(?:\.\d+)?(?![\d%])/g)) {
      const f = m[0].replace(/,$/, ""), digits = f.replace(/\D/g, "").length; if (digits < 3) continue;
      const n = +f.replace(/,/g, ""), dp = f.split(".")[1]?.length || 0, hit = UNITS.find(([, k]) => Math.abs(n / k - a) <= Math.max(own, (0.5 * 10 ** -dp) / k)); if (!hit) continue;
      const near = Math.min(...at.map((p) => (m.index >= p ? m.index - p : 4000))), score = (near < 160 ? 100 : near < 400 ? 60 : near < 1200 ? 20 : 0) + digits * 3;
      if (score >= 30 && (!best || score > best.score)) best = { score, page: i + 1, unit: hit[0], form: f, snippet: { before: t.slice(Math.max(0, m.index - 150), m.index), hit: f, after: t.slice(m.index + f.length, m.index + f.length + 90) } };
    }
    if (best) out.push(best);
  });
  const top = Math.max(0, ...out.map((o) => o.score)); return out.filter((o) => o.score >= top - 45).sort((x, y) => y.score - x.score || x.page - y.page).slice(0, limit);
}
/** "Mar 2024", "FY24", "Mar 24" -> "2023-24", the way NSE names an annual report */
export function reportYear(col) { const m = /(\d{4}|\d{2})\s*$/.exec(String(col).replace(/\(.*\)/, "").trim()); if (!m) return null; const y = m[1].length === 2 ? 2000 + +m[1] : +m[1]; return `${y - 1}-${String(y).slice(-2)}`; }
