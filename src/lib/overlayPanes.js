// One chart for everything (owner, 20 Dec 2026): every indicator that has a pane of its own (RSI, RSI of RSI, MACD, stochastic ...)
// can instead be drawn ON the price chart. Each one keeps its own invisible price scale, stretched over the whole height, so its
// SHAPE and crossings are exact and several can overlap the candles at once; its readings show on hover, as for any other line.
// Pure helpers + one hook; no maths here (the studies are computed as before).

/** margins of an overlay scale: a line uses the whole height, a histogram stays in the bottom quarter so it does not hide candles */
export function overlayScale(type) {
  return { visible: false, scaleMargins: type === "histogram" ? { top: 0.75, bottom: 0 } : { top: 0.08, bottom: 0.08 } };
}

/** panes: [{ key, title, specs: [{ type, data, options, priceLines }] }] -> series specs for the PRICE chart (TvChart `series` format). */
export function overlaySpecs(panes) {
  const out = [];
  for (const pn of panes || []) {
    const sid = `ov:${pn.key}`;
    (pn.specs || []).forEach((sp, j) => {
      if (!sp?.data?.length) return;
      const t = sp.options?.title;
      out.push({
        ...sp,
        id: `${pn.key}:${j}`,
        name: j === 0 ? pn.title : `${pn.title} · ${t || j + 1}`,
        options: { ...(sp.options || {}), priceScaleId: sid, lastValueVisible: false, priceLineVisible: false },
        scale: overlayScale(sp.type),
      });
    });
  }
  return out;
}

/** Panes split into those drawn over the candles and those in a panel of their own. A pane goes over the price when its indicator was
 *  set to "On the price chart" (pane.overlay) or when the whole-chart switch is on. */
export function splitOverlay(panes, all = false) {
  const over = [], rest = [];
  for (const p of panes || []) (all || p.overlay ? over : rest).push(p);
  return { over, rest };
}

/** const [overlay, setOverlay] = useOverlayAll();  the "everything on one chart" switch: OFF by default (Alok Sir, 21 Dec 2026: RSI and MACD
 *  belong in panels BELOW the price). Each indicator also has its own choice (New panel / Existing panel / On the price chart). */
// The whole-chart switch is gone (Alok Sir, 21 Dec 2026: RSI, MACD and the rest always sit in panels below the price). It stays
// as a hook that is always off, so a switch ticked earlier in a browser can never bring the overlapping chart back. An
// indicator goes over the price only when its own "Show in" is set to "On the price chart".
export function useOverlayAll() {
  return [false, () => {}];
}
