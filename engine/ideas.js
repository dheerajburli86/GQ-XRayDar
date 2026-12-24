// Companies whose promoter holding rose by at least half a point from the quarter before. rows: [{symbol, name, instrument_id, d, promoter}]. Pure.
export function promoterBuys(rows, min = 0.5) {
  const by = new Map();
  for (const r of rows || []) if (r.promoter != null) (by.get(r.symbol) || by.set(r.symbol, []).get(r.symbol)).push(r);
  const out = [];
  for (const [symbol, l] of by) {
    l.sort((a, b) => (a.d < b.d ? -1 : 1));
    const now = l.at(-1), was = l.at(-2);
    if (!was || (Date.parse(now.d) - Date.parse(was.d)) / 864e5 > 100) continue; // only the quarter before
    const change = Math.round((now.promoter - was.promoter) * 100) / 100;
    if (change >= min) out.push({ symbol, name: now.name, instrument_id: now.instrument_id, d: now.d, was: was.promoter, now: now.promoter, change });
  }
  return out;
}
