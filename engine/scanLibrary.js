// Scan library (owner's list, 20 Dec 2026, StockEdge-style): named scans grouped into categories, each with a live count,
// "combine scans" in one click, and "rewind" = how many stocks matched a scan on a past date (price / volume scans only;
// the rest have no stored history and say so). Pure functions; the page passes the presets and rows in.
import { FIELD, testCondition } from "./fields.js";
import { splitConditions, screenStates } from "./forwardProof.js";

export const SCAN_LIBRARY_VERSION = 1;

/** Field group -> the category the person sees. */
const CATEGORY = {
  Returns: "Price & breakouts", "Price levels": "Price & breakouts", Momentum: "Momentum", "Trend & MMA": "Trend & moving averages",
  "Technical rating": "Technical rating", "Weinstein stage": "Trend & moving averages", Patterns: "Patterns", "Relative strength": "Relative strength",
  "Volume & liquidity": "Volume", Volatility: "Volatility", Fundamentals: "Fundamentals", "Weight Watcher": "Relative strength", Scores: "Scores",
  GLOCOM: "GLOCOM", "IMB / ETI": "IMB / ETI",
};
export const CATEGORY_ORDER = ["Price & breakouts", "Trend & moving averages", "Momentum", "Volume", "Volatility", "Patterns", "Technical rating", "Relative strength", "Fundamentals", "Scores", "GLOCOM", "IMB / ETI", "Mixed", "Other"];

/** Category of a scan: the one its conditions agree on, "Mixed" when technical and fundamental fields meet. */
export function categoryOf(scan) {
  const cats = new Set((scan.conditions || []).map((c) => CATEGORY[FIELD[c.field]?.group] || "Other"));
  if (cats.size === 1) return [...cats][0];
  const fund = cats.has("Fundamentals");
  return fund ? "Mixed" : [...cats].sort((a, b) => CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b))[0] || "Other";
}

/** Can this scan be rewound to a past date? (every condition replayable) */
export const rewindable = (scan) => { const s = splitConditions(scan.conditions); return s.ok.length > 0 && s.skipped.length === 0; };

/** Group scans by category with live counts over `rows`. Order follows CATEGORY_ORDER. */
export function buildLibrary(scans, rows, { hideGlocom = false } = {}) {
  const cats = new Map();
  for (const s of scans) {
    const cat = categoryOf(s);
    if (hideGlocom && (cat === "GLOCOM" || (s.conditions || []).some((c) => FIELD[c.field]?.group === "GLOCOM"))) continue;
    const match = rows.filter((r) => (s.conditions || []).every((c) => testCondition(r, c)));
    const item = { name: s.name, conditions: s.conditions, match: s.match || "all", count: match.length, rewindable: rewindable(s), category: cat };
    if (!cats.has(cat)) cats.set(cat, []);
    cats.get(cat).push(item);
  }
  return [...cats.entries()].sort((a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]))
    .map(([name, items]) => ({ name, total: items.reduce((s, x) => s + x.count, 0), items }));
}

/** One screen from several scans: ALL = every condition of every scan (stocks in all of them); ANY = in at least one. */
export function combineScans(scans, how = "all") {
  const list = scans.filter(Boolean);
  const name = list.map((s) => s.name).join(how === "any" ? "  OR  " : "  AND  ");
  if (how === "all") return { name, match: "all", conditions: list.flatMap((s) => s.conditions || []) };
  return { name, match: "any-of-scans", groups: list.map((s) => s.conditions || []), conditions: list.flatMap((s) => s.conditions || []) };
}

/** Rows that satisfy a combined screen (handles ANY-of-scans, where each scan is itself an AND). */
export function runCombined(rows, combo) {
  if (combo.match === "any-of-scans") return rows.filter((r) => combo.groups.some((g) => g.length && g.every((c) => testCondition(r, c))));
  return rows.filter((r) => (combo.conditions || []).every((c) => testCondition(r, c)));
}

/**
 * Rewind: which stocks matched `scan` on `date`, from stored bars only. barsById: Map(id -> bars). A stock with fewer
 * candles than a condition needs is "not enough history" and is not counted either way.
 */
export function rewindScan(barsById, scan, date) {
  const { ok, skipped } = splitConditions(scan.conditions);
  if (!ok.length) return { error: "None of this scan's conditions can be rewound.", skipped, matched: [], checked: 0, short: 0 };
  const matched = []; let checked = 0, short = 0;
  for (const [id, b] of barsById) {
    if (!b?.time?.length) continue;
    let k = -1; for (let lo = 0, hi = b.time.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (b.time[m] <= date) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 0) continue;
    const cut = { time: b.time.slice(0, k + 1), open: b.open?.slice(0, k + 1), high: b.high?.slice(0, k + 1), low: b.low?.slice(0, k + 1), close: b.close.slice(0, k + 1), volume: b.volume ? b.volume.slice(0, k + 1) : null };
    const st = screenStates(cut, ok, scan.match === "any" ? "any" : "all")[k];
    if (st === null) { short++; continue; }
    checked++;
    if (st === true) matched.push(id);
  }
  return { date, matched, checked, short, skipped, replayed: ok };
}
