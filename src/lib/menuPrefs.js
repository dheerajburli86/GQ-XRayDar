// The person's own left menu (Settings → Left menu): order of the sections, order of the items inside each section,
// and items they have hidden. Saved as `menu.prefs` ({groups: [..], items: {group: [keys]}, hidden: [keys]}).
// Anything new in the app's menu that the saved order does not know is added at the end, so no migration is needed.
// kids: {parentKey: [child keys]} = the order of the options inside a dropdown (Dec 2026, dragged in the menu itself).
export const EMPTY_MENU_PREFS = { groups: [], items: {}, hidden: [], kids: {}, kidMove: {} };

const ordered = (keys, saved) => {
  const s = (Array.isArray(saved) ? saved : []).filter((k) => keys.includes(k));
  return [...new Set(s), ...keys.filter((k) => !s.includes(k))];
};

/**
 * tree: [[group, [[key, icon, label, kids], ...]], ...] -> the same shape in the person's order, hidden items removed (unless keepHidden).
 * kidMove: {key: parentKey | "@Group"} = a page the person dragged into another dropdown (parentKey) or out to the top level of a
 * section ("@Group"). Only pages without options of their own move; a dropdown that receives pages stays where it is.
 */
export function applyMenuPrefs(tree, prefs, { keepHidden = false } = {}) {
  const p = prefs || EMPTY_MENU_PREFS;
  const hidden = new Set(p.hidden || []);
  // place: {itemKey: section} = an item the person dragged into another section (e.g. out of "More" into the main list)
  const place = p.place || {};
  const groupsAll = tree.map(([g]) => g);
  const tops = new Set(tree.flatMap(([, its]) => its.map(([k]) => k)));
  // every page that can move: a top-level page with no options, or an option whose key is not its parent's own page
  // an option that is its parent's own page (Portfolio Manager under Your Portfolio Manager) moves under the id "self:<key>"
  const kidId = (parent, c) => (c === parent ? `self:${c}` : c);
  const movable = new Set();
  for (const [, its] of tree) for (const [k, , , kids] of its) {
    if (!(kids && kids.length) && k !== "heatmap") movable.add(k);
    for (const [c] of kids || []) if (k !== "heatmap" && (c === k || !tops.has(c))) movable.add(kidId(k, c));
  }
  let moves = Object.entries(p.kidMove || {}).filter(([k, t]) => movable.has(k) && (typeof t === "string") && (t.startsWith("@") ? groupsAll.includes(t.slice(1)) && !k.startsWith("self:") : tops.has(t) && t !== "heatmap" && t !== k));
  const receiving = new Set(moves.filter(([, t]) => !t.startsWith("@")).map(([, t]) => t));
  moves = moves.filter(([k]) => !receiving.has(k));               // a dropdown that receives pages is not itself moved
  const movedKeys = new Set(moves.map(([k]) => k));
  moves = moves.filter(([, t]) => t.startsWith("@") || !movedKeys.has(t));
  const moved = new Map(moves);
  const groupOf = (k, g0) => { const pl = place[k]; if (groupsAll.includes(pl)) return pl; const m = moved.get(k); return m && m.startsWith("@") ? m.slice(1) : g0; };
  const topList = new Map(groupsAll.map((g) => [g, []]));
  const extra = new Map(); // parent -> pages moved into it
  const addKid = (parent, it) => extra.set(parent, [...(extra.get(parent) || []), it]);
  for (const [g0, its] of tree) for (const it of its) {
    const [k, ic, l, kids] = it;
    const t = moved.get(k);
    if (t && !t.startsWith("@")) { addKid(t, [k, ic, l, null]); continue; }
    const own = kids ? kids.filter(([c]) => !moved.has(kidId(k, c))) : kids;
    for (const kd of kids || []) {
      const id = kidId(k, kd[0]), tk = moved.get(id);
      if (!tk) continue;
      if (tk.startsWith("@")) topList.get(groupsAll.includes(place[id]) ? place[id] : tk.slice(1)).push([kd[0], kd[1], kd[2], null]);
      else addKid(tk, kd);
    }
    topList.get(groupOf(k, g0)).push([k, ic, l, own]);
  }
  return ordered(groupsAll, p.groups).map((g) => {
    const items = topList.get(g);
    const order = ordered(items.map(([k]) => k), p.items?.[g]);
    const out = order.map((k) => items.find(([x]) => x === k))
      .filter(([k]) => keepHidden || !hidden.has(k))
      .map(([k, ic, l, kids]) => {
        const all = [...(kids || []), ...(extra.get(k) || [])];
        if (!all.length) return [k, ic, l, kids];
        return [k, ic, l, ordered(all.map(([c]) => c), p.kids?.[k]).map((c) => all.find(([x]) => x === c)).filter(([c]) => keepHidden || !hidden.has(c))];
      });
    return [g, out];
  });
}
export const moveIn = (list, i, dir) => { const j = i + dir; if (j < 0 || j >= list.length) return list; const o = [...list]; [o[i], o[j]] = [o[j], o[i]]; return o; };
/** Move `key` to just before `before` (drag and drop in the left menu). */
export const moveBefore = (list, key, before) => {
  if (key === before) return list;
  const rest = list.filter((k) => k !== key);
  const i = rest.indexOf(before);
  rest.splice(i < 0 ? rest.length : i, 0, key);
  return rest;
};
/** Move an item into another section, just before `before` (or to its end). */
export const moveToGroup = (prefs, allBySection, key, toGroup, before) => {
  const p = { ...EMPTY_MENU_PREFS, ...prefs };
  const target = (allBySection[toGroup] || []).filter((k) => k !== key);
  const i = before ? target.indexOf(before) : -1;
  target.splice(i < 0 ? target.length : i, 0, key);
  return { ...p, place: { ...(p.place || {}), [key]: toGroup }, items: { ...(p.items || {}), [toGroup]: target } };
};
/**
 * Drag a page to a new place in the menu: into a dropdown (target {parent}) just before `before` (or at its end), or to the top
 * level of a section (target {group}). `tree` is the menu as it is now (applyMenuPrefs with keepHidden).
 */
export const moveLeaf = (prefs, tree, id, target, before) => {
  const key = id.startsWith("self:") ? id.slice(5) : id;
  const p = { ...EMPTY_MENU_PREFS, ...prefs };
  const all = tree.flatMap(([, its]) => its);
  const place = { ...(p.place || {}) };
  delete place[id];
  const insert = (keys) => { const rest = keys.filter((k) => k !== key); const i = before ? rest.indexOf(before) : -1; rest.splice(i < 0 ? rest.length : i, 0, key); return rest; };
  if (target.parent) {
    const keys = (all.find(([k]) => k === target.parent)?.[3] || []).map(([k]) => k);
    return { ...p, place, kidMove: { ...(p.kidMove || {}), [id]: target.parent }, kids: { ...(p.kids || {}), [target.parent]: insert(keys) } };
  }
  const keys = (tree.find(([g]) => g === target.group)?.[1] || []).map(([k]) => k);
  return { ...p, place, kidMove: { ...(p.kidMove || {}), [id]: `@${target.group}` }, items: { ...(p.items || {}), [target.group]: insert(keys) } };
};
/** Hide or bring back one menu key (top-level item or a dropdown option). */
export const toggleHidden = (prefs, key, hide) => {
  const h = new Set(prefs?.hidden || []);
  if (hide) h.add(key); else h.delete(key);
  return { ...EMPTY_MENU_PREFS, ...prefs, hidden: [...h] };
};
