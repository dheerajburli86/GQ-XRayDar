// Foreign portfolio investors by sector, every fortnight, as NSDL reports it: what they hold (equity) and what they bought less sold, in rupees crore. Pure.
const N = (v) => { const t = String(v ?? "").replace(/[,\s₹]/g, "").replace(/^\((.*)\)$/, "-$1"); return /^-?\d*\.?\d+$/.test(t) ? +t : null; };
function cells(l) { const o = []; let c = "", q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { o.push(c); c = ""; } else c += ch; } o.push(c); return o.map((x) => x.trim()); }
/** The CSV -> { rows: [{ d, sector, auc, net, source }], bad } ; columns are found by name */
export function parseFpiCsv(text) {
  const L = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim()), head = cells(L[0] || "").map((h) => h.toLowerCase()), at = (re) => head.findIndex((h) => re.test(h));
  const iD = at(/period|fortnight|^date/), iS = at(/^sector/), iA = at(/auc|custody/), iN = at(/net/), iU = at(/source|link|url/);
  if (iD < 0 || iS < 0 || iA < 0 || iN < 0) throw new Error("The file needs these columns: period_end, sector, equity AUC, equity net investment.");
  const by = new Map(); let bad = 0;
  for (const l of L.slice(1)) {
    const c = cells(l), d = c[iD], sector = c[iS], auc = N(c[iA]), net = N(c[iN]); if (/^(grand )?total$/i.test(sector)) continue;
    if (!/^20\d\d-(0[1-9]|1[0-2])-(15|28|29|30|31)$/.test(d) || !sector || auc == null || auc < 0 || net == null) { bad++; continue; }
    by.set(`${d}|${sector}`, { d, sector, auc, net, source: iU >= 0 && /^https:\/\/www\.fpi\.nsdl\.co\.in\//.test(c[iU]) ? c[iU] : null });
  }
  return { rows: [...by.values()].sort((a, b) => a.d.localeCompare(b.d) || a.sector.localeCompare(b.sector)), bad };
}
/** The last n fortnights up to `to`: each sector's net, holding, share and the fortnights in a row on the same side */
export function fpiPeriod(rows, { n = 1, to = null } = {}) {
  const all = [...new Set(rows.map((r) => r.d))].sort(), dates = to ? all.filter((d) => d <= to) : all, use = dates.slice(-n), last = dates.at(-1), before = dates.at(-n - 1) || null, S = new Map();
  if (!last) return null;
  for (const r of rows) { if (r.d > last) continue; let s = S.get(r.sector); if (!s) S.set(r.sector, (s = { sector: r.sector, by: new Map() })); s.by.set(r.d, r); }
  const total = [...S.values()].reduce((a, s) => a + (s.by.get(last)?.auc || 0), 0);
  const sectors = [...S.values()].filter((s) => s.by.has(last)).map((s) => {
    const net = use.reduce((a, d) => a + (s.by.get(d)?.net || 0), 0), auc = s.by.get(last).auc, a0 = before ? s.by.get(before)?.auc ?? null : null; let run = 0;
    for (const d of [...dates].reverse()) { const v = s.by.get(d)?.net; if (!v || (run && Math.sign(v) !== Math.sign(run))) break; run += Math.sign(v); }
    return { sector: s.sector, net, auc, share: total ? (100 * auc) / total : null, ofHeld: a0 > 0 ? (100 * net) / a0 : null, run };
  }).sort((a, b) => b.net - a.net);
  return { from: use[0], to: last, n: use.length, sectors, total: { net: sectors.reduce((a, s) => a + s.net, 0), auc: total } };
}
