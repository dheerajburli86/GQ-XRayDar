// LOCOM / GLOCOM category line graph (owner, 21 Dec 2026): pick up to 6 groups, see the category each held every week
// on one axis with the nine category names (strongest at the top). Draw / write on it with the notes tools.
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/server.js";
import { Annotatable } from "./Annotatable.jsx";
import { CATEGORY_ORDER, categoryLine, bandOf } from "../../engine/glocomCategory.js";
import { glocomBand } from "../../engine/glocom.js";

const LINE = ["#2563eb", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2"];
const W = 1000, H = 440, L = 110, R = 20, T = 16, B = 34;

export function CategoryLines({ market, level, names }) {
  const [sel, setSel] = useState([]);
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [data, setData] = useState({});
  const [err, setErr] = useState(null);
  const scope = `${market}|${level}`;
  useEffect(() => {
    let live = true;
    for (const g of sel) {
      if (data[g]) continue;
      api("GET", `/api/glocom-group-history?scope=${encodeURIComponent(scope)}&group=${encodeURIComponent(g)}`)
        .then((r) => { if (live) setData((d) => ({ ...d, [g]: r })); }).catch((e) => { if (live) setErr(e.message); });
    }
    return () => { live = false; };
    // data is read only to skip groups already loaded
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, scope]);
  useEffect(() => { setData({}); setSel([]); }, [scope]);
  const first = Object.values(data)[0];
  const years = useMemo(() => (first ? [...new Set(first.dates.map((d) => d.slice(0, 4)))] : []), [first]);
  const lines = sel.filter((g) => data[g]).map((g, k) => ({ g, color: LINE[k % LINE.length], pts: categoryLine(data[g].dates, data[g].label, year === "all" ? null : year) }));
  const weeks = lines[0]?.pts.length || 0;
  const dates = lines[0]?.pts.map((p) => p.date) || [];
  const x = (i) => L + (weeks > 1 ? (i / (weeks - 1)) * (W - L - R) : 0);
  const y = (lv) => T + ((CATEGORY_ORDER.length - lv) / (CATEGORY_ORDER.length - 1)) * (H - T - B);
  const path = (pts) => {
    let d = "", pen = false;
    pts.forEach((p, i) => { if (p.level == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(p.level).toFixed(1)} `; pen = true; });
    return d;
  };
  const add = (g) => { if (g && !sel.includes(g) && sel.length < 6) setSel([...sel, g]); };
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h3>Category line graph <span className="small muted">(the category each group held every week; strongest at the top)</span></h3>
      <div className="row" style={{ flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <select value="" onChange={(e) => add(e.target.value)} title="Add a group (up to 6)"><option value="">＋ Add a {level}…</option>{names.filter((n) => !sel.includes(n)).map((n) => <option key={n} value={n}>{n}</option>)}</select>
        {first && <select value={year} onChange={(e) => setYear(e.target.value)}>{[...years].reverse().map((v) => <option key={v} value={v}>{v}</option>)}<option value="all">All years</option></select>}
        {sel.map((g, k) => <button key={g} className="btn sm" style={{ borderLeft: `6px solid ${LINE[k % LINE.length]}` }} title="Remove from the graph" onClick={() => setSel(sel.filter((s) => s !== g))}>{g} ✕</button>)}
      </div>
      {err && <div className="small muted">{err}</div>}
      {!sel.length ? <div className="small muted">Pick one or more groups to draw their lines. Then use Draw / write to mark the chart.</div> : !lines.length ? <div className="small muted">Loading…</div> : (
        <Annotatable id={`locom.cat.${scope}`} title={`Category lines ${year}`}>
          <svg data-annotate-base viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} fontFamily="sans-serif">
            {CATEGORY_ORDER.map((c, i) => {
              const lv = CATEGORY_ORDER.length - i, bg = glocomBand(bandOf(c)).bg;
              return <g key={c}><line x1={L} x2={W - R} y1={y(lv)} y2={y(lv)} stroke="var(--line)" strokeWidth="1" strokeDasharray="3 4" />
                <rect x={4} y={y(lv) - 9} width={L - 12} height={18} rx={4} fill={bg} /><text x={4 + (L - 12) / 2} y={y(lv) + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill={glocomBand(bandOf(c)).fg}>{c}</text></g>;
            })}
            {dates.map((d, i) => (i % Math.max(1, Math.round(weeks / 12)) === 0) && <text key={d} x={x(i)} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.slice(year === "all" ? 0 : 5)}</text>)}
            {lines.map((l) => <g key={l.g}><path d={path(l.pts)} fill="none" stroke={l.color} strokeWidth="2.5" strokeLinejoin="round" />
              {l.pts.map((p, i) => p.level != null && <circle key={i} cx={x(i)} cy={y(p.level)} r="3" fill={l.color}><title>{`${l.g} · ${p.date}: ${p.label}`}</title></circle>)}</g>)}
          </svg>
        </Annotatable>
      )}
      {lines.length > 0 && <div className="row small" style={{ flexWrap: "wrap", gap: 12 }}>{lines.map((l) => <span key={l.g}><b style={{ color: l.color }}>━</b> {l.g}</span>)}</div>}
      <div className="small muted">A gap means that week the group had too few stocks to be rated. Today's industry mapping and stocks, so it is not point in time.</div>
    </div>
  );
}
