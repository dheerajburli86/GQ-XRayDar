// The shortcut sections (Central Command, Analysis Centre, User Essentials) and the Guide to Every Page, drawn as home
// widgets so they can be moved and resized like every other part of the home page (meeting 2026-12-09).
import { useEffect, useRef, useState } from "react";
import { href } from "../lib/router.js";
import { NAV, WHAT, MENU_MINIMISED, ADMIN_ONLY, NOT_IN_MENU, NO_HEADING } from "../lib/nav.js";
import { TelegramIcon } from "./TelegramIcon.jsx";
import { useAccount } from "./Account.jsx";
import { isHidden } from "../lib/features.js";
import { helpIconProps } from "../lib/helpOpen.js";
import { menuHelp, HOME_HELP } from "../lib/help/menuHelp.js";

// Home flow (Shankar Sir, Dec 2026): Central Command for India / US / Global first, then Technical / Fundamental /
// Techno-Fundamental, then GQ Chat, Portfolio Manager and Watchlist one click away. Labels kept short (no "Only").
export const LAUNCH = {
  cc: ["Central Command", [
    ["market?m=C:India", "🇮🇳 Indian Central Command", "Strength, breadth, sectors and the strongest setups in Indian equities today.", "cc"],
    ["market?m=C:United States", "🇺🇸 US Central Command", "The same summary for US equities.", "cc"],
    ["market?m=G", "🌐 Global Central Command", "Every country and region side by side.", "cc"],
  ]],
  ac: ["Analysis Centre", [
    ["analysis?view=ta", "📈 Technical Analysis", "Charts, indicators, technical rating and relative strength, without financial statements."],
    ["analysis?view=fa", "₹ Fundamental Analysis", "Company accounts (P&L, balance sheet, cash flow), valuation and peers, without charts."],
    ["analysis?view=tf", "◧ Techno-Fundamental", "Charts and financial results side by side."],
  ]],
  ue: ["User Essentials", [
    ["community", "💬 GQ Chat", "Your chats, groups and rooms."],
    ["portfolio", "₹ Your Portfolio Manager", "Your holdings, profit and loss, returns and risk."],
    ["watchlists", "☰ Watchlists", "Your lists of stocks with prices, notes and targets."],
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
      <b style={shown ? { fontSize: "1em" } : undefined}>{label}</b>
      <button {...helpIconProps(menuHelp(to, label.replace(/^\S+\s/, "")) || { title: label, what, why: "It is a shortcut on your home page.", how: "Click the name to open it." })}>ⓘ</button>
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

const setBodyPoint = (p) => {
  document.querySelectorAll(".navitem.pointed").forEach((e) => e.classList.remove("pointed"));
  if (!p) return;
  const el = document.querySelector(`.navitem[data-nav="${CSS.escape(p)}"]`);
  if (el) { el.classList.add("pointed"); el.scrollIntoView({ block: "nearest" }); }
};

/** Every item of the left menu, in order, with what it is for; hovering a row points at it in the menu. */
export function GuideWidget() {
  const acct = useAccount();
  const [pointed, setPointed] = useState(null);
  const point = (p) => { setBodyPoint(p); setPointed(p); };
  useEffect(() => () => setBodyPoint(null), []);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="small muted">Every item of the left menu, in order. Hover over a row, or select ◀ Show Me, to see where it sits in the menu; select Open to go to the page.</div>
      <div className="start-grid">
        {NAV.filter(([, items]) => items.some(([p]) => !NOT_IN_MENU.has(p))).map(([group, items]) => (
          <div className="card" key={group}>
            {!NO_HEADING.has(group) && <h3 style={{ marginTop: 0 }}>{group}</h3>}
            {items.filter(([p]) => !isHidden(p.split("?")[0]) && !MENU_MINIMISED.has(p) && !NOT_IN_MENU.has(p) && (!ADMIN_ONLY.has(p) || acct.me?.isAdmin)).map(([p, ic, label]) => (
              <div key={p} className={`start-row ${pointed === p ? "on" : ""}`} onMouseEnter={() => point(p)} onMouseLeave={() => point(null)}>
                <span className="ic" style={{ width: 20, textAlign: "center" }}>{p === "telegram" ? <TelegramIcon size={15} /> : ic}</span>
                <div className="grow">
                  <a href={href(p)}><b>{label}</b></a> <button {...helpIconProps(menuHelp(p, label) || { title: label, what: WHAT[p] || label, why: "It is one of the pages of XRayDar.", how: "Select Open to go to the page." })}>ⓘ</button>
                  <div className="small muted">{WHAT[p] || ""}</div>
                </div>
                <button className="btn sm ghost start-show" onClick={() => { point(p); setTimeout(() => point(null), 5000); }} title="Show where it sits in the menu">◀ Show Me</button>
                <a className="btn sm" href={href(p)}>Open →</a>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
