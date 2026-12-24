// Small dependency-free SVG charts for the fundamentals panel (lines, bars, waterfall, radar, heat grid, bubble map, pies).
// They only draw what they are given; all numbers come from engine/fundCharts.js. Colours avoid green and red as
// "action" colours: up / down use the app's up and down classes elsewhere, here a calm categorical palette.
import { useState } from "react";

export const COLORS = ["#2563eb", "#9333ea", "#ea580c", "#0891b2", "#ca8a04", "#db2777", "#4f46e5", "#64748b", "#0d9488"];
const W = 640, H = 260, PL = 54, PR = 12, PT = 12, PB = 30;
const nf = (v, d = 1) => (v == null || !Number.isFinite(v) ? "—" : Math.abs(v) >= 1e5 ? Math.round(v).toLocaleString("en-IN") : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(d));
export const fmtN = nf;

function scaleOf(vals, pad = 0.06, zero = false) {
  const v = vals.filter((x) => x != null && Number.isFinite(x));
  if (!v.length) return { lo: 0, hi: 1 };
  let lo = Math.min(...v), hi = Math.max(...v);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if (lo === hi) { lo -= 1; hi += 1; }
  const p = (hi - lo) * pad; return { lo: lo - p, hi: hi + p };
}
function ticks(lo, hi, n = 5) { const out = []; for (let i = 0; i <= n; i++) out.push(lo + ((hi - lo) * i) / n); return out; }

function Frame({ children, title, note, height = H }) {
  return <div style={{ marginBottom: 10 }}>{title && <div className="small" style={{ fontWeight: 600, margin: "4px 0" }}>{title}</div>}<svg viewBox={`0 0 ${W} ${height}`} style={{ width: "100%", maxWidth: 900, height: "auto", display: "block" }} role="img" aria-label={title}>{children}</svg>{note && <div className="small muted">{note}</div>}</div>;
}
function Legend({ items }) { return <div className="row wrap small" style={{ gap: 12, margin: "2px 0 6px" }}>{items.map((s, i) => <span key={s.name}><span style={{ display: "inline-block", width: 10, height: 10, background: s.color || COLORS[i % COLORS.length], marginRight: 4, borderRadius: 2 }} />{s.name}</span>)}</div>; }

/** series: [{name, values, color?, dash?}] aligned to labels (strings, oldest first). bands: [{lo, hi, color, label}]. hlines: [{y, label, dash?}]. markers: [{x(index or label), y, side, label}] */
export function LineChart({ labels, series, title, note, unit = "", bands = [], hlines = [], zeroLine = true, markers = [] }) {
  const [hov, setHov] = useState(null);
  const all = [...series.flatMap((s) => s.values), ...hlines.map((h) => h.y), ...bands.flatMap((b) => [b.lo, b.hi])];
  const { lo, hi } = scaleOf(all);
  const n = labels.length;
  const x = (i) => PL + (n <= 1 ? 0 : (i * (W - PL - PR)) / (n - 1)), y = (v) => PT + ((hi - v) / (hi - lo)) * (H - PT - PB);
  const path = (vals) => { let d = "", pen = false; vals.forEach((v, i) => { if (v == null || !Number.isFinite(v)) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  const xl = labels.map((l, i) => [l, i]).filter(([, i]) => n <= 8 || i % Math.ceil(n / 8) === 0 || i === n - 1);
  const idxOf = (m) => (typeof m.x === "number" ? m.x : labels.indexOf(m.x));
  return (
    <Frame title={title} note={note}>
      {ticks(lo, hi).map((t, i) => <g key={i}><line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="currentColor" opacity=".1" /><text x={PL - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="currentColor" opacity=".7">{nf(t)}{unit}</text></g>)}
      {bands.map((b, i) => <g key={i}><rect x={PL} width={W - PL - PR} y={y(b.hi)} height={Math.max(0, y(b.lo) - y(b.hi))} fill={b.color} opacity=".18" />{b.label && <text x={W - PR - 4} y={y(b.hi) + 11} textAnchor="end" fontSize="9" fill="currentColor" opacity=".65">{b.label}</text>}</g>)}
      {zeroLine && lo < 0 && hi > 0 && <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".35" />}
      {hlines.map((h, i) => <g key={i}><line x1={PL} x2={W - PR} y1={y(h.y)} y2={y(h.y)} stroke={h.color || "#64748b"} strokeDasharray={h.dash || "5 4"} strokeWidth="1.2" /><text x={PL + 4} y={y(h.y) - 3} fontSize="9" fill={h.color || "#64748b"}>{h.label} {nf(h.y)}</text></g>)}
      {series.map((s, si) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color || COLORS[si % COLORS.length]} strokeWidth="2" strokeDasharray={s.dash} />)}
      {series.map((s, si) => (n <= 40 ? s.values.map((v, i) => v != null && <circle key={s.name + i} cx={x(i)} cy={y(v)} r="2.5" fill={s.color || COLORS[si % COLORS.length]} />) : null))}
      {markers.map((m, i) => { const k = idxOf(m); if (k < 0) return null; const up = m.side === "buy" || m.side === "up"; const cx = x(k), cy = y(m.y); return <g key={i}><title>{m.label}</title><path d={up ? `M${cx},${cy - 2} l-5,9 h10 z` : `M${cx},${cy + 2} l-5,-9 h10 z`} fill={m.color || (up ? "#0891b2" : "#ea580c")} opacity=".9" /></g>; })}
      {xl.map(([l, i]) => <text key={i} x={x(i)} y={H - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity=".7">{String(l).slice(0, 10)}</text>)}
      <rect x={PL} y={PT} width={W - PL - PR} height={H - PT - PB} fill="transparent" onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left) / r.width) * (n - 1)); setHov(Math.max(0, Math.min(n - 1, i))); }} onMouseLeave={() => setHov(null)} />
      {hov != null && <g pointerEvents="none"><line x1={x(hov)} x2={x(hov)} y1={PT} y2={H - PB} stroke="currentColor" opacity=".3" /><text x={Math.min(x(hov) + 6, W - 150)} y={PT + 10} fontSize="10" fill="currentColor">{String(labels[hov]).slice(0, 10)}: {series.map((s) => `${s.name} ${nf(s.values[hov], 2)}`).join(" · ")}</text></g>}
    </Frame>
  );
}

/** bars: labels x series. mode "grouped" | "stacked". */
export function BarChart({ labels, series, title, note, mode = "grouped", unit = "" }) {
  const stacked = mode === "stacked";
  const tot = labels.map((_, i) => series.reduce((s, x) => s + Math.max(0, x.values[i] ?? 0), 0));
  const negs = labels.map((_, i) => series.reduce((s, x) => s + Math.min(0, x.values[i] ?? 0), 0));
  const { lo, hi } = stacked ? scaleOf([...tot, ...negs, 0], 0.05, true) : scaleOf(series.flatMap((s) => s.values), 0.08, true);
  const n = labels.length, bw = (W - PL - PR) / Math.max(1, n), y = (v) => PT + ((hi - v) / (hi - lo)) * (H - PT - PB);
  const gw = (bw * 0.78) / (stacked ? 1 : series.length);
  return (
    <Frame title={title} note={note}>
      {ticks(lo, hi).map((t, i) => <g key={i}><line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="currentColor" opacity=".1" /><text x={PL - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="currentColor" opacity=".7">{nf(t)}{unit}</text></g>)}
      <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".35" />
      {labels.map((l, i) => {
        let pos = 0, neg = 0;
        return <g key={l + i}>
          {series.map((s, si) => { const v = s.values[i]; if (v == null) return null; const c = s.color || COLORS[si % COLORS.length];
            let y0, y1, xx; if (stacked) { xx = PL + i * bw + bw * 0.11; if (v >= 0) { y0 = pos; pos += v; y1 = pos; } else { y0 = neg; neg += v; y1 = neg; } } else { xx = PL + i * bw + bw * 0.11 + si * gw; y0 = 0; y1 = v; }
            return <rect key={s.name} x={xx} width={Math.max(1, gw - 1)} y={y(Math.max(y0, y1))} height={Math.max(0.5, Math.abs(y(y0) - y(y1)))} fill={c} opacity=".9"><title>{`${l} · ${s.name}: ${nf(v, 2)}${unit}`}</title></rect>; })}
          {(n <= 14 || i % Math.ceil(n / 12) === 0) && <text x={PL + i * bw + bw / 2} y={H - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity=".7">{String(l).slice(0, 9)}</text>}
        </g>;
      })}
    </Frame>
  );
}
export { Legend };

/** steps [{label, value, kind}] -> floating bars from a running total; the last "total" bar starts at 0. */
export function Waterfall({ steps, title, note, unit = "" }) {
  const bars = steps.reduce((acc, s) => { const prev = acc.length ? acc[acc.length - 1] : null; const run = prev && prev.kind !== "total" ? prev.y1 : 0; acc.push(s.kind === "total" ? { ...s, y0: 0, y1: s.value } : { ...s, y0: run, y1: run + s.value }); return acc; }, []);
  const { lo, hi } = scaleOf([0, ...bars.flatMap((b) => [b.y0, b.y1])], 0.08, true);
  const n = bars.length, bw = (W - PL - PR) / n, y = (v) => PT + ((hi - v) / (hi - lo)) * (H - PT - PB + 0);
  return (
    <Frame title={title} note={note} height={H + 40}>
      {ticks(lo, hi).map((t, i) => <g key={i}><line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="currentColor" opacity=".1" /><text x={PL - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="currentColor" opacity=".7">{nf(t)}{unit}</text></g>)}
      <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".4" />
      {bars.map((b, i) => { const c = b.kind === "total" ? "#4f46e5" : b.value >= 0 ? "#0891b2" : "#ea580c"; const x0 = PL + i * bw + bw * 0.15;
        return <g key={i}>
          <rect x={x0} width={bw * 0.7} y={y(Math.max(b.y0, b.y1))} height={Math.max(1, Math.abs(y(b.y0) - y(b.y1)))} fill={c} opacity=".9"><title>{`${b.label}: ${nf(b.value, 1)}${unit}`}</title></rect>
          <text x={x0 + bw * 0.35} y={y(Math.max(b.y0, b.y1)) - 3} textAnchor="middle" fontSize="10" fill="currentColor">{nf(b.value, 0)}</text>
          {i < n - 1 && b.kind !== "total" && <line x1={x0 + bw * 0.7} x2={x0 + bw * 1.15} y1={y(b.y1)} y2={y(b.y1)} stroke="currentColor" opacity=".3" strokeDasharray="2 2" />}
          <foreignObject x={PL + i * bw} y={H - PB + 2} width={bw} height={64}><div style={{ fontSize: 9, textAlign: "center", lineHeight: 1.15, opacity: 0.8 }}>{b.label}</div></foreignObject>
        </g>; })}
    </Frame>
  );
}

/** axes [{label, value 0-100}] */
export function Radar({ axes, title, note, compare }) {
  const S = 300, cx = S / 2, cy = S / 2 + 6, R = 100, n = axes.length;
  const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, r = (R * Math.max(0, Math.min(100, v ?? 0))) / 100; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const poly = (list) => list.map((a, i) => pt(i, a.value).map((z) => z.toFixed(1)).join(",")).join(" ");
  return (
    <Frame title={title} note={note} height={S + 24}>
      <g transform={`translate(${(W - S) / 2},0)`}>
        {[25, 50, 75, 100].map((r) => <polygon key={r} points={axes.map((_, i) => pt(i, r).join(",")).join(" ")} fill="none" stroke="currentColor" opacity=".15" />)}
        {axes.map((a, i) => { const [x1, y1] = pt(i, 100), [lx, ly] = pt(i, 122); return <g key={a.key}><line x1={cx} y1={cy} x2={x1} y2={y1} stroke="currentColor" opacity=".15" /><text x={lx} y={ly} fontSize="10" textAnchor="middle" fill="currentColor">{a.label}{a.value != null ? ` ${Math.round(a.value)}` : " —"}</text></g>; })}
        {compare && <polygon points={poly(compare)} fill="#9333ea" fillOpacity=".12" stroke="#9333ea" strokeWidth="1.5" strokeDasharray="4 3" />}
        <polygon points={poly(axes)} fill="#2563eb" fillOpacity=".22" stroke="#2563eb" strokeWidth="2" />
      </g>
    </Frame>
  );
}

/** rows [{label, cells:[{v, text?, title?}]}], cols [labels]; colour intensity from v / max (single hue). */
export function HeatGrid({ rows, cols, max, title, note, hue = "37,99,235", signed = false, cellW = 62 }) {
  const m = max || Math.max(1e-9, ...rows.flatMap((r) => r.cells.map((c) => Math.abs(c.v ?? 0))));
  return (
    <div style={{ marginBottom: 10 }}>
      {title && <div className="small" style={{ fontWeight: 600, margin: "4px 0" }}>{title}</div>}
      <div style={{ overflowX: "auto" }}>
        <table className="tbl" style={{ width: "auto" }}>
          <thead><tr><th></th>{cols.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <tr key={r.label}><td style={{ whiteSpace: "nowrap" }}>{r.label}</td>{r.cells.map((c, i) => {
            const a = c.v == null ? 0 : Math.min(1, Math.abs(c.v) / m); const col = signed && c.v < 0 ? "234,88,12" : hue;
            return <td key={i} className="num" title={c.title} style={{ minWidth: cellW, background: c.v == null ? "transparent" : `rgba(${col},${0.08 + a * 0.6})` }}>{c.text ?? (c.v == null ? "" : nf(c.v, 2))}</td>; })}</tr>)}</tbody>
        </table>
      </div>
      {note && <div className="small muted">{note}</div>}
    </div>
  );
}

export function Pie({ slices, title, note, size = 190 }) {
  const R = size / 2 - 6, cx = size / 2, cy = size / 2;
  const starts = slices.reduce((a) => { a.push((a.length ? a[a.length - 1] : -Math.PI / 2) + (a.length ? slices[a.length - 1].weight * 2 * Math.PI : 0)); return a; }, []);
  const arcs = slices.map((s, i) => { const a0 = starts[i]; const a1 = a0 + s.weight * 2 * Math.PI; const big = a1 - a0 > Math.PI ? 1 : 0; const p = (a) => [cx + R * Math.cos(a), cy + R * Math.sin(a)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); const d = s.weight >= 0.9999 ? `M${cx},${cy - R} A${R},${R} 0 1 1 ${cx - 0.01},${cy - R} Z` : `M${cx},${cy} L${x0},${y0} A${R},${R} 0 ${big} 1 ${x1},${y1} Z`; return { d, c: COLORS[i % COLORS.length], s }; });
  return (
    <div style={{ display: "inline-block", verticalAlign: "top", margin: "0 14px 10px 0" }}>
      {title && <div className="small" style={{ fontWeight: 600 }}>{title}</div>}
      <div className="row" style={{ alignItems: "flex-start", gap: 10 }}>
        <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>{arcs.map((a, i) => <path key={i} d={a.d} fill={a.c} stroke="var(--bg, #fff)" strokeWidth="1"><title>{`${a.s.name}: ${(a.s.weight * 100).toFixed(1)}%`}</title></path>)}</svg>
        <div className="small">{slices.map((s, i) => <div key={s.name}><span style={{ display: "inline-block", width: 9, height: 9, background: COLORS[i % COLORS.length], marginRight: 5, borderRadius: 2 }} />{s.name} · {(s.weight * 100).toFixed(1)}%</div>)}</div>
      </div>
      {note && <div className="small muted">{note}</div>}
    </div>
  );
}

// centre of each country (lat, lon) for the look-through map; a bubble map, since the app holds no map outlines
export const COUNTRY_XY = { "United States": [38, -97], USA: [38, -97], US: [38, -97], Canada: [56, -106], Mexico: [23, -102], Brazil: [-10, -52], Argentina: [-34, -64], Chile: [-33, -71], Colombia: [4, -73], "United Kingdom": [54, -2], UK: [54, -2], Ireland: [53, -8], France: [46, 2], Germany: [51, 10], Spain: [40, -4], Italy: [42, 12], Netherlands: [52, 5], Switzerland: [47, 8], Sweden: [62, 15], Norway: [61, 9], Denmark: [56, 10], Finland: [64, 26], Belgium: [51, 4], Poland: [52, 19], Russia: [60, 90], Turkey: [39, 35], Israel: [31, 35], "Saudi Arabia": [24, 45], "United Arab Emirates": [24, 54], Egypt: [27, 30], "South Africa": [-29, 24], Nigeria: [9, 8], India: [21, 78], China: [35, 103], "Hong Kong": [22, 114], Taiwan: [24, 121], Japan: [36, 138], "South Korea": [36, 128], Singapore: [1.3, 104], Malaysia: [4, 102], Thailand: [15, 101], Indonesia: [-2, 118], Vietnam: [16, 108], Philippines: [13, 122], Australia: [-25, 134], "New Zealand": [-41, 174], "Asia Pacific": [10, 110], Europe: [50, 10], "Rest of World": [0, 20], "Other": [0, 20], Americas: [10, -80], "Middle East": [26, 45], Africa: [2, 20], EMEA: [35, 25], "Latin America": [-15, -60], "Greater China": [33, 108] };
export function BubbleMap({ rows, title, note }) {
  const MW = 640, MH = 320, px = (lon) => ((lon + 180) / 360) * MW, py = (lat) => ((90 - lat) / 180) * MH;
  const pts = rows.map((r) => ({ ...r, xy: COUNTRY_XY[r.name] || COUNTRY_XY[Object.keys(COUNTRY_XY).find((k) => r.name?.toLowerCase().includes(k.toLowerCase()))] })).filter((r) => r.xy);
  const unplaced = rows.filter((r) => !pts.some((p) => p.name === r.name));
  const mx = Math.max(1e-9, ...pts.map((p) => p.weight));
  return (
    <div style={{ marginBottom: 10 }}>
      {title && <div className="small" style={{ fontWeight: 600, margin: "4px 0" }}>{title}</div>}
      <svg viewBox={`0 0 ${MW} ${MH}`} style={{ width: "100%", maxWidth: 900, display: "block", background: "rgba(100,116,139,.06)", borderRadius: 6 }}>
        {[-60, -30, 0, 30, 60].map((la) => <line key={la} x1="0" x2={MW} y1={py(la)} y2={py(la)} stroke="currentColor" opacity=".08" />)}
        {[-120, -60, 0, 60, 120].map((lo) => <line key={lo} y1="0" y2={MH} x1={px(lo)} x2={px(lo)} stroke="currentColor" opacity=".08" />)}
        {pts.map((p) => <g key={p.name}><circle cx={px(p.xy[1])} cy={py(p.xy[0])} r={4 + 26 * Math.sqrt(p.weight / mx)} fill="#2563eb" fillOpacity=".35" stroke="#2563eb"><title>{`${p.name}: ${(p.weight * 100).toFixed(1)}%`}</title></circle>{p.weight / mx > 0.15 && <text x={px(p.xy[1])} y={py(p.xy[0]) + 3} textAnchor="middle" fontSize="9" fill="currentColor">{p.name.length > 12 ? p.name.slice(0, 11) + "…" : p.name}</text>}</g>)}
      </svg>
      {unplaced.length > 0 && <div className="small muted">Not placed on the map (no centre point): {unplaced.map((u) => `${u.name} ${(u.weight * 100).toFixed(1)}%`).join(", ")}</div>}
      {note && <div className="small muted">{note}</div>}
    </div>
  );
}

/** flows: {ins: [{label, value}], outs: [...], total} (engine/fundCharts.js sankeyFlows): sources on the left, uses on the right, one shared bar between. */
export function Sankey({ flows, title, note }) {
  const gap = 10, H2 = 230, mid = W / 2, L = 190, R = W - 190, bar = 14;
  const lay = (list) => { const room = H2 - gap * (list.length - 1); let y = 10, m = 10 + (H2 - H2 * 0.86) / 2; return list.map((x) => { const h = Math.max(2, (x.value / flows.total) * room), mh = (x.value / flows.total) * H2 * 0.86, o = { ...x, y, h, m, mh }; y += h + gap; m += mh; return o; }); };
  const side = (list, x0, x1, c, left) => lay(list).map((s) => { const xa = left ? x0 + bar : mid + bar / 2, xb = left ? mid - bar / 2 : x1, [ya, ha, yb, hb] = left ? [s.y, s.h, s.m, s.mh] : [s.m, s.mh, s.y, s.h], cx = (xa + xb) / 2; return (
    <g key={s.label}><path d={`M${xa},${ya} C${cx},${ya} ${cx},${yb} ${xb},${yb} L${xb},${yb + hb} C${cx},${yb + hb} ${cx},${ya + ha} ${xa},${ya + ha} Z`} fill={c} opacity=".28"><title>{`${s.label}: ${nf(s.value, 1)}`}</title></path>
      <rect x={left ? x0 : x1} y={s.y} width={bar} height={s.h} fill={c} /><text x={left ? x0 - 8 : x1 + bar + 8} y={s.y + s.h / 2 + 4} textAnchor={left ? "end" : "start"} fontSize="11" fill="currentColor">{s.label.length > 25 ? `${s.label.slice(0, 24)}…` : s.label} <tspan fontWeight="700">{nf(s.value, 0)}</tspan></text></g>); });
  return <Frame title={title} note={note} height={H2 + 20}>{side(flows.ins, L, mid, "#0891b2", true)}{side(flows.outs, mid, R - bar, "#ea580c", false)}<rect x={mid - bar / 2} y={10 + (H2 - H2 * 0.86) / 2} width={bar} height={H2 * 0.86} fill="#4f46e5" /></Frame>;
}
