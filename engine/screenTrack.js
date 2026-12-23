// Forward tracking of a screen: the stocks that matched on the day tracking began, and what each did since. The list never changes afterwards,
// so losers stay in. bars = {time, close} with prices already adjusted for splits; the start price is the last close on or before the start day.
const at = (b, d) => { let r = -1; for (let i = b.time.length - 1; i >= 0; i--) if (b.time[i] <= d) { r = i; break; } return r; };
export function trackScreen(tracked, barsOf, benchOf = () => null) {
  const rows = tracked.ids.map((id) => {
    const b = barsOf(id); if (!b?.close?.length) return { id, ret: null };
    const s = at(b, tracked.start); if (s < 0) return { id, ret: null };
    const after = b.close.slice(s), lo = Math.min(...after), last = b.close.length - 1, k = benchOf(id), ks = k?.close?.length ? at(k, tracked.start) : -1;
    const ret = 100 * (b.close[last] / b.close[s] - 1), bench = ks >= 0 ? 100 * (k.close[k.close.length - 1] / k.close[ks] - 1) : null;
    return { id, start: b.time[s], from: b.close[s], to: b.close[last], asOf: b.time[last], ret, worst: 100 * (lo / b.close[s] - 1), bench, diff: bench == null ? null : ret - bench };
  });
  const v = rows.filter((r) => r.ret != null), s = v.map((r) => r.ret).sort((a, b) => a - b), n = s.length, avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return { rows, n, average: avg(s), median: n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null, up: n ? 100 * s.filter((x) => x > 0).length / n : null, bench: avg(v.filter((r) => r.bench != null).map((r) => r.bench)), asOf: v.reduce((m, r) => (r.asOf > m ? r.asOf : m), "") };
}
