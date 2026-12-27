// Who was in an index on a past date. Changes come from a public table (added, removed, date) and are undone one by one from today's list.
const ent = { amp: "&", nbsp: " ", quot: '"', apos: "'", ndash: "-", mdash: "-", lt: "<", gt: ">" };
export const cellText = (h) => String(h || "").replace(/<sup[\s\S]*?<\/sup>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&([a-z]+);/g, (m, n) => ent[n] ?? m).replace(/\s+/g, " ").trim();
/** A table's HTML -> rows of cell texts; a cell that spans rows or columns is repeated in each. */
export function tableGrid(html) {
  const rows = [], hold = [];
  for (const tr of String(html).match(/<tr[\s\S]*?<\/tr>/g) || []) {
    const row = []; let c = 0; const fill = () => { while (hold[c]?.left > 0) { row[c] = hold[c].t; hold[c].left--; c++; } };
    for (const m of tr.matchAll(/<t[hd]([^>]*)>([\s\S]*?)(?=<t[hd][\s>]|<\/tr>)/g)) { fill(); const t = cellText(m[2]), rs = +(/rowspan="?(\d+)/.exec(m[1])?.[1] || 1), cs = +(/colspan="?(\d+)/.exec(m[1])?.[1] || 1); for (let i = 0; i < cs; i++) { row[c] = t; hold[c] = { t, left: rs - 1 }; c++; } }
    fill(); rows.push(row.map((x) => x ?? ""));
  }
  return rows;
}
export const tablesOf = (html) => (String(html).match(/<table[^>]*class="[^"]*wikitable[^"]*"[\s\S]*?<\/table>/g) || []).map(tableGrid);
const iso = (s) => { const t = Date.parse(`${String(s).replace(/\(.*?\)/g, "").trim()} UTC`); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; };
/** Tables of a page -> { members: [{ symbol, name }], changes: [{ d, added, addedName, removed, removedName, reason }] } */
export function readIndexPage(html) {
  let members = [], changes = [];
  for (const g of tablesOf(html)) {
    const h = g.findIndex((r) => r.some((x) => /^(symbol|ticker)$/i.test(x)) || r.some((x) => /constituent excluded/i.test(x))); if (h < 0) continue; const H = g[h].map((x) => x.toLowerCase()), H0 = (g[h - 1] || []).map((x) => x.toLowerCase());
    if (H.some((x) => /constituent excluded/.test(x))) { const o = H.findIndex((x) => /excluded/.test(x)), i = H.findIndex((x) => /included/.test(x)), dt = H.findIndex((x) => /date/.test(x)), re = H.findIndex((x) => /reason/.test(x)); for (const r of g.slice(h + 1)) { const d = iso(r[dt]); if (d && (r[o] || r[i])) changes.push({ d, added: "", addedName: r[i] || "", removed: "", removedName: r[o] || "", reason: r[re] || "" }); } }
    else if (H0.some((x) => x === "added")) { const a = H0.indexOf("added"), z = H0.indexOf("removed"), re = H0.findIndex((x) => /reason/.test(x)); for (const r of g.slice(h + 1)) { const d = iso(r[0]); if (d) changes.push({ d, added: r[a] || "", addedName: r[a + 1] || "", removed: r[z] || "", removedName: r[z + 1] || "", reason: r[re] || "" }); } }
    else if (!members.length) { const s = H.findIndex((x) => /^(symbol|ticker)$/.test(x)), n = H.findIndex((x) => /^(security|company name|company)$/.test(x)); if (n >= 0) members = g.slice(h + 1).filter((r) => r[s] && r[n]).map((r) => ({ symbol: r[s], name: r[n] })); }
  }
  return { members, changes: changes.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)) };
}
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** 15-Apr-02, 30-OCT-2019, 2024-05-01 or a date cell -> 2002-04-15 */
export function exchangeDate(v) {
  if (v instanceof Date) return Number.isFinite(+v) ? v.toISOString().slice(0, 10) : null; const s = String(v ?? "").trim(), iso1 = /^(\d{4}-\d\d-\d\d)/.exec(s); if (iso1) return iso1[1];
  const m = /^(\d{1,2})[-/ ]([A-Za-z]{3})[a-z]*[-/ ](\d{4}|\d\d)$/.exec(s); if (!m) return null; const mo = MON.indexOf(m[2].toLowerCase()), y = m[3].length === 4 ? +m[3] : +m[3] > 60 ? 1900 + +m[3] : 2000 + +m[3]; return mo < 0 ? null : new Date(Date.UTC(y, mo, +m[1])).toISOString().slice(0, 10);
}
/** NSE's list of delisted companies (rows of cells, heading first) */
export function delistedRows(rows) {
  const h = rows.findIndex((r) => r.some((x) => /^symbol$/i.test(String(x ?? "").trim()))); if (h < 0) return []; const H = Array.from(rows[h], (x) => String(x ?? "").toLowerCase()), c = (re) => H.findIndex((x) => re.test(x)), s = c(/^\s*symbol/), n = c(/company|name/), d = c(/date/), k = c(/type|reason/);
  return rows.slice(h + 1).map((r) => ({ symbol: String(r[s] ?? "").trim(), name: String(r[n] ?? "").trim(), d: exchangeDate(r[d]), kind: String(r[k] ?? "").replace(/\s+/g, " ").trim() })).filter((r) => r.symbol && r.d);
}
const key = (s) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/\b(limited|ltd|inc|corp|corporation|company|co|plc|the|group|holdings?)\b/g, "").replace(/[^a-z0-9]/g, "");
/** The list as it stood at the close of `date`. missed = changes that could not be undone because the added company was not found on the list. */
export function membersOn(members, changes, date) {
  const list = members.map((m) => ({ ...m })), missed = []; let undone = 0;
  const at = (sym, name) => list.findIndex((m) => (sym && m.symbol === sym) || (name && key(m.name) === key(name)));
  for (const c of changes) {
    if (c.d <= date) break; undone++;
    if (c.added || c.addedName) { const i = at(c.added, c.addedName); if (i >= 0) list.splice(i, 1); else missed.push(c); }
    if ((c.removed || c.removedName) && at(c.removed, c.removedName) < 0) list.push({ symbol: c.removed, name: c.removedName, leftOn: c.d });
  }
  return { list, undone, missed: missed.length, from: changes.at(-1)?.d || null };
}
