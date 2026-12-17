// Pure line bookkeeping for the live price (no browser imports, so it can be tested). 0 = solid, 1 = dotted (lightweight-charts LineStyle).
/** Create / update / remove the two lines on `series`. holder = a ref object kept by the chart ({ series, lines }). Safe to call every render. */
export function syncLiveLines(holder, series, live, colors = {}) {
  if (holder.series !== series) { holder.series = series; holder.lines = {}; } // the chart was rebuilt: the old lines went with the old series
  const lines = holder.lines || (holder.lines = {});
  const want = [];
  if (series && live) {
    const up = live.prevClose == null || live.price >= live.prevClose;
    want.push(["live", { price: live.price, color: up ? colors.up || "#16a34a" : colors.down || "#dc2626", lineWidth: 2, lineStyle: 0, axisLabelVisible: true, title: live.live ? "Live" : "Delayed" }]);
    if (live.prevClose != null) want.push(["prev", { price: live.prevClose, color: "#9ca3af", lineWidth: 1, lineStyle: 1, axisLabelVisible: true, title: "Prev close" }]);
  }
  for (const k of Object.keys(lines)) if (!want.some(([w]) => w === k)) { try { series?.removePriceLine(lines[k]); } catch { /* gone */ } delete lines[k]; }
  for (const [k, o] of want) {
    if (lines[k]) { try { lines[k].applyOptions(o); } catch { /* gone */ } }
    else { try { lines[k] = series.createPriceLine(o); } catch { /* series removed */ } }
  }
}
