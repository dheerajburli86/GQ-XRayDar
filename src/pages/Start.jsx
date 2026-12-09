// Landing page. Nothing is opened for you: this lists every item of the left menu, in the same order, with what it is for.
// Hovering a row (or tapping "◀ Show me") points an arrow at that item in the menu. Rows come from the shared NAV,
// so a new menu item shows up here by itself (add its sentence to WHAT).
import { useEffect, useState } from "react";
import { href } from "../lib/router.js";
import { NAV, WHAT, MENU_MINIMISED, ADMIN_ONLY, NOT_IN_MENU } from "../lib/nav.js";
import { TelegramIcon } from "../components/TelegramIcon.jsx";
import { useAccount } from "../components/Account.jsx";
import { isHidden } from "../lib/features.js";
import { usePersistent } from "../lib/storage.js";
import { HomeBoard } from "../components/HomeBoard.jsx";
import { DEFAULT_LAUNCH } from "../lib/uiPrefs.js";


const setBodyPoint = (p) => {
  document.querySelectorAll(".navitem.pointed").forEach((e) => e.classList.remove("pointed"));
  if (!p) return;
  const el = document.querySelector(`.navitem[data-nav="${CSS.escape(p)}"]`);
  if (el) { el.classList.add("pointed"); el.scrollIntoView({ block: "nearest" }); }
};

// Home flow (Shankar Sir, Dec 2026): Command Centre for India / US / Global first, then one-mode shortcuts for people who
// want only technical or only fundamental analysis, then GQ Chat, Portfolio Manager and Watchlist one click away.
const LAUNCH = [
  ["Command centre", [
    ["market?m=C:India", "🇮🇳 India", "Strength, breadth, sectors and the best setups in Indian markets today.", "cc"],
    ["market?m=C:United States", "🇺🇸 US", "The same summary for the US market.", "cc"],
    ["market?m=G", "🌐 Global", "Every country and region side by side.", "cc"],
  ]],
  ["Analysis Centre", [
    ["analysis?view=ta", "📈 Technical analysis only", "Charts, indicators, rating and relative strength. No financial statements."],
    ["analysis?view=fa", "₹ Fundamental analysis only", "Company accounts (P&L, balance sheet, cash flow), valuation and peers. No chart."],
    ["analysis?view=tf", "◧ Both together", "Chart and financial results side by side."],
  ]],
  ["User Essentials", [
    ["community", "💬 GQ Chat", "Your chats, groups and rooms."],
    ["portfolio", "₹ Portfolio manager", "Your holdings, profit and loss, returns and risk."],
    ["watchlists", "☰ Watchlists", "Your lists of stocks with prices, notes and targets."],
  ]],
];

function HomeLaunch() {
  const [l0] = usePersistent("home.launch", DEFAULT_LAUNCH);
  const l = { ...DEFAULT_LAUNCH, ...(l0 || {}) };
  const show = [l.cc, l.ac, l.ue];
  if (!show.some(Boolean)) return null;
  return (
    <section className="stack" style={{ gap: 8 }}>
      {LAUNCH.filter((_, i) => show[i]).map(([head, cards]) => (
        <div key={head} className="stack" style={{ gap: 6 }}>
          <div className="launch-head">{head}</div>
          <div className="home-launch">
            {cards.map(([to, label, what, cls]) => <a key={to} className={`launch-card ${cls || ""}`} href={href(to)}><b>{label}</b><span className="small muted">{what}</span></a>)}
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
  useEffect(() => () => setBodyPoint(null), []);
  return (
    <div className="stack">
      <HomeLaunch />
      <HomeBoard />
      <div className="row between guide-head">
        <h2 style={{ margin: 0 }}>Guide to every page</h2>
        <button className="btn sm" onClick={() => setGuide(!guide)}>{guide ? "Hide guide" : "Show guide"}</button>
      </div>
      {guide && <>
      <div className="small muted">{typeof window !== "undefined" && window.innerWidth <= 760 ? "Nothing opens by itself. This is every item of the menu, in order. Tap Open to go there, or use ☰ at the top left." : "Nothing opens by itself. This is every item of the menu on the left, in order. Hover a row (or tap ◀ Show me) and an arrow points at it in the menu; click Open to go there."}</div>
      <div className="start-grid">
        {NAV.filter(([, items]) => items.some(([p]) => !NOT_IN_MENU.has(p))).map(([group, items]) => (
          <div className="card" key={group}>
            <h3 style={{ marginTop: 0 }}>{group}</h3>
            {items.filter(([p]) => !isHidden(p.split("?")[0]) && !MENU_MINIMISED.has(p) && !NOT_IN_MENU.has(p) && (!ADMIN_ONLY.has(p) || acct.me?.isAdmin)).map(([p, ic, label]) => (
              <div key={p} className={`start-row ${pointed === p ? "on" : ""}`} onMouseEnter={() => point(p)} onMouseLeave={() => point(null)} onFocus={() => point(p)} onBlur={() => point(null)}>
                <span className="ic" style={{ width: 20, textAlign: "center" }}>{p === "telegram" ? <TelegramIcon size={15} /> : ic}</span>
                <div className="grow">
                  <a href={href(p)}><b>{label}</b></a>
                  <div className="small muted">{WHAT[p] || ""}</div>
                </div>
                <button className="btn sm ghost start-show" onClick={() => { point(p); setTimeout(() => point(null), 5000); }} title="Point at it in the menu">◀ Show me</button>
                <a className="btn sm" href={href(p)}>Open →</a>
              </div>
            ))}
          </div>
        ))}
      </div>
      </>}
      <div className="small muted">Tip: press Ctrl/Cmd+K (or /) anywhere to search a stock, index or page.</div>
    </div>
  );
}
