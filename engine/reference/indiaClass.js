// Owner's India classification workbook (sector / industry per ISIN; a stock may sit in several places) applied to every India stock.
//  1. ISIN in the workbook -> its placements, exactly as listed (source "workbook").
//  2. Otherwise the placement is LEARNED from the workbook: stocks sharing the stock's official exchange basic industry
//     (NSE / BSE scheme), else its India business label, take the placement most workbook stocks with that label have
//     (source "crosswalk"), only when at least MIN_STOCKS workbook stocks share the label and MIN_SHARE of them agree.
//  3. Otherwise a hand-written label map (indiaLabelMap.js): the official basic industry placed with the workbook's own sector /
//     industry names (source "label_map"), for labels the workbook cannot settle.
//  4. Otherwise nothing: the stock keeps its existing classification and is not given a guess.
// Only the primary (first) placement of each workbook stock votes. These fields are ADDITIONAL: the sector / industry that
// indices, GLOCOM and breadth use are unchanged.
import { INDIA_CLASS } from "./indiaClassData.js";
import { INDIA_LABEL_MAP } from "./indiaLabelMap.js";

export const MIN_STOCKS = 2;
export const MIN_SHARE = 0.5;
const key = (p) => `${p[0]}\u0001${p[1]}`;
const norm = (s) => String(s ?? "").trim().toLowerCase();

/** label -> { placement, n, share } learned from the workbook stocks present in `secs`. */
export function learnCrosswalk(secs, data = INDIA_CLASS) {
  const maps = { basic: new Map(), biz: new Map() };
  for (const s of secs) {
    const pl = s.isin ? data[s.isin] : null;
    if (!pl?.length) continue;
    for (const [m, label] of [["basic", s.officialBasic], ["biz", s.indiaLabel]]) {
      const k = norm(label); if (!k) continue;
      const c = maps[m].get(k) || new Map(); c.set(key(pl[0]), (c.get(key(pl[0])) || 0) + 1); maps[m].set(k, c);
    }
  }
  const out = { basic: new Map(), biz: new Map() };
  for (const m of ["basic", "biz"]) {
    for (const [label, c] of maps[m]) {
      let total = 0, best = null, bn = 0;
      for (const [k, n] of c) { total += n; if (n > bn) { bn = n; best = k; } }
      if (total >= MIN_STOCKS && bn / total >= MIN_SHARE) out[m].set(label, { placement: best.split("\u0001"), n: total, share: bn / total });
    }
  }
  return out;
}

/** Sets wbSector / wbIndustry / wbAlso / wbSource on every India stock. Returns counts. */
export function applyIndiaClass(secs, data = INDIA_CLASS) {
  const xw = learnCrosswalk(secs, data);
  const count = { workbook: 0, crosswalk: 0, label_map: 0, none: 0 };
  for (const s of secs) {
    if (s.universe !== "india_stocks" || s.assetClass !== "Stock") continue;
    const own = s.isin ? data[s.isin] : null;
    let pl = null, src = null;
    if (own?.length) { pl = own; src = "workbook"; }
    else {
      const hit = xw.basic.get(norm(s.officialBasic)) || xw.biz.get(norm(s.indiaLabel));
      if (hit) { pl = [hit.placement]; src = "crosswalk"; }
      else {
        const m = INDIA_LABEL_MAP.get(norm(s.officialBasic));
        if (m) { pl = [m]; src = "label_map"; }
      }
    }
    if (!pl) { count.none++; s.wbSector = s.wbIndustry = s.wbAlso = s.wbSource = null; s.wbPlacements = null; continue; }
    s.wbSector = pl[0][0]; s.wbIndustry = pl[0][1]; s.wbSource = src;
    // only the stocks the owner's files themselves classify feed the "GQ Class" indices and Weight Watcher; a crosswalk / label-map placement is a learned guess
    s.wbPlacements = src === "workbook" ? pl.map((x) => [x[0], x[1]]) : null;
    s.wbAlso = pl.length > 1 ? pl.slice(1).map((p) => `${p[0]} > ${p[1]}`).join(" | ") : null;
    count[src]++;
  }
  return count;
}
