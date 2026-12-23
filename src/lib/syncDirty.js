// Changes that have not reached the account yet. A save goes to the server 0.8 s later; when the page is closed before that, the network is down
// or the server is restarting, the change stays in this browser only, and the next start used to replace it with the older server copy.
// So every change is marked until the server has it, with the server copy it started from, and the next start merges it in (server/lib/merge3.mjs).
const FLAG = "gq.sync.dirty", BASE = "gq.sync.base.";
const read = (k) => { try { const v = localStorage.getItem(k); return v == null ? undefined : JSON.parse(v); } catch { return undefined; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const drop = (k) => { try { localStorage.removeItem(k); } catch { /* blocked */ } };
export const dirtyKeys = () => Object.keys(read(FLAG) || {});
export const isDirty = (key) => !!(read(FLAG) || {})[key];
export const dirtyBase = (key) => read(BASE + key);
export function markDirty(key, base) {
  const f = read(FLAG) || {};
  if (f[key]) return; // the first unsent change keeps the copy it started from
  if (base === undefined || !write(BASE + key, base)) drop(BASE + key); // no room for the base: the merge then keeps everything from both sides
  write(FLAG, { ...f, [key]: 1 });
}
export function clearDirty(key) {
  const f = read(FLAG) || {};
  if (f[key]) { delete f[key]; write(FLAG, f); }
  drop(BASE + key);
}
export function clearAllDirty() { for (const k of dirtyKeys()) drop(BASE + k); drop(FLAG); }
