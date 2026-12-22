// Pure tree building for components/IndexTree.jsx (tested in tests/indexTree.test.mjs).
import { parseScope } from "../../engine/indexEngine.js";

const CAP_ORDER = { Large: 0, Mid: 1, Small: 2, Micro: 3 };

/**
 * items: [{ id, scopeKey, name, ... }] one per scope (the caller picks family / currency).
 * countryRegion / countryClass: Map country -> region / classification.
 */
export function buildTree(items, countryRegion, countryClass) {
  const byScope = new Map(items.map((it) => [it.scopeKey, it]));
  const kids = new Map();
  const add = (parent, it) => { if (!kids.has(parent)) kids.set(parent, []); kids.get(parent).push(it); };
  for (const it of items) {
    const p = parseScope(it.scopeKey);
    const extra = p.sector || p.cap || p.tech || p.industry || p.wb || p.flat;
    if (p.scopeType === "G") { if (extra) add("G", it); continue; }
    if (!extra) {
      if (p.scopeType === "R" || p.scopeType === "M") add("G", it);
      else if (p.scopeType === "C") {
        const r = countryRegion.get(p.scopeValue), m = countryClass.get(p.scopeValue);
        if (r && byScope.has(`R:${r}`)) add(`R:${r}`, it);
        if (m && byScope.has(`M:${m}`)) add(`M:${m}`, it);
        if ((!r || !byScope.has(`R:${r}`)) && (!m || !byScope.has(`M:${m}`))) add("G", it);
      }
      continue;
    }
    const base = p.scope;                       // "C:India", "R:Europe", ...
    if (p.wb && p.industry) { const sk = `${base}|W:${p.wb}`; add(byScope.has(sk) ? sk : base, it); } // GQ Class industry sits under its GQ Class sector
    else if (p.industry && p.sector) { const sk = `${base}|S:${p.sector}`; add(byScope.has(sk) ? sk : base, it); } // industry group sits under its country sector
    else if (p.sector && p.cap) { const sk = `${base}|S:${p.sector}`; add(byScope.has(sk) ? sk : base, it); }
    else add(base, it);
  }
  const rank = (it) => {
    const p = parseScope(it.scopeKey);
    const extra = p.sector || p.cap || p.tech || p.wb || p.flat;
    return [p.wb || p.flat ? 6 : p.scopeType === "R" && !extra ? 0 : p.scopeType === "M" && !extra ? 1 : p.scopeType === "C" && !extra ? 2 : p.cap && !p.sector ? 3 : p.tech ? 5 : 4,
      p.cap ? CAP_ORDER[p.cap] ?? 9 : 0];
  };
  for (const list of kids.values()) list.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || a.name.localeCompare(b.name); });
  return { byScope, kids };
}

/** Scope keys from the root down to `scopeKey` (to open the path of the selected index). */
export function pathTo(scopeKey, tree) {
  const parentOf = new Map();
  for (const [p, list] of tree.kids) for (const it of list) if (!parentOf.has(it.scopeKey)) parentOf.set(it.scopeKey, p);
  const out = [];
  let k = scopeKey, guard = 0;
  while (k && guard++ < 8) { out.push(k); k = parentOf.get(k); }
  return out;
}

/** country -> region / classification, from the security master. */
export function geoMaps(secs) {
  const region = new Map(), cls = new Map();
  for (const s of secs) { if (s.country && s.region && !region.has(s.country)) region.set(s.country, s.region); if (s.country && s.classification && !cls.has(s.country)) cls.set(s.country, s.classification); }
  return { region, cls };
}
