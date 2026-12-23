// The owner's India classification file ("GQ Class") as the screens see it: a security row only carries wbSector / wbIndustry / wbAlso / wbSource,
// so this rebuilds the list of [sector, industry] placements a stock has in the file. Only stocks the file itself lists (wbSource "workbook").
import { wbName, flatName } from "./indexEngine.js";

export function wbPlacementsOf(sec) {
  if (!sec || sec.wbSource !== "workbook" || !sec.wbSector) return [];
  const out = [[sec.wbSector, sec.wbIndustry || ""]];
  for (const part of String(sec.wbAlso || "").split(" | ")) {
    const i = part.indexOf(" > ");
    if (i > 0) out.push([part.slice(0, i), part.slice(i + 3)]);
  }
  return out;
}

/** Does this stock belong to the GQ Class index of scope p (parseScope result with wb [+ industry])? */
export function inWbScope(sec, p) {
  if (p?.flat) return wbPlacementsOf(sec).some(([, i]) => flatName(i) === p.flat);
  if (!p?.wb) return true;
  return wbPlacementsOf(sec).some(([s, i]) => wbName(s) === p.wb && (!p.industry || wbName(i) === p.industry));
}

/** Adds one stock to the owner's-file LOCOM groups: every industry and sector the file puts it in, once each. */
export function addClassGroups(acc, sec, rets, cap) {
  const places = wbPlacementsOf(sec);
  for (const i of new Set(places.map(([, x]) => flatName(x)).filter(Boolean))) acc.industry.add(i, rets, cap);
  for (const x of new Set(places.map(([x]) => wbName(x)).filter(Boolean))) acc.sector.add(x, rets, cap);
}
