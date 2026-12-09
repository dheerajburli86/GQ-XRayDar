// Landing page. Nothing is opened for you: this lists every item of the left menu, in the same order, with what it is for.
// Hovering a row (or tapping "◀ Show me") points an arrow at that item in the menu. Rows come from the shared NAV,
// so a new menu item shows up here by itself (add its sentence to WHAT).
import { useEffect, useState } from "react";
import { href } from "../lib/router.js";
import { NAV, WHAT, MENU_MINIMISED, ADMIN_ONLY, NOT_IN_MENU, NO_HEADING } from "../lib/nav.js";
import { TelegramIcon } from "../components/TelegramIcon.jsx";
import { useAccount } from "../components/Account.jsx";
import { isHidden } from "../lib/features.js";
import { usePersistent } from "../lib/storage.js";
import { HomeBoard } from "../components/HomeBoard.jsx";
import { DEFAULT_LAUNCH } from "../lib/uiPrefs.js";
import { helpIconProps } from "../lib/helpOpen.js";
import { menuHelp } from "../lib/help/menuHelp.js";


const setBodyPoint = (p) => {
  document.querySelectorAll(".navitem.pointed").forEach((e) => e.classList.remove("pointed"));
  if (!p) return;
  const el = document.querySelector(`.navitem[data-nav="${CSS.escape(p)}"]`);
  if (el) { el.classList.add("pointed"); el.scrollIntoView({ block: "nearest" }); }
};

// Home flow (Shankar Sir, Dec 2026): Command Centre for India / US / Global first, then one-mode shortcuts for people who
// want only technical or only fundamental analysis, then GQ Chat, Portfolio Manager and Watchlist one click away.
const LAUNCH = [
  ["Command Centre", [
    ["market?m=C:India", "🇮🇳 India Equities", "Strength, breadth, sectors and the strongest setups in Indian equities today.", "cc"],
    ["market?m=C:United States", "🇺🇸 US Equities", "The same summary for US equities.", "cc"],
    ["market?m=G", "🌐 Global Equities", "Every country and region side by side.", "cc"],
  ]],
  ["Analysis Centre", [
    ["analysis?view=ta", "📈 Technical Analysis Only", "Charts, indicators, technical rating and relative strength, without financial statements."],
    ["analysis?view=fa", "₹ Fundamental Analysis Only", "Company accounts (P&L, balance sheet, cash flow), valuation and peers, without charts."],
    ["analysis?view=tf", "◧ Techno-Fundamental", "Charts and financial results side by side."],
  ]],
  ["User Essentials", [
    ["community", "💬 GQ Chat", "Your chats, groups and rooms."],
    ["portfolio", "₹ Your Portfolio Manager", "Your holdings, profit and loss, returns and risk."],
    ["watchlists", "☰ Watchlists", "Your lists of stocks with prices, notes and targets."],
  ]],
];

function HomeLaunch() {
  const [l0] = usePersistent("home.launch", DEFAULT_LAUNCH);
  const l = { ...DEFAULT_LAUNCH, ...(l0 || {}) };
  const show = [l.cc, l.ac, l.ue];
  if (!show.some(Boolean)) return null;
  return (
    <section className="launch-rows">
      {LAUNCH.filter((_, i) => show[i]).map(([head, cards]) => (
        <div key={head} className="launch-row">
          <div className="launch-head">{head}</div>
          <div className="home-launch">
            {cards.map(([to, label, what, cls]) => (
              <a key={to} className={`launch-card ${cls || ""}`} href={href(to)} title={what}>
                <b>{label}</b>
                <button {...helpIconProps(menuHelp(to, label.replace(/^\S+\s/, "")) || { title: label, what, why: "It is a shortcut on your home page.", how: "Click the name to open it." })}>ⓘ</button>
              </a>))}
          </div>
        </div>
      ))}
    </section>
  );
}

export default function Start() {
  const acct = useAccount();
  const [pointed, setPointed] = useState(null);
  const point = (p) => { setBodyPoint(p); setPointed(p); };
  const [guide, setGuide] = usePersistent("home.guide", true);
  const [cols] = usePersistent("home.cols", "auto");
  useEffect(() => () => setBodyPoint(null), []);
  return (
    <div className="stack start-page">
      <HomeLaunch />
      <HomeBoard />
      <div className="row between guide-head">
        <h2 style={{ margin: 0 }}>Guide to Every Page</h2>
        <button className="btn sm" onClick={() => setGuide(!guide)}>{guide ? "Hide guide" : "Show guide"}</button>
      </div>
      {guide && <>
      <div className="small muted">{typeof window !== "undefined" && window.innerWidth <= 760 ? "Every item of the menu, in order. Tap Open to go to a page, or use ☰ at the top left." : "Every item of the left menu, in order. Hover over a row, or select ◀ Show Me, to see where it sits in the menu; select Open to go to the page."}</div>
      <div className="start-grid" style={cols !== "auto" ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined}>
        {NAV.filter(([, items]) => items.some(([p]) => !NOT_IN_MENU.has(p))).map(([group, items]) => (
          <div className="card" key={group}>
            {!NO_HEADING.has(group) && <h3 style={{ marginTop: 0 }}>{group}</h3>}
            {items.filter(([p]) => !isHidden(p.split("?")[0]) && !MENU_MINIMISED.has(p) && !NOT_IN_MENU.has(p) && (!ADMIN_ONLY.has(p) || acct.me?.isAdmin)).map(([p, ic, label]) => (
              <div key={p} className={`start-row ${pointed === p ? "on" : ""}`} onMouseEnter={() => point(p)} onMouseLeave={() => point(null)} onFocus={() => point(p)} onBlur={() => point(null)}>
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
      </>}
      <div className="small muted">Tip: press Ctrl/Cmd+K (or /) on any page to search for a stock, index or page.</div>
    </div>
  );
}
