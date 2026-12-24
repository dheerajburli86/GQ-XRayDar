// Shankar Sir's two golden files (section 5.1 of RSGL-DB-V1.2) against what XRayDar calculates now. Counts of rows that agree, nothing adjusted.
import fs from "node:fs";

export function goldenRows(layer) {
  const [h, ...l] = fs.readFileSync(new URL(`./golden/rsgl_golden_layer${layer}.csv`, import.meta.url), "utf8").trim().split(/\r?\n/).map((x) => {
    const o = []; let c = "", q = false;
    for (const ch of x) { if (ch === '"') q = !q; else if (ch === "," && !q) { o.push(c); c = ""; } else c += ch; }
    o.push(c); return o;
  });
  return l.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

/** Layer 1: {rows, found, state, signal (state, alert, LT tag and weeks), score (G2 EMA within 0.01)} for one strategy. weeks = report.weeks. */
export function goldenLayer1(weeks, universe) {
  const at = new Map(weeks.flatMap((w) => w.rows.map((r) => [`${w.date}|${r.group}`, r]))), out = { rows: 0, found: 0, state: 0, signal: 0, score: 0 };
  for (const g of goldenRows(1)) {
    if (g.universe !== universe) continue;
    out.rows++; const r = at.get(`${g.date}|${g.group}`); if (!r) continue;
    out.found++;
    if (r.state === g.state) { out.state++; if (r.alert === g.alert && r.lt === g.lt_tag && r.weeks === +g.weeks_in_state) out.signal++; }
    if (g.g2_ema2 === "" ? r.g2_ema2 == null : r.g2_ema2 != null && Math.abs(r.g2_ema2 - +g.g2_ema2) <= 0.01) out.score++;
  }
  return out.rows ? out : null;
}

/** Layer 2: {rows, dates, picked (same stock in the same sector on the same date), signal (tier, both states, floor flag, overlap), weight, score}. */
export function goldenLayer2(book, universe) {
  const at = new Map(book.flatMap((w) => w.rows.map((r) => [`${w.date}|${r.sector}|${r.ticker}`, r]))), dates = new Set(), out = { rows: 0, picked: 0, signal: 0, weight: 0, score: 0 };
  for (const g of goldenRows(2)) {
    if (g.universe !== universe) continue;
    out.rows++; dates.add(g.signal_date); const r = at.get(`${g.signal_date}|${g.sector}|${g.ticker}`); if (!r) continue;
    out.picked++;
    if (r.tier === +g.tier_num && r.mkt === g.Mkt_State && r.sec === g.Sec_State && String(!!r.relaxed) === g.floor_relaxed.toLowerCase() && r.overlap === +g.overlap_count) out.signal++;
    if (Math.abs(r.weight - +g.final_weight) <= 1e-4) out.weight++;
    if (Math.abs(r.comp - +g.comp_g2) <= 0.01) out.score++;
  }
  return out.rows ? { ...out, dates: dates.size } : null;
}
