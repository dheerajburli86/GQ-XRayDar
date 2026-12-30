// The shortcut sections (Central Command, Analysis Centre, User Essentials) and the Guide to Every Page, drawn as home
// widgets so they can be moved and resized like every other part of the home page (meeting 2026-12-09).
import { useRef, useState } from "react";
import { href } from "../lib/router.js";
import { NavIcon } from "./NavIcon.jsx";
import { usePersistent } from "../lib/storage.js";
import { useLessons, LessonRows } from "../pages/Learn.jsx";
import { helpIconProps } from "../lib/helpOpen.js";
import { menuHelp, HOME_HELP } from "../lib/help/menuHelp.js";

// Home flow (Shankar Sir, Dec 2026): Central Command for India / US / Global first, then Technical / Fundamental /
// Techno-Fundamental, then XRD Chat, Portfolio Manager and Watchlist one click away. Labels kept short (no "Only").
export const LAUNCH = {
  cc: ["Central Command", [
    ["market?m=C:India", "Indian Central Command", "Strength, breadth, sectors and the strongest setups in Indian equities today.", "cc"],
    ["market?m=C:United States", "US Central Command", "The same summary for US equities.", "cc"],
    ["market?m=G", "Global Central Command", "Every country and region side by side.", "cc"],
  ]],
  ac: ["Analysis Centre", [
    ["analysis?view=ta", "Technical Analysis", "Charts, indicators, technical rating and relative strength, without financial statements."],
    ["analysis?view=fa", "Fundamental Analysis", "Company accounts (P&L, balance sheet, cash flow), valuation and peers, without charts."],
    ["analysis?view=tf", "Techno-Fundamental", "Charts and financial results side by side."],
  ]],
  ue: ["User Essentials", [
    ["community", "XRD Chat", "Your chats, groups and rooms."],
    ["portfolio", "Your Portfolio Manager", "Your holdings, profit and loss, returns and risk."],
    ["watchlists", "Watchlists", "Your lists of stocks with prices, notes and targets."],
  ]],
};

// Each shortcut can be made bigger or smaller by dragging its corner handle (owner, 10 Dec 2026); double-click the handle
// to go back to the automatic size. Sizes are saved per shortcut in the widget (w.chips = {page: {w, h}}).
const CHIP_MIN = { w: 90, h: 26 }, CHIP_MAX = { w: 700, h: 220 };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

function Chip({ to, label, what, cls, size, onSize }) {
  const ref = useRef(null);
  const [live, setLive] = useState(null);
  const shown = live || size;
  const start = (e) => {
    e.preventDefault(); e.stopPropagation();
    const el = ref.current; if (!el) return;
    const r = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const calc = (ev) => ({ w: clamp(r.width + ev.clientX - x0, CHIP_MIN.w, CHIP_MAX.w), h: clamp(r.height + ev.clientY - y0, CHIP_MIN.h, CHIP_MAX.h) });
    let last = calc(e);
    const move = (ev) => { last = calc(ev); setLive(last); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); setLive(null); onSize(last); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const style = shown ? { flex: "none", width: shown.w, height: shown.h, fontSize: `${Math.max(10, Math.min(28, shown.h * 0.5))}px` } : undefined;
  return (
    <a ref={ref} className={`launch-card ${cls || ""} ${shown ? "sized" : ""}`} href={href(to)} title={what} style={style}>
      <span className="ic"><NavIcon k={to} size={16} /></span><b style={shown ? { fontSize: "1em" } : undefined}>{label}</b>
      <button {...helpIconProps(menuHelp(to, label) || { title: label, what, why: "It is a shortcut on your home page.", how: "Click the name to open it." })}>ⓘ</button>
      <button {...helpIconProps(HOME_HELP.resize)} className="nav-i chip-i" aria-label="What is resizing a shortcut?">ⓘ</button>
      <span className="chip-grip" role="separator" aria-label={`Resize ${label}`} title="Drag to resize · double-click for the automatic size" onPointerDown={start} onClick={(e) => { e.preventDefault(); e.stopPropagation(); }} onDoubleClick={(e) => { e.preventDefault(); e.stopPropagation(); onSize(null); }} />
    </a>
  );
}

export function LaunchWidget({ w, set }) {
  const sec = LAUNCH[w.section];
  if (!sec) return null;
  const chips = w.chips || {};
  const put = (to, v) => { const n = { ...chips }; if (v) n[to] = v; else delete n[to]; set?.({ chips: n }); };
  return (
    <div className="home-launch">
      {sec[1].map(([to, label, what, cls]) => <Chip key={to} to={to} label={label} what={what} cls={cls} size={chips[to]} onSize={(v) => put(to, v)} />)}
    </div>
  );
}

/** The page guide on Home: type what you need, then be taken there (it shows where the page sits in the menu) or be shown how it works. */
export function GuideWidget() {
  const [q, setQ] = useState("");
  const [sec, setSec] = useState(null);
  const [done] = usePersistent("guide.done", {});
  const all = useLessons(q);
  const cur = q.trim() ? null : all.find(([k]) => k === sec) || all[0];
  const list = cur ? cur[2] : all.flatMap(([, , l]) => l);
  return (
    <div className="guide-w">
      <div className="guide-w-side">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What do you want to do?" aria-label="Search the guide" />
        {!q.trim() && <div className="guide-w-secs">{all.map(([k, l]) => <button key={k + l} className={cur?.[0] === k ? "on" : ""} onClick={() => setSec(k)}><NavIcon k={k} size={16} /> {l}</button>)}</div>}
      </div>
      <div className="guide-w-list">{list.length ? <LessonRows list={list} done={done || {}} /> : <div className="empty">Nothing matches. Try a shorter word.</div>}</div>
    </div>
  );
}
