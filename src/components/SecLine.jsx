// A figure of a US company's statement: point at it to preview its line in the SEC filing, click it to open the filing's table with the line marked.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Modal } from "./Share.jsx";
import { Empty, Loading } from "./ui.jsx";
import { api, SERVER_ON } from "../lib/server.js";
const kept = new Map();
const load = (sec, q) => { const k = `${sec.id}|${q.key}|${q.end}|${q.period}|${q.value}`; if (!kept.has(k)) { const p = api("GET", `/api/sec-line/${sec.id}?key=${q.key}&end=${q.end}&period=${q.period}&value=${q.value}`); kept.set(k, p); p.catch(() => kept.delete(k)); } return kept.get(k); };
export const canTrace = (sec) => SERVER_ON && sec?.country === "United States" && sec?.assetClass === "Stock";
export function SecFigure({ sec, q, label, children }) {
  const [tip, setTip] = useState(null), [open, setOpen] = useState(false), timer = useRef(null), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; clearTimeout(timer.current); }; }, []);
  const over = (e) => { if (e.pointerType === "touch") return; const b = e.currentTarget.getBoundingClientRect(), at = { x: Math.min(b.left, window.innerWidth - 440), y: b.bottom + 6, up: b.bottom > window.innerHeight - 150 ? b.top - 6 : null }; clearTimeout(timer.current); timer.current = setTimeout(() => { setTip({ ...at, wait: true }); load(sec, q).then((r) => live.current && setTip((t) => t && { ...at, r }), (x) => live.current && setTip((t) => t && { ...at, err: x.message })); }, 350); };
  const out = () => { clearTimeout(timer.current); setTip(null); };
  return <><button type="button" className="fig-src" onPointerEnter={over} onPointerLeave={out} onClick={() => { out(); setOpen(true); }} aria-label={`${label}: show this figure in the SEC filing`}>{children}</button>
    {tip && createPortal(<div className="fig-tip" role="tooltip" style={{ left: Math.max(8, tip.x), ...(tip.up ? { bottom: window.innerHeight - tip.up } : { top: tip.y }) }}>{tip.wait ? "Looking in the filing…" : tip.err ? tip.err : !tip.r.found ? tip.r.why : <><div className="small muted">{tip.r.form}, filed {tip.r.filed}</div><div className="fig-line">{tip.r.rows[tip.r.row].slice(0, 5).map((c, i) => <span key={i}>{c}</span>)}</div><div className="small muted">Click to see it in the filing</div></>}</div>, document.body)}
    {open && <SecModal sec={sec} q={q} label={label} onClose={() => setOpen(false)} />}</>;
}
function SecModal({ sec, q, label, onClose }) {
  const [s, setS] = useState(null), at = useRef(null);
  useEffect(() => { let on = true; load(sec, q).then((r) => on && setS(r), (e) => on && setS({ err: e.message })); return () => { on = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { at.current?.scrollIntoView({ block: "center" }); }, [s]);
  return <Modal title={`${sec.symbol}: ${label}, ${q.end}`} onClose={onClose} width={900}>
    {!s ? <Loading what="the SEC filing" /> : s.err ? <Empty>{s.err}</Empty> : <div className="stack"><div className="small">{s.found ? `${s.form} filed with the SEC on ${s.filed}. The marked line carries this figure.` : s.why}{s.url && <> <a href={s.url} target="_blank" rel="noreferrer">Open the filing on sec.gov{s.found ? " at this line" : ""}</a></>}</div>
      {s.found && <div style={{ maxHeight: "62vh", overflow: "auto" }}><table className="tbl" style={{ width: "100%" }}><tbody>{s.rows.map((r, i) => <tr key={i} ref={i === s.row ? at : null} style={i === s.row ? { background: "color-mix(in srgb, #facc15 30%, transparent)" } : undefined}>{r.map((c, j) => <td key={j} className={j ? "num" : ""} colSpan={r.length === 1 ? 6 : 1}>{c}</td>)}</tr>)}</tbody></table></div>}</div>}
  </Modal>;
}
