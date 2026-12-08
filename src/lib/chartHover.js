// Line names and level labels are NOT printed on the price axis (owner 2026-12-08: "hide them, show them when we
// hover over that line"). Every chart registers its secondary lines and price levels here; on crosshair move the one
// nearest the pointer (within a few pixels, in the pane under the pointer) is shown next to the cursor.

export function newHoverRegistry() { return { series: new Map(), lines: [] }; }

/** Register a line series (its value under the cursor is compared with the pointer). */
export function hoverSeries(reg, s, name, color, pane = 0) {
  if (s && name) reg.series.set(s, { name: String(name), color, pane });
}

/** Register a horizontal level drawn with createPriceLine on series s. */
export function hoverLine(reg, s, price, title, color, pane = 0) {
  if (s && Number.isFinite(price)) reg.lines.push({ s, price, title: title || "", color, pane });
}

/** The item nearest the pointer, or null. Coordinates returned are relative to `box` (the chart's container). */
export function hoverPick(chart, p, reg, box, maxDist = 8) {
  if (!p?.point || !reg) return null;
  const pane = p.paneIndex ?? 0;
  let best = null, bd = maxDist;
  if (p.time != null) {
    for (const [s, info] of reg.series) {
      if ((info.pane || 0) !== pane) continue;
      const d = p.seriesData?.get(s);
      const v = d?.value ?? d?.close;
      if (v == null) continue;
      let y = null;
      try { y = s.priceToCoordinate(v); } catch { /* removed */ }
      if (y == null) continue;
      const dist = Math.abs(y - p.point.y);
      if (dist < bd) { bd = dist; best = { name: info.name, color: info.color, v, y }; }
    }
  }
  for (const l of reg.lines) {
    if ((l.pane || 0) !== pane) continue;
    let y = null;
    try { y = l.s.priceToCoordinate(l.price); } catch { /* removed */ }
    if (y == null) continue;
    const dist = Math.abs(y - p.point.y);
    if (dist < bd) { bd = dist; best = { name: l.title, color: l.color, v: l.price, y }; }
  }
  if (!best) return null;
  // the point is relative to its pane: add the pane's offset inside the chart box
  let top = 0;
  try {
    const el = chart.panes()[pane]?.getHTMLElement?.();
    if (el && box) top = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
  } catch { /* older api */ }
  return { ...best, x: p.point.x, y: best.y + top };
}

export const fmtHover = (v) => (v == null || !Number.isFinite(+v) ? "" : Number(v).toFixed(Math.abs(v) < 10 ? 3 : 2));
