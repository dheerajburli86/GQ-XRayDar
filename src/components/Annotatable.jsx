// Draw and write on top of any chart (owner, 21 Dec 2026): pen, straight line, text, eraser, colours, undo, clear.
// The notes are kept per chart id in the synced document `chart.notes` (so they follow the account), stored as fractions of the
// chart's width and height so they stay in place when the chart is resized. Notes sit ON TOP of the picture of the chart:
// they are never part of the data, and changing what the chart shows does not move them.
import { useEffect, useRef, useState } from "react";
import { usePersistent } from "../lib/storage.js";
import { SendChartButton } from "./SendToChat.jsx";
import { Ic } from "./Ic.jsx";

const COLORS = ["#111827", "#dc2626", "#2563eb", "#16a34a", "#ea580c", "#9333ea"];
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const WIDTHS = { 2: "Thin", 4: "Medium", 7: "Thick" };

export function Annotatable({ id, title, children, link }) {
  const [all, setAll] = usePersistent("chart.notes", {});
  const objs = all[id] || [];
  const setObjs = (fn) => setAll((cur) => { const o = cur?.[id] || []; return { ...(cur || {}), [id]: typeof fn === "function" ? fn(o) : fn }; });
  const [tool, setTool] = useState("view");
  const [color, setColor] = useState(COLORS[0]);
  const [width, setWidth] = useState(4);
  const [text, setText] = useState("");
  const [size, setSize] = useState({ w: 800, h: 400 });
  const [cur, setCur] = useState(null);
  const wrap = useRef(null);
  useEffect(() => {
    const el = wrap.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const pt = (e) => { const r = wrap.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const down = (e) => {
    const [x, y] = pt(e);
    if (tool === "pen") { const o = { t: "pen", c: color, s: width, p: [[x, y]] }; setCur(o); e.currentTarget.setPointerCapture(e.pointerId); }
    else if (tool === "line") { const o = { t: "line", c: color, s: width, a: [x, y], b: [x, y] }; setCur(o); e.currentTarget.setPointerCapture(e.pointerId); }
    else if (tool === "text") { const v = text.trim(); if (v) setObjs((o) => [...o, { t: "text", c: color, s: width, x, y, v }]); }
    else if (tool === "erase") {
      const el = document.elementFromPoint(e.clientX, e.clientY); const i = el?.dataset?.i;
      if (i != null && i !== "") setObjs((o) => o.filter((_, k) => k !== +i));
    }
  };
  const move = (e) => { if (!cur) return; const [x, y] = pt(e); setCur(cur.t === "pen" ? { ...cur, p: [...cur.p, [x, y]] } : { ...cur, b: [x, y] }); };
  const up = () => { if (cur) { setObjs((o) => [...o, cur]); setCur(null); } };
  const draw = (list, W, H, keyed) => list.map((o, i) => {
    const d = keyed ? { "data-i": i } : {};
    if (o.t === "text") return <text key={i} {...d} x={o.x * W} y={o.y * H} fill={o.c} fontSize={o.s * 3 + 10} fontWeight="700">{o.v}</text>;
    if (o.t === "line") return <line key={i} {...d} x1={o.a[0] * W} y1={o.a[1] * H} x2={o.b[0] * W} y2={o.b[1] * H} stroke={o.c} strokeWidth={o.s} strokeLinecap="round" />;
    return <path key={i} {...d} d={"M" + o.p.map((q) => `${q[0] * W} ${q[1] * H}`).join(" L")} fill="none" stroke={o.c} strokeWidth={o.s} strokeLinecap="round" strokeLinejoin="round" />;
  });
  // chart + notes drawn to one picture (the chart is an SVG; its CSS-variable colours are resolved first)
  const blob = () => new Promise((res) => {
    const svg = wrap.current?.querySelector("svg[data-annotate-base]") || wrap.current?.querySelector("svg"); if (!svg) return res(null);
    const cs = getComputedStyle(document.documentElement), r = wrap.current.getBoundingClientRect();
    const base = new XMLSerializer().serializeToString(svg).replace(/var\((--[\w-]+)\)/g, (_, n) => cs.getPropertyValue(n).trim() || "#888");
    const notes = objs.map((o) => o.t === "text" ? `<text x="${o.x * r.width}" y="${o.y * r.height}" fill="${o.c}" font-size="${o.s * 3 + 10}" font-weight="700">${esc(o.v)}</text>`
      : o.t === "line" ? `<line x1="${o.a[0] * r.width}" y1="${o.a[1] * r.height}" x2="${o.b[0] * r.width}" y2="${o.b[1] * r.height}" stroke="${o.c}" stroke-width="${o.s}" stroke-linecap="round"/>`
      : `<path d="M${o.p.map((q) => `${q[0] * r.width} ${q[1] * r.height}`).join(" L")}" fill="none" stroke="${o.c}" stroke-width="${o.s}" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
    const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width}" height="${r.height}" viewBox="0 0 ${r.width} ${r.height}" font-family="sans-serif"><rect width="100%" height="100%" fill="${cs.getPropertyValue("--bg").trim() || "#fff"}"/><g>${base.replace(/^<svg[^>]*>/, `<svg width="${r.width}" height="${r.height}" viewBox="${svg.getAttribute("viewBox")}">`)}</g>${notes}</svg>`;
    const img = new Image();
    img.onload = () => { const c = document.createElement("canvas"), k = 2; c.width = r.width * k; c.height = r.height * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); c.toBlob(res, "image/png"); };
    img.onerror = () => res(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  });
  const save = async () => { const b = await blob(); if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `${(title || "chart").replace(/[^\w.-]+/g, "_")}_notes.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
  const T = (t, label, tip) => <button key={t} className={`btn sm${tool === t ? " primary" : ""}`} title={tip} onClick={() => setTool(t)}>{label}</button>;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ flexWrap: "wrap", gap: 6, alignItems: "center" }} data-html2canvas-ignore>
        <b className="small">Draw / write</b>
        {T("view", "Off", "Look only: the chart can be hovered and nothing is drawn")}
        {T("pen", "Draw", "Free-hand pen: press and drag on the chart")}
        {T("line", "╱ Line", "Straight line: press, drag, release")}
        {T("text", "T Write", "Type the text in the box, then click on the chart where it should go")}
        {T("erase", "Eraser", "Click a drawing or a note to remove it")}
        {tool === "text" && <input style={{ width: 200 }} placeholder="Text, then click on the chart" value={text} onChange={(e) => setText(e.target.value)} />}
        <span className="row" style={{ gap: 4 }}>{COLORS.map((c) => <button key={c} aria-label={`Colour ${c}`} onClick={() => setColor(c)} style={{ width: 20, height: 20, borderRadius: "50%", background: c, border: color === c ? "3px solid var(--act, #7c3aed)" : "2px solid #fff", boxShadow: "0 0 0 1px #888", padding: 0, cursor: "pointer" }} />)}</span>
        <select value={width} onChange={(e) => setWidth(+e.target.value)} title="Pen, line and text size">{Object.entries(WIDTHS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button className="btn sm" disabled={!objs.length} onClick={() => setObjs((o) => o.slice(0, -1))}>Undo</button>
        <button className="btn sm" disabled={!objs.length} onClick={() => { if (window.confirm("Remove every drawing and note on this chart?")) setObjs([]); }}>Clear</button>
        <button className="btn sm" onClick={save} title="Download the chart with your drawings and notes as a picture"><Ic n="down" /> Save picture</button>
        <SendChartButton title={title} getBlob={blob} link={link || (() => window.location.hash || "#/home")} />
      </div>
      <div ref={wrap} style={{ position: "relative" }}>
        {children}
        <svg width={size.w} height={size.h} style={{ position: "absolute", left: 0, top: 0, pointerEvents: tool === "view" ? "none" : "auto", touchAction: tool === "view" ? "auto" : "none", cursor: tool === "view" ? "default" : tool === "text" ? "text" : "crosshair" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {draw(objs, size.w, size.h, true)}
          {cur && draw([cur], size.w, size.h, false)}
        </svg>
      </div>
    </div>
  );
}
