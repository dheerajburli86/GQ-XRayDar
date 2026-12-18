// A level series for each GLOCOM / LOCOM industry group, so an industry can be searched and drawn (BRP, Chart lab) like an index.
// Source = the weekly group returns already stored in tas_glocom_weekly (`w`, a fraction per week): level = 100 x product of (1 + w).
// Weekly points, the group's own weighting (market-cap weighted), TODAY's membership and industry mapping: not point in time.
export const GROUP_SERIES_VERSION = "1.0.0";

/** dates: ISO strings, w: weekly returns (fractions, null when unknown). Starts at 100 on the first week that has a return. */
export function chainLevels(dates, w) {
  const outD = [], outL = []; let lvl = null;
  for (let i = 0; i < dates.length; i++) {
    const r = w?.[i];
    if (r == null || !Number.isFinite(+r) || +r <= -1) { if (lvl != null) { outD.push(dates[i]); outL.push(lvl); } continue; } // a missing week carries the level
    if (lvl == null) { lvl = 100; outD.push(dates[i]); outL.push(lvl); continue; } // base week: 100
    lvl = lvl * (1 + +r); outD.push(dates[i]); outL.push(Math.round(lvl * 1e6) / 1e6);
  }
  return { dates: outD, close: outL };
}
/** 'C:India|industry' -> {country:'India'}; 'G|industry' -> {country:'Global'}; anything else (sector scopes) -> null */
export function scopeInfo(scopeKey) {
  const m = /^C:(.+)\|industry$/.exec(scopeKey || ""); if (m) return { country: m[1] };
  if (scopeKey === "G|industry") return { country: "Global" };
  return null;
}
// commas are dropped from the symbol: chart addresses list several series separated by commas
export const groupSymbol = (country, group) => `GQGRP:${country}:${String(group).replace(/,/g, "")}`;
export const groupLabel = (country, group) => `${country} ${group} (industry group, weekly)`;
