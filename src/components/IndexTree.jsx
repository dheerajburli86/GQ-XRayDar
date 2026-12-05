// Drill-down tree of house indices (owner 2026-12-03): Global -> regions / classifications -> countries ->
// country sectors and size segments -> sector by size. Tapping a node selects it AND opens it, so its
// constituent indices appear right under it. Used by the CW / EW index page and the EW vs CW page.
import { useEffect, useMemo, useState } from "react";
import { buildTree, pathTo } from "../lib/indexTree.js";
export { geoMaps } from "../lib/indexTree.js";

export function IndexTree({ items, countryRegion, countryClass, selectedScope, onSelect, extra, root = "G", maxHeight = 720, filter = "" }) {
  const tree = useMemo(() => buildTree(items, countryRegion, countryClass), [items, countryRegion, countryClass]);
  const [open, setOpen] = useState(() => new Set([root, ...pathTo(selectedScope, tree)]));
  useEffect(() => { setOpen((o) => new Set([...o, ...pathTo(selectedScope, tree)])); }, [selectedScope, tree]);
  const toggle = (k) => setOpen((o) => { const n = new Set(o); n.has(k) ? n.delete(k) : n.add(k); return n; });
  // a filter keeps every matching index plus the path down to it, with that path opened (the matches are usually deep)
  const q = String(filter || "").trim().toLowerCase();
  const keep = useMemo(() => {
    if (!q) return null;
    const parent = new Map();
    for (const [k, arr] of tree.kids) for (const it of arr) if (!parent.has(it.scopeKey)) parent.set(it.scopeKey, k);
    const s = new Set();
    for (const it of tree.byScope.values()) if (String(it.name || "").toLowerCase().includes(q)) { let k = it.scopeKey; while (k && !s.has(k)) { s.add(k); k = parent.get(k); } }
    return s;
  }, [q, tree]);
  const isOpenK = (k) => (keep ? true : open.has(k));

  const rows = [];
  const walk = (k, depth) => {
    for (const it of tree.kids.get(k) || []) {
      if (keep && !keep.has(it.scopeKey)) continue;
      const has = (tree.kids.get(it.scopeKey) || []).length > 0;
      rows.push({ it, depth, has, isOpen: isOpenK(it.scopeKey), rk: `${k}>${it.scopeKey}` });
      if (has && isOpenK(it.scopeKey)) walk(it.scopeKey, depth + 1);
    }
  };
  const top = tree.byScope.get(root);
  if (top && (!keep || keep.has(root))) { rows.push({ it: top, depth: 0, has: (tree.kids.get(root) || []).length > 0, isOpen: isOpenK(root), rk: root }); if (isOpenK(root)) walk(root, 1); }
  else if (top) { /* filter matched nothing */ }
  else walk(root, 0);

  return (
    <div className="itree" style={{ maxHeight, overflow: "auto" }}>
      {rows.map(({ it, depth, has, isOpen, rk }) => (
        <div key={rk} className={`itree-row${it.scopeKey === selectedScope ? " on" : ""}`} style={{ paddingLeft: 6 + depth * 16 }}
          onClick={() => { onSelect(it); if (has) setOpen((o) => new Set([...o, it.scopeKey])); }}>
          <span className="itree-tog" onClick={(e) => { if (has) { e.stopPropagation(); toggle(it.scopeKey); } }}>{has ? (isOpen ? "▾" : "▸") : "·"}</span>
          <span className="itree-name">{it.name}</span>
          {extra && <span className="itree-x">{extra(it)}</span>}
        </div>
      ))}
      {!rows.length && <div className="small muted" style={{ padding: 8 }}>{q ? "No index name matches that filter." : "No indices."}</div>}
    </div>
  );
}

