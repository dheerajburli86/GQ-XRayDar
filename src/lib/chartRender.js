// A picture of a chart drawn off screen (chat: "📈 Chart" in the attach menu). The same bars the app charts use, the period the
// sender chose (any of D W M ... or a typed one such as 18M / 13W), candles plus the screen's averages (MMA: 3-15 and 30-60 EMAs,
// ACC: 8/14/26/39 EMAs). Nothing is stored except the PNG the sender posts.
import { createChart, CandlestickSeries, LineSeries } from "lightweight-charts";
import { aggregate, emaStrict } from "../../engine/indicators.js";

const MMA_SHORT = [3, 5, 8, 10, 12, 15], MMA_LONG = [30, 35, 40, 45, 50, 60], ACC = [8, 14, 26, 39];

export async function renderChartPicture(bars, { tf = "D", screen = "chart", title = "", cmp = null, width = 960, height = 460, visible = 220 } = {}) {
  const agg = aggregate(bars, tf);
  const n = agg.time.length;
  if (n < 2) return null;
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;`;
  document.body.appendChild(host);
  let chart;
  try {
    chart = createChart(host, { width, height, layout: { background: { color: "#ffffff" }, textColor: "#222", attributionLogo: false, fontSize: 12 },
      grid: { vertLines: { color: "#eee" }, horzLines: { color: "#eee" } }, rightPriceScale: { borderColor: "#ccc" }, timeScale: { borderColor: "#ccc", rightOffset: 3 }, crosshair: { mode: 0 } });
    const candles = chart.addSeries(CandlestickSeries, { upColor: "#14a44d", downColor: "#dc2626", wickUpColor: "#14a44d", wickDownColor: "#dc2626", borderVisible: false });
    candles.setData(agg.time.map((t, i) => ({ time: t, open: agg.open[i], high: agg.high[i], low: agg.low[i], close: agg.close[i] })));
    const line = (periods, color) => { for (const p of periods) {
      const e = emaStrict(agg.close, p), pts = [];
      for (let i = 0; i < n; i++) if (Number.isFinite(e[i])) pts.push({ time: agg.time[i], value: e[i] });
      if (pts.length) chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(pts);
    } };
    if (cmp?.time?.length) {
      // comparison line, rebased to the main close at the first bar in view; forward-filled over days the other market was shut
      const v0 = Math.max(0, n - visible), pts = [];
      let j = 0, base = null;
      for (let i = 0; i < n; i++) {
        while (j + 1 < cmp.time.length && cmp.time[j + 1] <= agg.time[i]) j++;
        if (cmp.time[j] > agg.time[i] || !(cmp.close[j] > 0)) continue;
        if (i >= v0 && base == null) base = cmp.close[j];
        if (base != null) pts.push({ time: agg.time[i], value: (cmp.close[j] / base) * agg.close[v0] });
      }
      if (pts.length) chart.addSeries(LineSeries, { color: "#7c3aed", lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: (cmp.label || "compare").slice(0, 24) }).setData(pts);
    }
    if (/ACC/.test(screen)) line(ACC, "#2563eb");
    else if (/MMA/.test(screen)) { line(MMA_SHORT, "#d4a000"); line(MMA_LONG, "#dc2626"); }
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(-1, n - visible), to: n + 3 });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shot = chart.takeScreenshot();
    const out = document.createElement("canvas"), head = 34;
    out.width = shot.width;
    const k = shot.width / width;
    out.height = shot.height + Math.round(head * k);
    const g = out.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, out.width, out.height);
    g.fillStyle = "#111"; g.font = `600 ${Math.round(15 * k)}px sans-serif`; g.textBaseline = "middle";
    g.fillText(title, 10 * k, 17 * k);
    g.drawImage(shot, 0, Math.round(head * k));
    return await new Promise((res) => out.toBlob((b) => res(b), "image/png"));
  } finally { try { chart?.remove(); } catch { /* ignore */ } host.remove(); }
}
