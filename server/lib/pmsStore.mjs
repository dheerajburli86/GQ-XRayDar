// Storage for the PMS backend: one interface, two implementations. The memory store enforces the same unique and immutable rules as the
// database, so the service tests exercise the real constraints; the pg store uses real transactions and the migration's triggers.
import crypto from "node:crypto";
import { TABLES, colsOf, tableName } from "../../engine/pmsbe/schema.js";

export const uid = () => crypto.randomUUID();
const uniqueErr = (t, cols) => Object.assign(new Error(`duplicate key on ${t} (${cols.join(", ")})`), { code: "23505", table: t });
const immutableErr = (t) => Object.assign(new Error(`${t} is immutable`), { code: "55000", table: t });

export function memoryStore() {
  let data = Object.fromEntries(Object.keys(TABLES).map((t) => [t, new Map()]));
  const clone = (x) => structuredClone(x);
  const api = (d) => ({
    async insert(t, row) {
      const def = TABLES[t]; if (!def) throw new Error(`unknown table ${t}`);
      const r = { id: row.id || uid(), ...clone(row), created_at: new Date().toISOString() }; if (def.mutable) r.updated_at = r.created_at;
      for (const u of def.unique) { const k = u.map((c) => r[c]); if (k.every((v) => v != null)) for (const x of d[t].values()) if (u.every((c, i) => x[c] === k[i])) throw uniqueErr(t, u); }
      d[t].set(r.id, r); return clone(r);
    },
    async get(t, id) { const r = d[t].get(id); return r ? clone(r) : null; },
    async find(t, where = {}, { order = null, limit = null } = {}) {
      let rows = [...d[t].values()].filter((r) => Object.entries(where).every(([k, v]) => (v === null ? r[k] == null : r[k] === v)));
      if (order) { const [c, dir] = order.split(" "); rows.sort((a, b) => (a[c] === b[c] ? 0 : a[c] < b[c] ? -1 : 1) * (dir === "desc" ? -1 : 1)); }
      if (limit) rows = rows.slice(0, limit); return rows.map(clone);
    },
    async update(t, id, patch) {
      const def = TABLES[t], r = d[t].get(id); if (!r) throw new Error(`${t} ${id} not found`); if (!def.mutable) throw immutableErr(t);
      const n = { ...r, ...clone(patch), updated_at: new Date().toISOString() };
      for (const u of def.unique) { const k = u.map((c) => n[c]); if (k.every((v) => v != null)) for (const x of d[t].values()) if (x.id !== id && u.every((c, i) => x[c] === k[i])) throw uniqueErr(t, u); }
      d[t].set(id, n); return clone(n);
    },
    async remove(t) { throw immutableErr(t); },
  });
  return {
    kind: "memory", ...api(data),
    async tx(fn) { const snap = Object.fromEntries(Object.entries(data).map(([t, m]) => [t, new Map([...m].map(([k, v]) => [k, structuredClone(v)]))])); try { return await fn(api(data)); } catch (e) { data = snap; Object.assign(this, api(data)); throw e; } },
  };
}

export function pgStore(pool, pg) {
  const types = pg ? { getTypeParser: (oid, fmt) => (oid === 1082 ? (v) => v : pg.types.getTypeParser(oid, fmt)) } : undefined;
  const fix = (r) => { if (!r) return r; for (const k of Object.keys(r)) if (r[k] instanceof Date) r[k] = r[k].toISOString(); return r; };
  const api = (q) => ({
    async insert(t, row) {
      const cols = colsOf(t), r = { id: row.id || uid(), ...row }, names = [], vals = [];
      for (const c of cols) if (r[c.name] !== undefined) { names.push(c.name); vals.push(c.type === "j" && r[c.name] != null ? JSON.stringify(r[c.name]) : r[c.name]); }
      const { rows } = await q({ text: `insert into ${tableName(t)} (${names.join(",")}) values (${names.map((_, i) => `$${i + 1}`).join(",")}) returning *`, values: vals, types });
      return fix(rows[0]);
    },
    async get(t, id) { const { rows } = await q({ text: `select * from ${tableName(t)} where id = $1`, values: [id], types }); return fix(rows[0]) || null; },
    async find(t, where = {}, { order = null, limit = null } = {}) {
      const ks = Object.keys(where), vals = []; const cl = ks.map((k) => (where[k] === null ? `${k} is null` : (vals.push(where[k]), `${k} = $${vals.length}`)));
      const ob = order ? ` order by ${order.split(" ")[0].replace(/[^a-z_]/g, "")} ${order.endsWith("desc") ? "desc" : "asc"}` : "";
      const { rows } = await q({ text: `select * from ${tableName(t)}${cl.length ? ` where ${cl.join(" and ")}` : ""}${ob}${limit ? ` limit ${Number(limit)}` : ""}`, values: vals, types });
      return rows.map(fix);
    },
    async update(t, id, patch) {
      const cols = colsOf(t), sets = [], vals = [];
      for (const c of cols) if (patch[c.name] !== undefined && c.name !== "id") { vals.push(c.type === "j" && patch[c.name] != null ? JSON.stringify(patch[c.name]) : patch[c.name]); sets.push(`${c.name} = $${vals.length}`); }
      vals.push(id); sets.push("updated_at = now()");
      const { rows } = await q({ text: `update ${tableName(t)} set ${sets.join(",")} where id = $${vals.length} returning *`, values: vals, types });
      return fix(rows[0]);
    },
  });
  return {
    kind: "pg", ...api((s) => pool.query(s)),
    async tx(fn) {
      const c = await pool.connect();
      try { await c.query("begin"); const out = await fn(api((s) => c.query(s))); await c.query("commit"); return out; }
      catch (e) { try { await c.query("rollback"); } catch { /* connection already gone */ } throw e; } finally { c.release(); }
    },
  };
}
