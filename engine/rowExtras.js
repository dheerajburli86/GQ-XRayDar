import { layerFlat } from "./screenRow.js";
// Facts that change during the day and are not part of the nightly run, joined to the screen rows by the browser and the server alike: delivery
// (NSE + BSE), promoter holding and pledge, the latest quarterly result. Source: SQL function tas_row_extras() (India only).
const ok = (v) => typeof v === "number" && Number.isFinite(v);
const r1 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const yoy = (a, b) => (ok(a) && ok(b) && b > 0 ? r1(((a - b) / b) * 100) : null); // no percentage from a loss or from nothing

/** One entry of tas_row_extras() -> the screen fields of engine/fields.js. */
export function extrasToFlat(x, today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)) {
  if (!x) return null;
  const up = ok(x.dp) && ok(x.da) ? x.dp - x.da : null;
  return {
    delivPct: x.dp ?? null, delivAvg: x.da ?? null, delivX: x.dx ?? null, delivHigh: up == null || !ok(x.dx) ? null : up >= 10 && x.dx >= 1.5,
    promoterPct: x.p ?? null, promoterChgQ: ok(x.p) && ok(x.pq) ? r1(x.p - x.pq) : null, promoterChgY: ok(x.p) && ok(x.py) ? r1(x.p - x.py) : null,
    pledgePct: x.g ?? null, pledgeChg: ok(x.g) && ok(x.gp) ? r1(x.g - x.gp) : null,
    resQuarter: x.qe ?? null, resDate: x.ra ?? null, resDays: x.ra ? Math.max(0, Math.round((Date.parse(today) - Date.parse(x.ra)) / 864e5)) : null,
    usRevPct: x.us ?? null, chinaRevPct: x.cn ?? null, europeRevPct: x.eu ?? null, topProductPct: x.tp ?? null,
    resSalesYoY: yoy(x.r, x.ry), resProfitYoY: yoy(x.n, x.ny),
  };
}
export const EXTRA_KEYS = ["delivPct", "delivAvg", "delivX", "delivHigh", "promoterPct", "promoterChgQ", "promoterChgY", "pledgePct", "pledgeChg", "resQuarter", "resDate", "resDays", "resSalesYoY", "resProfitYoY", "usRevPct", "chinaRevPct", "europeRevPct", "topProductPct"];
/** rows with the extras in `flat` (new row objects only where there is something to add). */
export function mergeExtras(rows, extras, today) {
  if (!extras) return rows;
  return rows.map((r) => { const e = extras[r.id]; return e ? { ...r, flat: layerFlat(r.flat, extrasToFlat(e, today)) } : r; });
}
