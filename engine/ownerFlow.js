// What foreign investors did in each sector between two quarter ends, from the companies' own shareholding filings. An estimate: the change in the share
// they hold times the company's value at the later date. A rights issue or a merger moves the share without a trade, and trades inside the quarter are not seen.
const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
/** rows: [{ id, d, fpi, mf, ins, dom, promoter }]; caps: Map(id -> Map(d -> company value)); sec: Map(id -> { sector, name, symbol }) */
export function sectorFlows(rows, caps, secs, from, to, field = "sector") {
  const at = new Map(); for (const r of rows) { if (r.d !== from && r.d !== to) continue; let o = at.get(r.id); if (!o) at.set(r.id, (o = {})); o[r.d] = r; }
  const S = new Map(), list = [];
  for (const [id, o] of at) {
    const s = secs.get(id), a = o[from], b = o[to], c0 = caps.get(id)?.get(from), c1 = caps.get(id)?.get(to); if (!s || !a || !b || !(c0 > 0) || !(c1 > 0)) continue;
    // the promoter's share jumping with everybody else's falling is a deal, a merger or a new class of shares, not a quarter's trading
    if (Math.abs((b.promoter ?? 0) - (a.promoter ?? 0)) > 20) continue;
    const k = s[field] || "Other", x = S.get(k) || { sector: k, n: 0, cap0: 0, cap1: 0, fpi0: 0, fpi1: 0, flow: 0, domFlow: 0, mfFlow: 0, up: 0, down: 0 }, f = ((b.fpi - a.fpi) / 100) * c1;
    x.n++; add(x, "cap0", c0); add(x, "cap1", c1); add(x, "fpi0", (a.fpi / 100) * c0); add(x, "fpi1", (b.fpi / 100) * c1); add(x, "flow", f); add(x, "domFlow", ((b.dom - a.dom) / 100) * c1); add(x, "mfFlow", ((b.mf - a.mf) / 100) * c1); if (b.fpi - a.fpi > 0.1) x.up++; if (b.fpi - a.fpi < -0.1) x.down++; S.set(k, x);
    list.push({ id, symbol: s.symbol, name: s.name, sector: k, fpi0: a.fpi, fpi1: b.fpi, change: b.fpi - a.fpi, flow: f, cap: c1 });
  }
  const out = [...S.values()].map((x) => ({ ...x, share0: (x.fpi0 / x.cap0) * 100, share1: (x.fpi1 / x.cap1) * 100 })).sort((a, b) => b.flow - a.flow), t = out.reduce((s, x) => s + x.fpi1, 0);
  return { sectors: out.map((x) => ({ ...x, ofAll: t ? (x.fpi1 / t) * 100 : null })), companies: list, total: { n: list.length, fpi: t, flow: out.reduce((s, x) => s + x.flow, 0), dom: out.reduce((s, x) => s + x.domFlow, 0) } };
}
