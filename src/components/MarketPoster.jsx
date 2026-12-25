// The market in one picture (tracker 21.3-01): mood with its six-month line and the split at the 200-day average, then every industry from the weakest on
// the left to the strongest on the right. Always drawn on white, so the downloaded picture looks the same for everybody. Maths: engine/marketPicture.js, moodTrend.js.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { squarify } from "./Treemap.jsx";
import { industryMap, scoreIndustries, strengthStrips, STRENGTH_STEPS, MOOD_BANDS } from "../../engine/marketPicture.js";

const NAME = { nifty500: "Nifty 500", india: "India, all stocks", us: "US", global: "Global" };
const day = (iso, y = false) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(y ? { year: "numeric" } : {}), timeZone: "UTC" });
const G = "#1a9a63", R = "#e98d88";

function TrendLine({ series }) {
  const W = 560, H = 128, L = 26, B = 22, x = (i) => L + ((W - L - 8) * i) / Math.max(1, series.length - 1), y = (v) => 6 + (H - B - 6) * (1 - v / 100);
  const end = series.at(-1), ticks = [0, 1, 2, 3].map((k) => Math.round((k * (series.length - 1)) / 3));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%" }} role="img" aria-label="Mood over six months">
      <rect x={L} y={y(100)} width={W - L - 8} height={y(80) - y(100)} fill="#dff0e8" /><rect x={L} y={y(80)} width={W - L - 8} height={y(60) - y(80)} fill="#eef7f2" /><rect x={L} y={y(40)} width={W - L - 8} height={y(20) - y(40)} fill="#fdf1f0" /><rect x={L} y={y(20)} width={W - L - 8} height={y(0) - y(20)} fill="#f9dfdd" />
      {[20, 50, 80].map((v) => <g key={v}><line x1={L} x2={W - 8} y1={y(v)} y2={y(v)} stroke="#dfe3e8" strokeWidth="0.7" /><text x={L - 5} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill="#5d6673">{v}</text></g>)}
      <path d={series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.mood).toFixed(1)}`).join("")} fill="none" stroke="#111827" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx={x(series.length - 1)} cy={y(end.mood)} r="3.6" fill="#111827" />
      {ticks.map((i, k) => <text key={k} x={x(i)} y={H - 5} fontSize="10" fill="#5d6673" textAnchor={k === 0 ? "start" : k === 3 ? "end" : "middle"}>{day(series[i].d)}</text>)}
    </svg>
  );
}
function layout(strips, width, height) {
  const wide = strips.map((s) => Math.max(s.share, 0.05)), sum = wide.reduce((a, b) => a + b, 0), out = []; let x = 0;
  if (width < 720) { strips.forEach((s, i) => { const h = (height * wide[i]) / sum; for (const c of squarify(s.items.map((it) => ({ ...it, size: it.n })), 0, x, width, h)) out.push({ ...c, color: s.color }); x += h; }); return out; } // phone: weakest on top
  strips.forEach((s, i) => { const w = (width * wide[i]) / sum; for (const c of squarify(s.items.map((it) => ({ ...it, size: it.n })), x, 0, w, height)) out.push({ ...c, color: s.color }); x += w; });
  return out;
}
/** Strips, weakest on the left; inside a strip the tiles are packed by number of companies. */
function StrengthMap({ strips, width, height }) {
  const cells = useMemo(() => layout(strips, width, height), [strips, width, height]);
  return <div style={{ position: "relative", height }}>{cells.map((c) => {
    const word = Math.max(...c.name.split(/[\s/-]+/).map((x) => x.length)), f = Math.max(8.5, Math.min(15, Math.sqrt(c.w * c.h) / 8.5, (c.w - 12) / (word * 0.6))), lines = Math.max(1, Math.floor((c.h - 8) / (f * 1.22)) - 1), show = c.w > 34 && c.h > 15;
    return <div key={c.name} title={`${c.name}\n${c.n} companies\nScore ${Math.round(c.score)}\nRelative strength ${Math.round(c.rsPart)}\nEPS growth ${c.eps == null ? "not known" : `${c.eps > 0 ? "+" : ""}${c.eps.toFixed(0)}%`}`} style={{ position: "absolute", left: c.x, top: c.y, width: c.w, height: c.h, background: c.color, border: "1px solid #fff", borderRadius: 3, boxSizing: "border-box", padding: "3px 5px", overflow: "hidden", color: "#1b2230", fontSize: f, lineHeight: 1.22 }}>
      {show && <div style={{ fontWeight: 600, maxHeight: lines * f * 1.22, overflow: "hidden", overflowWrap: "anywhere" }}>{c.name}</div>}
      {show && c.h > f * 2.8 + 6 && <div>{Math.round(c.score)}{c.noEps ? "*" : ""}</div>}
    </div>; })}</div>;
}
export function MarketPoster({ ref, mkt, scope, rows, by, asOf }) {
  const box = useRef(null), [w, setW] = useState(1100);
  useLayoutEffect(() => { const el = box.current; if (!el) return undefined; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  const { data, error } = useAsync(() => (SERVER_ON ? api("GET", `/api/market-mood?scope=${scope}`) : null), [scope]);
  const { scored, strips } = useMemo(() => { const l = scoreIndustries(industryMap(rows, { by })); return { scored: l, strips: strengthStrips(l) }; }, [rows, by]);
  const s = data?.scope === scope ? data.series : null, end = s?.at(-1), band = end && MOOD_BANDS.find(([m]) => end.mood < m)[1];
  const up = end?.nAbove ?? (end ? rows.filter((r) => r.flat.above200 === true).length : 0), dn = end?.nBelow ?? (end ? rows.filter((r) => r.flat.above200 === false).length : 0), small = w < 720;
  return (
    <div className="mkt-poster-wrap"><div ref={ref} className="mkt-poster">
      <div className="mp-head"><div><b className="mp-title">{mkt} Market Today</b><div className="mp-sub">{end ? day(end.d, true) : asOf ? day(asOf, true) : ""} | Market mood and industry strength</div></div><div className="mp-brand"><b>GQ XRayDar</b><span>gq-xraydar.vercel.app</span></div></div>
      <div className="mp-strip">
        {!s ? <div className="mp-sub" style={{ gridColumn: "1 / -1" }}>{error ? "The mood could not be loaded. The industry map below does not need it." : !SERVER_ON ? "The mood needs the TA server." : "Reading six months of prices…"}</div> : <>
          <div><div className="mp-sub">{NAME[scope]} mood</div><div className="mp-band">{band}</div><div className="mp-score">{Math.round(end.mood)}<span> /100</span></div></div>
          <TrendLine series={s} />
          <div><div className="mp-sub">{NAME[scope]} stocks</div><div className="mp-bar"><i style={{ flex: up || 1, background: G }} /><i style={{ flex: dn || 1, background: R }} /></div>
            <div className="mp-line"><i style={{ background: G }} />Above 200-day average<b>{up.toLocaleString("en-IN")}</b></div><div className="mp-line"><i style={{ background: R }} />Below 200-day average<b>{dn.toLocaleString("en-IN")}</b></div>
            <div className="mp-line"><i style={{ background: "#d9a514" }} />Yellow averages above red<b>{Math.round(end.yellow)}%</b></div></div>
        </>}
      </div>
      <div className="mp-map-head"><div><b>Industry Map</b> <span className="mp-sub">{scored.length} industries, weakest {small ? "at the top" : "on the left"}. Bigger tile, more companies.</span></div><div className="mp-legend">Weak {STRENGTH_STEPS.map((x) => <i key={x.at} style={{ background: x.color }} />)} Strong</div></div>
      <div ref={box}>{strips.length ? <StrengthMap strips={strips} width={w} height={small ? 820 : Math.round(w * 0.52)} /> : <div className="mp-sub">No industry has three or more stocks of this size.</div>}</div>
      <div className="mp-foot">Mood: the average of two shares, stocks above their 200-day average and stocks whose weekly yellow averages (3 to 15) stand above the red ones (30 to 60). Industry score, 0 to 100: half relative strength against the market, half EPS growth against other industries{scored.some((x) => x.noEps) ? "; * has no EPS figure and rests on strength alone" : ""}. It describes the last close. Not advice.</div>
    </div></div>
  );
}
