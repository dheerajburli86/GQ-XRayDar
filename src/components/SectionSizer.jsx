// The grips drawn over the section under the mouse (lib/sectionSize.js has the rules). One set for the whole app, laid on
// top of the page, so no page has to know about it.
import { useEffect, useRef, useState } from "react";
import { MoveDiagonal2, Maximize2, StretchHorizontal, Undo2, X } from "lucide-react";
import { sectionOf, setHeight, setWidth, setColumns, columnsOf, remember, resetSection, resetSizes, isSized, startSizeWatcher, holdSizes, pageOf, stretchOf } from "../lib/sectionSize.js";
import { useFeatures } from "../lib/uiPrefs.js";
import "./sizer.css";

export function SectionSizer() {
  const feat = useFeatures();
  const [at, setAt] = useState(null);     // {el, x, y, w, h}
  const [menu, setMenu] = useState(false);
  const [full, setFull] = useState(null); // the section shown over the whole screen
  const drag = useRef(false), menuRef = useRef(false), layer = useRef(null);
  useEffect(() => { menuRef.current = menu; }, [menu]);
  useEffect(() => { startSizeWatcher(); }, []);

  useEffect(() => {
    if (feat.resize === false) return undefined;
    const place = (el) => { const r = el.getBoundingClientRect(); setAt({ el, x: r.left, y: r.top, w: r.width, h: r.height }); };
    let raf = 0, last = null;
    const move = (e) => {
      if (drag.current || menuRef.current || e.pointerType === "touch" || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (layer.current?.contains(e.target)) return;
        // a little outside the edge still counts, so the grip is easy to catch
        const el = sectionOf(e.target) || (last?.isConnected && (() => { const r = last.getBoundingClientRect(); return e.clientX < r.right + 10 && e.clientX > r.left && e.clientY < r.bottom + 10 && e.clientY > r.top ? last : null; })());
        last = el || null; if (!el) { setAt(null); return; }
        place(el);
      });
    };
    const scroll = () => { if (!drag.current && last?.isConnected) place(last); else if (!drag.current) setAt(null); };
    const gone = () => { setAt(null); setMenu(false); setFull(null); };
    window.addEventListener("pointermove", move, { passive: true }); window.addEventListener("scroll", scroll, true); window.addEventListener("hashchange", gone);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("pointermove", move); window.removeEventListener("scroll", scroll, true); window.removeEventListener("hashchange", gone); };
  }, [feat.resize]);

  // full screen: the section itself is lifted over the page, so everything in it keeps working
  useEffect(() => {
    if (!full) return undefined;
    const t = stretchOf(full), was = t && t !== full ? [t.style.getPropertyValue("height"), t.style.getPropertyPriority("height"), t.style.getPropertyValue("max-height"), t.style.getPropertyPriority("max-height")] : null;
    const rest = t && t !== full ? Math.max(0, full.offsetHeight - t.offsetHeight) : 0; // the heading and buttons around the chart or table
    full.classList.add("sz-full"); document.body.classList.add("sz-has-full");
    if (was) { t.style.setProperty("height", `${Math.max(220, innerHeight - Math.min(rest, innerHeight * 0.6) - 20)}px`, "important"); t.style.setProperty("max-height", "none", "important"); }
    window.dispatchEvent(new Event("resize"));
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); setFull(null); } };
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("keydown", esc, true); full.classList.remove("sz-full"); document.body.classList.remove("sz-has-full");
      if (was) { if (was[0]) t.style.setProperty("height", was[0], was[1]); else t.style.removeProperty("height"); if (was[2]) t.style.setProperty("max-height", was[2], was[3]); else t.style.removeProperty("max-height"); }
      window.dispatchEvent(new Event("resize"));
    };
  }, [full]);

  const start = (dir) => (e) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    const el = at.el, r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, c = columnsOf(el), pw = el.parentElement.clientWidth;
    const t = stretchOf(el); if (t && !t.dataset.szIn) t.dataset.szWas = t.style.height;
    let patch = {}, moved = false;
    drag.current = true; holdSizes(true); document.body.classList.add("sz-drag", `szd-${dir}`);
    const mv = (m) => {
      const dx = m.clientX - x0, dy = m.clientY - y0; if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return; moved = true;
      if (dir !== "x") { const h = Math.max(90, Math.round(r.height + dy)); setHeight(el, h); patch.h = h; }
      if (dir !== "y") {
        if (c && c.cols.length > 1) { // take the width from the neighbour: the next column, or the one before for the last
          const n = c.at < c.cols.length - 1 ? c.at + 1 : c.at - 1, sum = c.cols[c.at] + c.cols[n], w = Math.max(160, Math.min(sum - 160, c.cols[c.at] + dx));
          const cols = c.cols.slice(); cols[c.at] = w; cols[n] = sum - w; const tot = cols.reduce((a, b) => a + b, 0), fr = cols.map((v) => (v / tot) * cols.length);
          setColumns(c.p, fr); patch.cols = fr.map((v) => Math.round(v * 1000) / 1000);
        } else { const w = Math.max(20, Math.min(100, ((r.width + dx) / pw) * 100)); setWidth(el, w); patch.w = w > 99 ? null : Math.round(w * 10) / 10; }
      }
      const q = el.getBoundingClientRect(); setAt({ el, x: q.left, y: q.top, w: q.width, h: q.height });
    };
    const up = () => {
      window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
      drag.current = false; holdSizes(false); document.body.classList.remove("sz-drag", `szd-${dir}`);
      if (moved) { remember(el, patch); window.dispatchEvent(new Event("resize")); } else if (dir === "xy") setMenu((v) => !v);
    };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  useEffect(() => { if (!menu) return undefined; const h = (e) => { if (!layer.current?.contains(e.target)) setMenu(false); }; window.addEventListener("pointerdown", h); return () => window.removeEventListener("pointerdown", h); }, [menu]);

  if (full) return <button className="sz-exit btn" ref={layer} onClick={() => setFull(null)} data-nohelp><X size={15} /> Close full screen</button>;
  if (!at || feat.resize === false || !at.el.isConnected) return null;
  const { x, y, w, h, el } = at, bottom = Math.min(y + h, innerHeight), right = Math.min(x + w, innerWidth);
  const below = bottom > 190;
  const wide = () => { remember(el, { span: 1, w: null, cols: null }); setMenu(false); };
  return (
    <div className="sz-layer" ref={layer} data-nohelp data-notitle>
      <div className="sz-x" style={{ left: right - 4, top: Math.max(y, 0), height: bottom - Math.max(y, 0) }} onPointerDown={start("x")} title="Drag to make it wider or narrower" />
      {y + h <= innerHeight + 2 && <div className="sz-y" style={{ left: x, top: bottom - 4, width: w }} onPointerDown={start("y")} title="Drag to make it taller or shorter" />}
      <button className="sz-xy" style={{ left: right - 25, top: bottom - 25 }} onPointerDown={start("xy")} aria-label="Resize this section" title="Drag to resize. Click for more."><MoveDiagonal2 size={14} /></button>
      {menu && (
        <div className="sz-menu" style={{ left: Math.max(8, right - 214), top: below ? bottom - 34 : bottom + 6, transform: below ? "translateY(-100%)" : undefined }}>
          <button onClick={() => { setMenu(false); setAt(null); setFull(el); }}><Maximize2 size={14} /> Full screen</button>
          <button onClick={wide}><StretchHorizontal size={14} /> Full width of the page</button>
          {isSized(el) && <button onClick={() => { resetSection(el); setMenu(false); }}><Undo2 size={14} /> Normal size</button>}
          <button onClick={() => { resetSizes(pageOf()); setMenu(false); }}><Undo2 size={14} /> Reset every section here</button>
        </div>)}
    </div>
  );
}
