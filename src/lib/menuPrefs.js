// The person's own left menu (Settings → Left menu): order of the sections, order of the items inside each section,
// and items they have hidden. Saved as `menu.prefs` ({groups: [..], items: {group: [keys]}, hidden: [keys]}).
// Anything new in the app's menu that the saved order does not know is added at the end, so no migration is needed.
// kids: {parentKey: [child keys]} = the order of the options inside a dropdown (Dec 2026, dragged in the menu itself).
export const EMPTY_MENU_PREFS = { groups: [], items: {}, hidden: [], kids: {} };

const ordered = (keys, saved) => {
  const s = (Array.isArray(saved) ? saved : []).filter((k) => keys.includes(k));
  return [...new Set(s), ...keys.filter((k) => !s.includes(k))];
};

/** tree: [[group, [[key, icon, label, kids], ...]], ...] -> the same shape in the person's order, hidden items removed (unless keepHidden). */
export function applyMenuPrefs(tree, prefs, { keepHidden = false } = {}) {
  const p = prefs || EMPTY_MENU_PREFS;
  const hidden = new Set(p.hidden || []);
  const byName = new Map(tree.map(([g, items]) => [g, items]));
  return ordered(tree.map(([g]) => g), p.groups).map((g) => {
    const items = byName.get(g);
    const order = ordered(items.map(([k]) => k), p.items?.[g]);
    const out = order.map((k) => items.find(([x]) => x === k))
      .filter(([k]) => keepHidden || !hidden.has(k))
      .map(([k, ic, l, kids]) => [k, ic, l, kids ? ordered(kids.map(([c]) => c), p.kids?.[k]).map((c) => kids.find(([x]) => x === c)).filter(([c]) => keepHidden || !hidden.has(c)) : kids]);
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
/** Hide or bring back one menu key (top-level item or a dropdown option). */
export const toggleHidden = (prefs, key, hide) => {
  const h = new Set(prefs?.hidden || []);
  if (hide) h.add(key); else h.delete(key);
  return { ...EMPTY_MENU_PREFS, ...prefs, hidden: [...h] };
};
