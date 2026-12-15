// Three-way merge of a synced user document (portfolios, watchlists, alert rules ...).
//
// Two browsers, a phone and a bot can all change the same document. Each one sends its whole copy, so without a
// merge the last writer silently drops what the others added (Indo MIM, 14 Dec 2026: a buy entered on 14 Dec
// replaced the 1 Dec buy because the page that saved it still held the list from before 1 Dec).
//
//   base    the copy this writer last saw on the server
//   mine    this writer's copy now
//   theirs  the server's copy now
//
// Rules: a side that did not change a value takes the other side's; arrays of objects with an `id` are merged item by
// item (added on either side = kept, removed on one side and untouched on the other = removed, changed on one side =
// that change); arrays of plain values merge as sets; objects merge key by key. When both sides changed the same
// value differently, mine wins (it is the change the person just made), except that an edit beats a delete.

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const same = (a, b) => {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const ka = Object.keys(a).filter((k) => a[k] !== undefined), kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => same(a[k], b[k]));
};
const idArray = (a) => Array.isArray(a) && a.length > 0 && a.every((x) => isObj(x) && x.id != null);
const plainArray = (a) => Array.isArray(a) && a.every((x) => x === null || typeof x !== "object");

export function merge3(base, mine, theirs) {
  if (same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  if (mine === undefined) return theirs; // deleted here, edited there: keep the edit
  if (theirs === undefined) return mine;
  const arrs = [base, mine, theirs].filter(Array.isArray);
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const b = Array.isArray(base) ? base : [];
    if (arrs.every((a) => a.length === 0 || idArray(a))) return mergeById(b, mine, theirs);
    if (arrs.every(plainArray)) return mergeSet(b, mine, theirs);
    return mine;
  }
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = merge3(b[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return mine;
}

function mergeById(base, mine, theirs) {
  const B = new Map(base.map((x) => [String(x.id), x]));
  const M = new Map(mine.map((x) => [String(x.id), x]));
  const T = new Map(theirs.map((x) => [String(x.id), x]));
  const out = [];
  const take = (id) => {
    const b = B.get(id), m = M.get(id), t = T.get(id);
    if (m && t) return merge3(b, m, t);
    if (m) return !b || !same(b, m) ? m : undefined; // removed there: keep only if changed here (or new here)
    if (t) return !b || !same(b, t) ? t : undefined;
    return undefined;
  };
  // mine's order first (what the person sees), then items only the other side has, in its order
  const seen = new Set();
  for (const x of mine) { const id = String(x.id); seen.add(id); const v = take(id); if (v !== undefined) out.push(v); }
  for (const x of theirs) { const id = String(x.id); if (seen.has(id)) continue; seen.add(id); const v = take(id); if (v !== undefined) out.push(v); }
  return out;
}

function mergeSet(base, mine, theirs) {
  const key = (x) => JSON.stringify(x);
  const B = new Set(base.map(key)), M = new Set(mine.map(key)), T = new Set(theirs.map(key));
  const out = mine.filter((x) => !(B.has(key(x)) && !T.has(key(x)))); // removed there
  for (const x of theirs) if (!B.has(key(x)) && !M.has(key(x))) out.push(x); // added there
  return out;
}
