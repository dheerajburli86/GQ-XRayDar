// Tiny IndexedDB key/value cache. Two stores:
//   kv   the startup bundle (in pieces, replaced on every new engine run)
//   run  per-run results that are expensive to refetch (index series, breadth...),
//        keyed "<runId>|<what>"; entries of older runs are purged at startup.
// Every call fails soft: a blocked or full store just means "no cache".
const DB = "tas-cache", STORE = "kv", RUN = "run";
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") return rej(new Error("no indexedDB"));
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => { for (const s of [STORE, RUN]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; res(r.result); };
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error("blocked"));
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
const req = (q) => new Promise((res) => { q.onsuccess = () => res(q.result ?? null); q.onerror = () => res(null); });
const done = (t) => new Promise((res) => { t.oncomplete = () => res(); t.onerror = () => res(); t.onabort = () => res(); });

// The startup bundle is kept in pieces, read and written one after another: a single 160 MB entry froze the page while the
// browser unpacked it. Pieces: "head" {key, parts}, then one entry per part.
const PIECE = 4000;
/** { key, value } of the one stored bundle, whatever run it belongs to, or null. want(key) = false reads nothing more. */
export async function idbLatest(want = () => true) {
  try {
    const db = await open(), get = (k) => req(db.transaction(STORE).objectStore(STORE).get(k));
    const head = await get("head"); if (!head?.key || !want(head.key)) return null;
    const value = {};
    for (const [name, n] of head.parts) {
      if (n == null) { value[name] = await get(name); if (value[name] == null) return null; continue; }
      const list = []; for (let i = 0; i < n; i++) { const p = await get(`${name}:${i}`); if (!p) return null; for (const x of p) list.push(x); }
      value[name] = list;
    }
    return { key: head.key, value };
  } catch { return null; }
}
export async function idbSet(key, value) {
  try {
    const db = await open(), put = (pairs, clear) => { const t = db.transaction(STORE, "readwrite"), st = t.objectStore(STORE); if (clear) st.clear(); for (const [k, v] of pairs) st.put(v, k); return done(t); };
    const parts = Object.entries(value).map(([name, v]) => [name, Array.isArray(v) ? Math.ceil(v.length / PIECE) : null]);
    await put([], true);
    for (const [name, n] of parts) { if (n == null) await put([[name, value[name]]]); else for (let i = 0; i < n; i++) await put([[`${name}:${i}`, value[name].slice(i * PIECE, (i + 1) * PIECE)]]); await new Promise((r) => setTimeout(r, 30)); }
    await put([["head", { key, parts }]]); // last: a half-written bundle has no head and is never read
  } catch { /* cache is optional */ }
}
export async function runGet(key) {
  try { const db = await open(); return await req(db.transaction(RUN).objectStore(RUN).get(key)); } catch { return null; }
}
export async function runSet(key, value) {
  try { const db = await open(); const t = db.transaction(RUN, "readwrite"); t.objectStore(RUN).put(value, key); await done(t); } catch { /* cache is optional */ }
}
/** Drop every per-run entry that does not belong to `prefix` (the current run). */
export async function runPurge(prefix) {
  try {
    const db = await open(); const t = db.transaction(RUN, "readwrite"); const st = t.objectStore(RUN);
    const keys = await req(st.getAllKeys());
    for (const k of keys || []) if (!String(k).startsWith(prefix)) st.delete(k);
    await done(t);
  } catch { /* cache is optional */ }
}
