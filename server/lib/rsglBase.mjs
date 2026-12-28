// Shankar Sir's weekly history files (6.1 Global, 6.2 US, 6.3 India LOCOM) as the fixed past of RS GloLoc. The nightly run rewrites its own weekly
// history (repairs, new industry mapping), so the strategy's past would keep moving away from the back-test he signed off. His weeks stay as he sent
// them; our own weeks follow after his last one. Uploaded on the page by an in-house admin, never kept in the repository.
import { unzipEntries } from "./zip.mjs";
import { HttpError } from "./http.mjs";

const HEAD = ["date", "market", "level", "group", "band", "stocks", "ret_1w", "pctile_6m", "pctile_1y"];
const keyOf = (market, level) => (/^global/i.test(market) ? `G|${level}` : `C:${market}|${level}`);
function* lines(text) {
  for (const l of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!l) continue;
    if (!l.includes('"')) { yield l.split(","); continue; }
    const o = []; let c = "", q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { o.push(c); c = ""; } else c += ch; }
    o.push(c); yield o;
  }
}
/** One CSV -> {scope: {dates, groups: {name: {w, p6m, p1y, label, n}}}} */
export function parseBase(text) {
  const it = lines(text), head = it.next().value || [], at = Object.fromEntries(HEAD.map((k) => [k, head.indexOf(k)])), miss = HEAD.filter((k) => at[k] < 0);
  if (miss.length) throw new HttpError(400, `this is not a weekly history file: no column ${miss.join(", ")}`);
  const by = new Map(); let bad = 0;
  for (const r of it) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r[at.date]) || !r[at.group]) { bad++; continue; }
    const k = keyOf(r[at.market], r[at.level]); if (!by.has(k)) by.set(k, []); by.get(k).push(r);
  }
  const num = (v) => (v === "" || v == null || !Number.isFinite(+v) ? null : +v), out = {};
  for (const [k, rows] of by) {
    const dates = [...new Set(rows.map((r) => r[at.date]))].sort(), ix = new Map(dates.map((d, i) => [d, i])), groups = {}, blank = () => new Array(dates.length).fill(null);
    for (const r of rows) {
      const g = groups[r[at.group]] ??= { w: blank(), p6m: blank(), p1y: blank(), label: blank(), n: new Array(dates.length).fill(0) }, i = ix.get(r[at.date]);
      g.w[i] = num(r[at.ret_1w]); g.p6m[i] = num(r[at.pctile_6m]); g.p1y[i] = num(r[at.pctile_1y]); g.label[i] = r[at.band] || null; g.n[i] = num(r[at.stocks]) || 1;
    }
    out[k] = { dates, groups };
  }
  return { scopes: out, bad };
}
/** The base, then the live weeks after its last one. */
export function joinWeeks(base, live) {
  if (!base) return live;
  const last = base.dates.at(-1), from = live ? live.dates.findIndex((d) => d > last) : -1;
  if (from < 0) return base;
  const dates = [...base.dates, ...live.dates.slice(from)], groups = {}, B = base.dates.length, L = live.dates.length - from;
  for (const name of new Set([...Object.keys(base.groups), ...Object.keys(live.groups)])) {
    const b = base.groups[name], l = live.groups[name];
    groups[name] = Object.fromEntries(["w", "p6m", "p1y", "label", "n"].map((k) => { const none = k === "n" ? 0 : null; return [k, [...(b ? b[k] : new Array(B).fill(none)), ...(l?.[k] ? l[k].slice(from) : new Array(L).fill(none))]]; }));
  }
  return { dates, groups };
}
export function createRsglBase({ pool, live }) {
  const row = async (scope) => (await pool.query("select data, loaded_at::text at from tas_rsgl_base where scope_key = $1", [scope]).catch(() => ({ rows: [] }))).rows[0] || null;
  return {
    async history(scope) { const [b, l] = await Promise.all([row(scope), live(scope)]); return joinWeeks(b?.data, l); },
    async stamp(scope) { return (await pool.query("select loaded_at::text at from tas_rsgl_base where scope_key = $1", [scope]).catch(() => ({ rows: [] }))).rows[0]?.at || ""; },
    async load(buf, userId) {
      const files = buf.subarray(0, 2).toString() === "PK" ? unzipEntries(buf).filter((f) => /\.csv$/i.test(f.name)).map((f) => (f.data || f.buf || f.body).toString("utf8")) : [buf.toString("utf8")];
      if (!files.length) throw new HttpError(400, "there is no CSV file in it");
      const all = {}; let bad = 0; for (const t of files) { const p = parseBase(t); Object.assign(all, p.scopes); bad += p.bad; }
      const done = [];
      for (const [scope, data] of Object.entries(all)) {
        if (data.dates.length < 500) throw new HttpError(400, `${scope}: only ${data.dates.length} weeks; the full history since 2010 is needed`);
        done.push({ scope, groups: Object.keys(data.groups).length, weeks: data.dates.length, from: data.dates[0], to: data.dates.at(-1) });
      }
      for (const [scope, data] of Object.entries(all)) await pool.query(`insert into tas_rsgl_base (scope_key, data, to_date, loaded_by, loaded_at) values ($1, $2, $3, $4, now())
        on conflict (scope_key) do update set data = excluded.data, to_date = excluded.to_date, loaded_by = excluded.loaded_by, loaded_at = now()`, [scope, JSON.stringify(data), data.dates.at(-1), userId]);
      return { loaded: done, skipped_lines: bad };
    },
  };
}
