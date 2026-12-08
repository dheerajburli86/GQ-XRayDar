// Landing page. Nothing is opened for you: this lists every item of the left menu, in the same order, with what it is for.
// Hovering a row (or tapping "◀ Show me") points an arrow at that item in the menu. Rows come from the shared NAV,
// so a new menu item shows up here by itself (add its sentence to WHAT).
import { useEffect, useState } from "react";
import { href } from "../lib/router.js";
import { NAV, WHAT, MENU_MINIMISED, ADMIN_ONLY } from "../lib/nav.js";
import { TelegramIcon } from "../components/TelegramIcon.jsx";
import { useAccount } from "../components/Account.jsx";
import { isHidden } from "../lib/features.js";
import { usePersistent } from "../lib/storage.js";
import { HomeBoard } from "../components/HomeBoard.jsx";


const setBodyPoint = (p) => {
  document.querySelectorAll(".navitem.pointed").forEach((e) => e.classList.remove("pointed"));
  if (!p) return;
  const el = document.querySelector(`.navitem[data-nav="${CSS.escape(p)}"]`);
  if (el) { el.classList.add("pointed"); el.scrollIntoView({ block: "nearest" }); }
};

export default function Start() {
  const acct = useAccount();
  const [pointed, setPointed] = useState(null);
  const point = (p) => { setBodyPoint(p); setPointed(p); };
  const [guide, setGuide] = usePersistent("home.guide", true);
  useEffect(() => () => setBodyPoint(null), []);
  return (
    <div className="stack">
      <HomeBoard />
      <div className="row between guide-head">
        <h2 style={{ margin: 0 }}>Guide to every page</h2>
        <button className="btn sm" onClick={() => setGuide(!guide)}>{guide ? "Hide guide" : "Show guide"}</button>
      </div>
      {guide && <>
      <div className="small muted">{typeof window !== "undefined" && window.innerWidth <= 760 ? "Nothing opens by itself. This is every item of the menu, in order. Tap Open to go there, or use ☰ at the top left." : "Nothing opens by itself. This is every item of the menu on the left, in order. Hover a row (or tap ◀ Show me) and an arrow points at it in the menu; click Open to go there."}</div>
      <div className="start-grid">
        {NAV.map(([group, items]) => (
          <div className="card" key={group}>
            <h3 style={{ marginTop: 0 }}>{group}</h3>
            {items.filter(([p]) => !isHidden(p) && !MENU_MINIMISED.has(p) && (!ADMIN_ONLY.has(p) || acct.me?.isAdmin)).map(([p, ic, label]) => (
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
