// Ray, the guide (owner, 24 Dec 2026). Three things in one place:
//   Welcome     greets you by the time of day, asks what you want to work on; pick a section or type it
//   Take me     shows where the page sits in the menu, then opens it
//   Show me     a step-by-step demonstration of any page: a pointer moves, presses and types on the real page
// The words live in lib/guide/tours.js; the page's own ⓘ text opens every demonstration, so nothing is said twice.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, ArrowRight, ArrowLeft, CirclePlay, Volume2, VolumeX, MousePointer2, CornerDownLeft, Play, Pause, ListTree, Check } from "lucide-react";
import { useData } from "../data/store.jsx";
import { useAccount } from "./Account.jsx";
import { usePersistent, load, save } from "../lib/storage.js";
import { navigate, parseHash } from "../lib/router.js";
import { NAV_TREE, NOT_IN_MENU, MENU_MINIMISED, ADMIN_ONLY, WHAT, navMatches } from "../lib/nav.js";
import { applyMenuPrefs, EMPTY_MENU_PREFS } from "../lib/menuPrefs.js";
import { isHidden } from "../lib/features.js";
import { glocomHidden } from "../lib/audience.js";
import { NavIcon } from "./NavIcon.jsx";
import { Ray } from "./Ray.jsx";
import { helpEntry } from "./HelpLayer.jsx";
import { openAgent } from "./AgentPanel.jsx";
import { useExtras, searchInstruments } from "../lib/instruments.js";
import { GUIDE_PREFS, greeting, firstName, guideTo, startTour } from "../lib/guide/bus.js";
import { findTarget } from "../lib/guide/find.js";
import { runStep, typeInto, askFor, RISKY } from "../lib/guide/runner.js";
import { TOURS, tourKeyFor, searchGuide, routeOf } from "../lib/guide/tours.js";
import { makeExample, clearExample } from "../lib/guide/example.js";
import { loadInstrument } from "../lib/series.js";
import { api } from "../lib/server.js";
import { fmtNum, fmtPct } from "../lib/format.js";
import { speak, stopSpeaking } from "../lib/voice.js";
import { marketClock } from "../lib/guide/clock.js";
import "./guide.css";

// The owner's line under the name on the opening page (25 Dec 2026).
const ONE_LINER = ["Markets have endless opportunities.", "XRayDar ensures you miss none."];
const plainLink = typeof window !== "undefined" && !window.__gqDeepLink;
const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const usable = (k, isAdmin) => !isHidden(k.split("?")[0]) && !isHidden(k) && !MENU_MINIMISED.has(k) && !NOT_IN_MENU.has(k) && (!ADMIN_ONLY.has(k) || isAdmin);

/** The stock a demonstration uses: a name everybody knows in the person's own market, else the largest one held. */
function demoStock(d) {
  const want = d.settings.market === "US" ? [["AAPL", "United States"], ["MSFT", "United States"]] : [["RELIANCE", "India"], ["TCS", "India"], ["AAPL", "United States"]];
  for (const [s, c] of want) { const x = d.secs?.find((y) => y.symbol === s && y.country === c); if (x) return x; }
  return d.secs?.filter((x) => x.assetClass === "Stock").sort((a, b) => (b.capUsd || 0) - (a.capUsd || 0))[0] || null;
}

export function GuideLayer({ route }) {
  const d = useData();
  const acct = useAccount();
  const [prefs0, setPrefs] = usePersistent("guide.prefs", GUIDE_PREFS);
  const prefs = useMemo(() => ({ ...GUIDE_PREFS, ...(prefs0 || {}) }), [prefs0]);
  // the welcome screen, {q, hello}. The plain link always opens on it, before any data has arrived (owner, 24 Dec 2026)
  const [open, setOpen] = useState(() => (plainLink && { ...GUIDE_PREFS, ...(load("guide.prefs", {}) || {}) }.welcome === "full" ? { q: "", hello: true } : null));
  const [card, setCard] = useState(false);  // the small welcome card
  const [tour, setTour] = useState(null);   // {key, i, only}
  const [here, setHere] = useState(null);   // after "take me there": {key}
  const ready = d.state.phase === "ready";

  // once per visit: a full welcome when the app is simply opened, a small card when a link to a page brought you here
  useEffect(() => {
    if (!ready || (acct.serverOn && !acct.me && !acct.meError)) return;
    try {
      if (sessionStorage.getItem("gq.welcomed")) return;
      sessionStorage.setItem("gq.welcomed", "1");
    } catch { return; }
    if (prefs.welcome === "off") return;
    if (prefs.welcome !== "full" || !plainLink) setCard(true);
  }, [ready, acct.serverOn, acct.me, acct.meError, prefs.welcome]);

  useEffect(() => {
    const o = (e) => { setTour(null); setCard(false); setOpen({ q: e.detail?.q || "", hello: false }); };
    const t = (e) => { setOpen(null); setCard(false); setHere(null); const key = e.detail?.key || tourKeyFor(parseHash()); setTour({ key, i: e.detail?.step || 0, only: !!e.detail?.only, n: Date.now() }); };
    const g = async (e) => {
      const { key, step, then } = e.detail || {};
      if (!key) return;
      setOpen(null); setCard(false); setTour(null); setHere(null);
      await pointInMenu(key);
      const r = routeOf(key, demoStock(d));
      if (step != null) { if (!navMatches(r, parseHash())) navigate(r); setTour({ key, i: step, only: true, n: Date.now() }); return; }
      navigate(r);
      if (then === "tour") setTour({ key, i: 0, only: false, n: Date.now() });
      else setTimeout(() => setHere({ key }), 500);
    };
    const k = (e) => { if (e.key === "?" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") && !document.activeElement?.isContentEditable) { e.preventDefault(); o({}); } };
    const x = () => setOpen(null); window.addEventListener("gqta-guide-close", x); window.addEventListener("gqta-guide-open", o); window.addEventListener("gqta-tour", t); window.addEventListener("gqta-guide-to", g); window.addEventListener("keydown", k);
    return () => { window.removeEventListener("gqta-guide-close", x); window.removeEventListener("gqta-guide-open", o); window.removeEventListener("gqta-tour", t); window.removeEventListener("gqta-guide-to", g); window.removeEventListener("keydown", k); };
  }, [d]);
  useEffect(() => { if (ready) clearExample(); }, [ready]); // left over from a page that was closed in the middle of a demonstration
  useEffect(() => { if (!here) return undefined; const t = setTimeout(() => setHere(null), 9000); return () => clearTimeout(t); }, [here]);

  if (!ready) return open ? <Welcome d={d} acct={acct} route={route} hello={open.hello} q0={open.q} onClose={() => setOpen(null)} /> : null;
  const label = here ? labelOf(here.key) : "";
  return (
    <>
      {open && <Welcome d={d} acct={acct} route={route} hello={open.hello} q0={open.q} onClose={() => setOpen(null)} />}
      {card && <SmallHello acct={acct} onOpen={() => { setCard(false); setOpen({ q: "", hello: true }); }} onClose={() => setCard(false)} />}
      {tour && <Player key={tour.n} d={d} route={route} tour={tour} prefs={prefs} setPrefs={(p) => setPrefs({ ...prefs, ...p })} onClose={() => setTour(null)} />}
      {here && !tour && (
        <div className="g-here" role="status"><Ray size={34} />
          <div>You're in <b>{label}</b>.</div>
          <button className="btn sm" onClick={() => startTour(here.key)}><CirclePlay size={14} /> Show me how it works</button>
          <button className="g-x" onClick={() => setHere(null)} aria-label="Close"><X size={16} /></button>
        </div>)}
    </>
  );
}

const FLAT = new Map(NAV_TREE.flatMap(([, items]) => items.flatMap(([k, , l, kids]) => [[k, l], ...(kids || []).map(([c, , cl]) => [c, cl])])));
const labelOf = (k) => TOURS[k]?.name || FLAT.get(k) || k;

/** The pointer goes to the menu entry, the entry lights up, then it is pressed. */
async function pointInMenu(key) {
  if (calm() || innerWidth < 760) return;
  window.dispatchEvent(new CustomEvent("gqta-nav-reveal", { detail: { key } }));
  await wait(220);
  const el = findTarget(`nav:${key}`);
  if (!el || !el.offsetParent) return;
  el.scrollIntoView({ block: "center" });
  await wait(60);
  const r = el.getBoundingClientRect(), hand = document.createElement("div");
  hand.className = "g-hand solo"; hand.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 3l16 7.2-6.8 2.3L10.6 20z" class="g-hand-p"/></svg>';
  hand.style.transform = `translate(${innerWidth / 2}px, ${innerHeight / 2}px)`;
  document.body.appendChild(hand);
  el.classList.add("pointed");
  await wait(40); hand.style.transform = `translate(${r.left + Math.min(r.width - 24, 150)}px, ${r.top + r.height / 2}px)`;
  await wait(720); hand.classList.add("tap");
  await wait(260); el.classList.remove("pointed"); hand.remove();
}

/* ------------------------------------------------ welcome ------------------------------------------------ */
function SmallHello({ acct, onOpen, onClose }) {
  const name = firstName(acct.me);
  useEffect(() => { const t = setTimeout(onClose, 14000); return () => clearTimeout(t); }, [onClose]);
  return (
    <div className="g-here hello" role="status"><Ray size={38} />
      <div><b>{greeting()}{name ? `, ${name}` : ""}.</b><div className="small">What do you want to work on?</div></div>
      <button className="btn sm" onClick={onOpen}>Choose</button>
      <button className="g-x" onClick={onClose} aria-label="Close"><X size={16} /></button>
    </div>
  );
}

function Welcome({ d, acct, route, hello, q0, onClose }) {
  const [prefs] = usePersistent("menu.prefs", EMPTY_MENU_PREFS);
  const [q, setQ] = useState(q0 || "");
  const [hi, setHi] = useState(0);
  const input = useRef(null), root = useRef(null);
  const extras = useExtras(q ? d.api : null);
  const isAdmin = !!acct.me?.isAdmin;
  const sections = useMemo(() => applyMenuPrefs(NAV_TREE.filter(([g]) => g !== "Settings" && g !== "Admin"), prefs, {}).flatMap(([, items]) => items)
    .map(([k, , l, kids]) => ({ k, l, kids: (kids || []).filter(([c]) => usable(c, isAdmin)).map(([c, , cl]) => ({ k: c, l: cl })) })).filter((s) => s.k !== "home" && (s.kids.length || usable(s.k, isAdmin)))
    .concat([{ k: "settings", l: "Settings", kids: [] }]), [prefs, isAdmin]);
  const here = sections.find((s) => navMatches(s.k, route) || s.kids.some((c) => navMatches(c.k, route)));
  const [sel, setSel] = useState((!hello && here?.k) || sections.find((s) => s.k === "analysis")?.k || sections[0]?.k);
  const cur = sections.find((s) => s.k === sel) || sections[0];
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { if (innerWidth > 760) input.current?.focus(); const h = (e) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);

  const hits = useMemo(() => {
    const s = q.trim();
    if (!s) return [];
    const pages = searchGuide(s, (k) => !usable(k, isAdmin), glocomHidden()).slice(0, 7);
    const st = !d.secs ? [] : searchInstruments(d, extras, s, "All", { limit: 5 }).filter((r) => r.kind === "sec").slice(0, 4).map((r) => ({ stock: true, id: r.id, label: r.label, sub: r.sub || "Stock page" }));
    const exact = st.find((r) => r.label.split(" · ")[0].toLowerCase() === s.toLowerCase());
    return exact ? [exact, ...pages, ...st.filter((x) => x !== exact)] : [...pages, ...st];
  }, [q, d, extras, isAdmin]);
  useEffect(() => { setHi(0); }, [q]);
  const go = (h, then) => {
    onClose();
    if (h.stock) { navigate(`stock/${h.id}`); if (then) startTour("stock"); return; }
    guideTo(h.key, { step: h.step ?? null, then });
  };
  const ask = () => { onClose(); openAgent(q.trim()); };
  const last = useMemo(() => { try { const h = localStorage.getItem("gq.lastRoute"); if (!h) return null; const r = parseHash(h), k = [...FLAT.keys()].filter((x) => navMatches(x, r)).sort((a, b) => b.length - a.length)[0]; const sec = r.page === "stock" || r.page === "chart" ? d.secById?.get(r.args[0]) : null; return k || sec ? { h, l: sec ? `${sec.symbol}, ${r.page === "chart" ? "Chart Lab" : "stock page"}` : labelOf(k) } : null; } catch { return null; } }, [d.secById]);
  const name = firstName(acct.me);

  return (
    <div className="g-welcome" role="dialog" aria-modal="true" aria-label="Welcome" ref={root} data-nohelp data-notitle>
      <div className="g-top">
        <span className="g-brand"><Ray size={34} spin /> GQ XRayDar</span>
        <span className="g-clock">{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</span>
        <button className="g-skip" onClick={onClose}>{hello ? "Skip to the dashboard" : "Close"} <X size={16} /></button>
      </div>
      <div className="g-main">
        <div className="g-hello">
          <h1>GQ XRayDar</h1>
          <p className="g-tag">{ONE_LINER[0]}<br />{ONE_LINER[1]}</p>
          <Plate d={d} />
        </div>
        <div className="g-ask">
          <h2 className="g-where">{hello ? `${greeting(now)}${name ? `, ${name}` : ""}. Where to?` : "Where to?"}</h2>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a section, a feature or a stock" aria-label="What do you want to work on?"
            onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setHi((x) => Math.min(hits.length, x + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setHi((x) => Math.max(0, x - 1)); } else if (e.key === "Enter" && q.trim()) { e.preventDefault(); if (hits[hi]) go(hits[hi]); else ask(); } }} />
          <CornerDownLeft size={20} aria-hidden />
        </div>
        {q.trim() ? (
          <div className="g-hits">
            {hits.map((h, i) => (
              <div key={(h.key || h.id) + (h.step ?? "")} className={`g-hit ${i === hi ? "on" : ""}`} onMouseEnter={() => setHi(i)}>
                <button className="g-hit-go" onClick={() => go(h)}><span className="ic">{h.stock ? <NavIcon k="stock" /> : <NavIcon k={h.key} />}</span><span><b>{h.label}</b><span className="g-sub">{h.sub}</span></span></button>
                <button className="g-how" onClick={() => (h.stock ? go(h, "tour") : h.step != null ? go(h) : go(h, "tour"))}><CirclePlay size={15} /> Show me</button>
              </div>))}
            <div className={`g-hit ${hi === hits.length ? "on" : ""}`} onMouseEnter={() => setHi(hits.length)}><button className="g-hit-go" onClick={ask}><span className="ic"><NavIcon k="assistant" /></span><span><b>Ask the GQ Agent</b><span className="g-sub">“{q.trim()}”</span></span></button></div>
          </div>
        ) : (
          <div className="g-index">
            <ul className="g-sections">
              {sections.map((s) => <li key={s.k}><button className={s.k === cur.k ? "on" : ""} onMouseEnter={() => innerWidth > 760 && setSel(s.k)} onFocus={() => setSel(s.k)} onClick={() => { if (sel === s.k && !s.kids.length) go({ key: s.k }); else setSel(s.k); }}><span className="ic"><NavIcon k={s.k} size={18} /></span>{s.l}</button></li>)}
            </ul>
            <div className="g-subs">
              {(cur.kids.length ? cur.kids : [{ k: cur.k, l: cur.l }]).map((c) => (
                <div key={c.k} className="g-subrow">
                  <button className="g-subgo" onClick={() => go({ key: c.k })}><b>{c.l}</b><span className="g-sub">{WHAT[c.k] || WHAT[c.k.split("?")[0]] || ""}</span></button>
                  <span className="g-acts"><button className="g-take" onClick={() => go({ key: c.k })}>Take me there</button><button className="g-how" onClick={() => go({ key: c.k }, "tour")}><CirclePlay size={15} /> Show me how</button></span>
                </div>))}
            </div>
          </div>)}
      </div>
      <div className="g-foot">
        {last && hello && <button onClick={() => { onClose(); window.location.hash = last.h; }}>Carry on with {last.l} <ArrowRight size={14} /></button>}
        <button onClick={() => { onClose(); navigate("learn"); }}>All demonstrations</button>
        {!hello && <button onClick={() => { onClose(); startTour(null); }}>Show me how this page works</button>}
        <span className="grow" />
        {marketClock(now).map((m) => <span key={m.name} className={`g-mkt ${m.open ? "open" : ""}`}><i />{m.name} {m.text}</span>)}
      </div>
    </div>
  );
}

/** The main indices of India and the US, one after another: a year of closes as an X-ray plate, the beam passing over it. */
const SLIDE_MS = 6000, SLIDES = "gq.homeIndices"; // the last answer is kept, so the first slide is there at once next time
function useHomeIndices(d) {
  const [list, setList] = useState(() => { try { return JSON.parse(localStorage.getItem(SLIDES)) || []; } catch { return []; } });
  const acct = useAccount(), ok = acct.serverOn && !!acct.session;
  useEffect(() => {
    if (!ok) return undefined;
    let on = true;
    const get = () => { if (!document.hidden) api("GET", "/api/home/indices").then((r) => { if (!on || !r?.indices?.length) return; setList(r.indices); try { localStorage.setItem(SLIDES, JSON.stringify(r.indices)); } catch { /* full */ } }).catch(() => {}); };
    get(); const t = setInterval(get, 30000);
    return () => { on = false; clearInterval(t); };
  }, [ok]);
  // no server (the demo): the indices the app has loaded itself
  useEffect(() => {
    if (acct.serverOn || !d.secs) return undefined;
    let on = true;
    const own = d.secs.filter((x) => x.assetClass === "Index" && !String(x.id).startsWith("h:")).slice(0, 6);
    Promise.all(own.map((x) => loadInstrument(d.api, { kind: "sec", id: x.id }, d).then((y) => ({ id: x.id, name: x.name, market: x.country, closes: (y?.close || []).filter((v) => v > 0).slice(-250) })).catch(() => null))).then((r) => { if (on) setList(r.filter((x) => x?.closes.length > 30)); });
    return () => { on = false; };
  }, [acct.serverOn, d]);
  return list;
}
function Plate({ d }) {
  const list = useHomeIndices(d);
  const [n, setN] = useState(0);
  const [hold, setHold] = useState(false);
  useEffect(() => { if (hold || list.length < 2) return undefined; const t = setTimeout(() => setN((x) => x + 1), SLIDE_MS); return () => clearTimeout(t); }, [n, hold, list.length]);
  if (!list.length) return null;
  const at = ((n % list.length) + list.length) % list.length, x = list[at], c = x.closes;
  const lo = Math.min(...c), hi = Math.max(...c), y = (v) => 8 + (1 - (v - lo) / (hi - lo || 1)) * 74;
  const px = x.live?.price ?? c.at(-1), ch = x.live?.changePct ?? (c.at(-1) / c.at(-2) - 1) * 100, yr = (px / c[0] - 1) * 100;
  return (
    <div className="g-plate" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} role="region" aria-roledescription="slideshow" aria-label="Main indices of India and the US">
      <a key={x.id} className="g-plate-a" href={`#/stock/${x.id}`} onClick={() => window.dispatchEvent(new Event("gqta-guide-close"))} title={`${x.name}: the last year of closes. Click to open it.`}>
        <svg viewBox={`0 0 ${c.length} 100`} preserveAspectRatio="none" aria-hidden>{c.map((v, i) => <line key={i} x1={i + 0.5} x2={i + 0.5} y1={y(v)} y2={100} style={{ opacity: 0.1 + 0.5 * ((v - lo) / (hi - lo || 1)) }} />)}<polyline points={c.map((v, i) => `${i + 0.5},${y(v)}`).join(" ")} /></svg>
        <span className="g-plate-t"><b>{x.name}</b><b className="g-plate-px">{fmtNum(px, px < 100 ? 2 : 0)}</b><span className={ch >= 0 ? "up" : "dn"}>{fmtPct(ch, 2)} {x.live ? "today" : "last session"}</span><span className="g-sub" style={{ margin: 0 }}>{fmtPct(yr, 1)} in a year</span></span>
      </a>
      {list.length > 1 && <div className="g-dots"><button onClick={() => setN(at - 1)} aria-label="Previous index"><ArrowLeft size={14} /></button>{list.map((z, i) => <button key={z.id} className={`g-dot ${i === at ? "on" : ""}`} onClick={() => setN(i)} aria-label={z.name} title={z.name}><i /></button>)}<button onClick={() => setN(at + 1)} aria-label="Next index"><ArrowRight size={14} /></button></div>}
    </div>
  );
}

/* ------------------------------------------------ demonstration ------------------------------------------------ */
// Two ways to go through a page (owner, 24 Dec 2026):
//   Do it with me   Ray uses each control, puts it back, and then it is the person's turn. Next stays shut until it is done.
//   Watch           Ray goes through everything by himself, one after another, the controls inside every tab included.
const secsFor = (t) => Math.max(2600, 900 + t.length * 34);
const clean = (t) => String(t || "").replace(/ⓘ/g, "").replace(/\s+/g, " ").trim();
const FRAME = "^.hm-host";

/** Every control on the screen that the script has not covered yet, as steps. `seen` remembers what has been taken. */
function controlsHere(seen, script, max = 40) {
  const out = [], root = document.querySelector(".content");
  const told = (script || []).flatMap((x) => (x.target || "").split("||")).map((t) => /^\s*(tab|btn|lab|in|seg|opt):(.+)$/.exec(t)?.[2].trim().toLowerCase()).filter(Boolean);
  if (!root) return out;
  const css = ".tabs button, .seg, .scanner-tabs, .layout-toggle, label.lbl-ctl, label.chk, input[type=search], input[type=text], input:not([type]), .tbl-wrap, .tvwrap, .btn";
  for (const el of root.querySelectorAll(css)) {
    if (out.length >= max) break;
    if (el.closest(".backbar, .g-tour, .dropdown, [hidden]") || el.disabled) continue;
    const r = el.getBoundingClientRect(); if (r.width < 8 || r.height < 8) continue;
    const isTab = el.matches(".tabs button"), inSeg = !el.matches(".seg") && el.closest(".seg, .scanner-tabs, .layout-toggle");
    if (inSeg || (el.matches("input") && el.closest("label.lbl-ctl, label.chk")) || el.closest("td")) continue;
    const label = clean(el.matches("input") ? el.placeholder : el.matches(".seg, .scanner-tabs, .layout-toggle") ? [...el.querySelectorAll("button")].map((b) => clean(b.innerText)).filter(Boolean).slice(0, 4).join(", ") : el.matches(".tbl-wrap") ? el.querySelector(".tbl-title, h3")?.innerText || "The table" : el.matches(".tvwrap") ? "The chart" : el.matches("label") ? clean(el.innerText).split("\n")[0].slice(0, 46) : el.innerText).slice(0, 60);
    if (!label || !/[\p{L}\p{N}]/u.test(label)) continue;
    const id = `${isTab ? "tab" : el.tagName}:${label.toLowerCase()}`;
    if (seen.has(id)) continue; seen.add(id);
    if (label.toLowerCase().split(", ").some((l) => told.some((t) => l === t || (t.length > 3 && l.startsWith(t))))) continue; // the script has done this one
    const hid = el.dataset.help || el.querySelector("[data-help]")?.dataset.help, e = hid && !hid.startsWith("fb:") ? helpEntry(hid, label) : null;
    const act = isTab ? "click" : el.matches(".btn") ? (RISKY.test(label) || el.tagName === "A" ? "point" : "toggle") : null;
    out.push({ el, find: isTab ? `tab:${label}` : null, act, title: e?.title || label, body: e ? `${e.what} ${e.how || ""}`.trim() : isTab ? `Opens ${label}.` : el.matches(".tbl-wrap") ? "Press a heading to sort by it. Press it again to turn the order round." : el.matches(".tvwrap") ? "Scroll to zoom, drag to go back in time, move over it to read a day." : el.matches(".seg, .scanner-tabs, .layout-toggle") ? "Pick one. The page changes straight away." : act === "point" ? "This one saves, sends or starts something, so Ray does not press it for you." : "Try it and see what changes.", extra: true });
  }
  return out;
}

function Player({ d, route, tour, prefs, setPrefs, onClose }) {
  const stock = useMemo(() => demoStock(d), [d]);
  const T = TOURS[tour.key];
  const name = labelOf(tour.key);
  const [seen] = useState(() => new Set());
  const [mode, setMode] = useState(tour.only ? "do" : null); // null = the first card asks, then "do" or "watch"
  const [paused, setPaused] = useState(false);
  const [steps, setSteps] = useState(() => {
    const help = helpEntry(`page:${T?.help || tour.key.split("?")[0]}`) || helpEntry(`page:${tour.key}`);
    const own = (T?.steps || []).filter((x) => !(glocomHidden() && /GLOCOM|LOCOM/i.test(`${x.title} ${x.body} ${x.target}`)));
    if (tour.only) return own.length ? own : [{ target: "title", title: name, body: help?.what || "", act: "point" }];
    return [{ target: `title || ${FRAME}:not([hidden]) || ^.bb-where`, title: name, body: help ? `${help.what} ${help.why}` : WHAT[tour.key] || "", intro: true }, ...own, { end: true }];
  });
  const [i, setI] = useState(() => Math.max(0, Math.min(tour.i, steps.length - 1)));
  const s = steps[Math.min(i, steps.length - 1)];
  const fill = useCallback((t) => String(t || "").replaceAll("{sym}", stock?.symbol || "RELIANCE").replaceAll("{name}", stock?.name || "the company").replaceAll("{id}", stock?.id || ""), [stock]);
  const [box, setBox] = useState(null);     // the lit area
  const [hand, setHand] = useState(null);   // the pointer
  const [tap, setTap] = useState(0);
  const [st, setSt] = useState({ s: "seek" }); // seek, missing, show, you, done + what the thing is
  const [again, setAgain] = useState(0);
  const [startPage] = useState(() => routeOf(tour.key, stock));
  const solo = mode === "watch";
  const text = s.end ? "" : fill(s.body);

  // nothing on the account yet: an example to go through, taken away again at the end (lib/guide/example.js)
  useEffect(() => { document.body.classList.add("g-touring"); makeExample(tour.key, d); return () => { document.body.classList.remove("g-touring"); clearExample(); }; }, [tour.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // what the demonstration changes on your own charts is put back when it ends
  const kept = useRef(null), touched = useRef(false);
  useEffect(() => {
    if (T?.keep && !kept.current) kept.current = T.keep.map((k) => [k, load(k, undefined)]);
    return () => { if (kept.current && touched.current) for (const [k, v] of kept.current) { if (v !== undefined && JSON.stringify(load(k, undefined)) !== JSON.stringify(v)) save(k, v); } };
  }, [T]);
  useEffect(() => { if (!navMatches(startPage, parseHash()) && !tour.only) navigate(startPage); }, [tour.only, startPage]);

  // one step at a time: find it, light it, Ray does it, the person does it (lib/guide/runner.js)
  useEffect(() => {
    setSt({ s: "seek" }); setTap(0);
    if (s.end || s.intro) { // these two have nothing to do: the title is lit, that is all
      setHand(null); setSt({ s: "done" });
      if (s.end) { setBox(null); return undefined; }
      return runStep({ find: () => findTarget(s.target), act: "point", show: false, calm: calm(), onBox: setBox, onHand: () => {}, onState: () => {} });
    }
    if (!mode) return undefined;
    touched.current = true;
    // choosing "2 charts" opens another page, and "1 chart" there does not lead back to where we were: go back ourselves
    if (/^seg:1 chart/.test(steps[i - 1]?.target || "") && !navMatches(startPage.split("?")[0], parseHash())) navigate(startPage);
    const opt = { act: s.act ? fill(s.act) : null, show: prefs.demo !== false || again > 0, solo, calm: calm(), sample: /name|title/i.test(s.target || "") ? "My first one" : stock?.symbol || "RELIANCE" };
    const on = { onBox: setBox, onHand: (h) => { setHand(h); if (h.tap) setTap((t) => t + 1); }, onState: (x, info) => setSt({ s: x, ...info }) };
    if (s.target?.startsWith("hm:")) return runInFrame({ ...opt, target: fill(s.target.slice(3)) }, on);
    const prev = steps[i - 1]; let k = 0;
    return runStep({ ...opt, ...on, el: s.el, find: () => {
      const el = findTarget(fill(s.find || s.target));
      // the list under a search box closes when it loses the keyboard: open it again
      if (!el && s.target?.includes(".dropdown") && prev?.act?.startsWith("type ") && ++k % 5 === 4) { const f = findTarget(fill(prev.target)); if (f) { f.blur(); typeInto(f, f.value || fill(prev.act.slice(5))); } }
      return el;
    } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, s, mode, again, prefs.demo]);

  useEffect(() => { window.__gqStep = { key: tour.key, i, n: steps.length, state: st.s, kind: st.kind, target: s.target, title: s.title, end: !!s.end, intro: !!s.intro, solo }; }, [tour.key, i, steps.length, st, s, solo]); // read by the headless check
  const go = useCallback((n) => setI(Math.max(0, Math.min(steps.length - 1, n))), [steps.length]);
  const done = st.s === "done";
  // a tab was opened: what is inside it comes next (when watching, or after "every other control")
  const deep = useRef(false);
  const next = useCallback(() => {
    if (!s.end && !s.intro && (solo || deep.current) && (s.act === "click" || /^tab:/.test(s.target || "")) && !s.target?.startsWith("hm:")) {
      const more = controlsHere(seen, T?.steps, solo ? 6 : 10);
      if (more.length) { setSteps((L) => [...L.slice(0, i + 1), ...more, ...L.slice(i + 1)]); setI(i + 1); return; }
    }
    go(i + 1);
  }, [s, solo, i, go, T, seen]);
  const rest = () => { deep.current = true; const more = controlsHere(seen, T?.steps); if (!more.length) return false; setSteps((L) => [...L.slice(0, -1), ...more, L.at(-1)]); setI(steps.length - 1); return true; };
  // done: a moment to see the tick, then on. Watching: long enough to read
  useEffect(() => {
    if (s.end || s.intro || paused || st.s === "seek" || st.s === "show" || st.s === "you") return undefined;
    if (st.s === "missing" && !solo) return undefined;
    const t = setTimeout(next, solo ? (st.s === "missing" ? 300 : secsFor(text)) : 1150);
    return () => clearTimeout(t);
  }, [st.s, s, solo, paused, next, text]);
  // watching: the scripted part is over, carry on with everything else on the page, once
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!s.end) return undefined;
    const was = load("guide.done", {}) || {}; if (!was[tour.key]) save("guide.done", { ...was, [tour.key]: Date.now() });
    const t = setTimeout(() => { if (solo && !deep.current && tour.key !== "heatmap" && rest()) return; setLeft(tour.key === "heatmap" ? 0 : controlsHere(new Set(seen), T?.steps).length); }, 350);
    return () => clearTimeout(t);
  }, [s, tour.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = useCallback(() => { stopSpeaking(); onClose(); }, [onClose]);
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true);
  }, [close]);
  // read aloud
  useEffect(() => { if (!prefs.voice || s.end) return undefined; speak(`${fill(s.title)}. ${text}`, { lang: load("agent.voiceLang", "en-IN") }); return () => stopSpeaking(); }, [i, prefs.voice, text]); // eslint-disable-line react-hooks/exhaustive-deps

  const away = !tour.only && startPage.split("/")[0].split("?")[0] !== route.page && !navMatches(startPage.split("?")[0], { ...route, query: {} }) && !(T?.also || []).includes(route.page);
  // the card sits where it covers the least of what is lit; drag it by its top to put it anywhere
  const cardRef = useRef(null);
  const [size, setSize] = useState({ w: 380, h: 230 });
  const [moved, setMoved] = useState(null);
  useEffect(() => { const e = cardRef.current; if (e) { const r = { w: e.offsetWidth, h: e.offsetHeight }; if (Math.abs(r.w - size.w) > 2 || Math.abs(r.h - size.h) > 2) setSize(r); } }); // eslint-disable-line react-hooks/exhaustive-deps
  const lit = useMemo(() => (box ? { x: Math.round(box.x - 6), y: Math.round(Math.max(box.y - 6, 4)), w: Math.round(Math.min(box.w + 12, innerWidth - 8)), h: Math.round(Math.min(box.h + 12, innerHeight - 12)) } : null), [box]);
  const listH = s.act?.startsWith("type ") ? 300 : 0; // typing opens a list under the box: keep the card off it
  const auto = useMemo(() => placeCard(lit && listH ? { ...lit, h: lit.h + listH } : lit, size), [lit, size, listH]);
  const pos = moved && !auto.phone ? { left: Math.max(4, Math.min(innerWidth - size.w - 4, moved.x)), top: Math.max(4, Math.min(innerHeight - 60, moved.y)) } : auto;
  const grab = (e) => {
    if (auto.phone || e.target.closest("button")) return;
    const r = cardRef.current.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const mv = (m) => setMoved({ x: m.clientX - dx, y: m.clientY - dy }), up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };
  const look = lit ? (Math.atan2(lit.y + lit.h / 2 - (pos.top + 30), lit.x + lit.w / 2 - (pos.left + 30)) * 180) / Math.PI : 0;
  const start = (m) => { if (tour.key === "heatmap") tellFrame({ type: "gq-open", tab: d.settings.market === "US" ? "us" : "india" }); setMode(m); setPaused(false); setI(1); };
  const lights = s.intro || (mode && !s.end);

  return (
    <div className="g-tour" data-nohelp data-notitle>
      {lit && lights ? <div className={`g-light ${st.s === "you" ? "you" : ""} ${done && !s.intro ? "ok" : ""}`} style={{ transform: `translate(${lit.x}px, ${lit.y}px)`, width: lit.w, height: lit.h }} /> : <div className="g-dark" />}
      {lit && hand && lights && !s.intro && (solo || st.s === "show") && <div className="g-hand" style={{ transform: `translate(${hand.x}px, ${hand.y}px)` }}><svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 3l16 7.2-6.8 2.3L10.6 20z" className="g-hand-p" /></svg>{tap > 0 && <i key={tap} className="g-ripple" />}</div>}
      <div className="g-card" ref={cardRef} style={auto.phone ? undefined : { left: pos.left, top: pos.top }} role="dialog" aria-live="polite" aria-label={`Demonstration: ${name}`}
        onMouseDown={(e) => { if (!e.target.closest("button")) e.preventDefault(); }}>
        <div className="g-card-top" onPointerDown={grab} title="Drag to move this card"><Ray size={36} talking={prefs.voice} look={look} /><div className="g-card-name">{name}</div>{!s.end && <span className="g-count">{Math.min(i + 1, steps.length - (tour.only ? 0 : 1))} of {steps.length - (tour.only ? 0 : 1)}</span>}<button className="g-x" onClick={close} aria-label="End the demonstration"><X size={17} /></button></div>
        <div className="g-bar"><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
        {away ? <><b className="g-title">You've moved to another page</b><p>This demonstration is about {name}.</p><div className="g-btns"><button className="btn" onClick={close}>End</button><button className="btn g-next" onClick={() => navigate(startPage)}>Go back to it</button></div></>
          : s.intro ? <><b className="g-title">{s.title}</b><p>{text}</p>
            <div className="g-btns wrap"><button className="btn g-next" onClick={() => start("do")}><MousePointer2 size={15} /> Do it with me</button><button className="btn" onClick={() => start("watch")}><Play size={15} /> Watch Ray do it all</button></div></>
          : s.end ? <><b className="g-title">That's {name}</b><p>{left ? `There ${left === 1 ? "is one more control" : `are ${left} more controls`} on the screen now.` : "You have been through everything on it."}</p>
            <div className="g-btns wrap">{left > 0 && <button className="btn g-next" onClick={() => rest()}><ListTree size={15} /> Carry on with the rest</button>}<button className="btn" onClick={() => { deep.current = false; setSteps((L) => L.filter((x) => !x.extra)); setMode(solo ? "do" : "watch"); setI(1); }}>{solo ? "Now do it with me" : "Watch Ray do it all"}</button><button className={`btn ${left ? "" : "g-next"}`} onClick={close}>Finish</button></div></>
          : <><b className="g-title">{fill(s.title)}</b><p>{text}</p>
            {st.s === "missing" ? <p className="g-miss">{T?.empty || "This part isn't on the screen right now. It shows once the page has something to put in it."}</p>
              : !solo && <p className={`g-turn ${st.s}`} role="status">{done ? <><Check size={16} /> Done</> : st.s === "you" ? <><MousePointer2 size={16} /> Your turn. {askFor(st.kind, st.label, st.kind === "type" && s.act ? fill(s.act.slice(5)) : "", st.part)}</> : st.s === "show" ? "Watch first, then it's your turn." : "One moment."}</p>}
            <div className="g-btns">
              <button className="btn" onClick={() => go(i - 1)} disabled={i <= (tour.only ? 0 : 1)} aria-label="Previous step"><ArrowLeft size={16} /></button>
              {solo ? <button className="btn g-next" onClick={() => setPaused(!paused)}>{paused ? <><Play size={15} /> Carry on</> : <><Pause size={15} /> Pause</>}</button>
                : st.s === "missing" ? <button className="btn g-next" onClick={next}>Skip this one <ArrowRight size={16} /></button>
                : <button className="btn g-next" onClick={next} disabled={!done} title={done ? "" : "Do the step first"}>Next <ArrowRight size={16} /></button>}
              {!solo && st.s === "you" && <button className="btn" onClick={() => setAgain(again + 1)}>Show me again</button>}
              <span className="grow" />
              <button className="g-ico" onClick={() => setPrefs({ voice: !prefs.voice })} aria-pressed={prefs.voice} title={prefs.voice ? "Stop reading aloud" : "Read aloud"}>{prefs.voice ? <Volume2 size={16} /> : <VolumeX size={16} />}</button>
              {!solo && <button className="g-ico" onClick={() => { setMode("watch"); setPaused(false); }} title="Let Ray do the rest by himself"><Play size={16} /></button>}
              {solo && <button className="g-ico" onClick={() => { setMode("do"); setPaused(false); }} title="I'll do it myself"><MousePointer2 size={16} /></button>}
            </div></>}
      </div>
    </div>
  );
}

/** A step inside the heatmap, which is a page of its own in a frame: it runs the same runner and tells us where things are. */
const hmFrame = () => document.querySelector(".hm-host:not([hidden]) iframe");
const tellFrame = (m) => { const w = hmFrame(); if (w) try { w.contentWindow.postMessage(m, new URL(w.src).origin); } catch { /* not loaded yet */ } };
function runInFrame(step, { onBox, onHand, onState }) {
  const id = `${Date.now()}.${Math.random()}`;
  let heard = false;
  const at = (b) => { const w = hmFrame(); if (!w || !b) return null; const r = w.getBoundingClientRect(), k = r.width / (w.offsetWidth || r.width); return { ...b, x: r.left + b.x * k, y: r.top + b.y * k, ...(b.w != null ? { w: b.w * k, h: b.h * k } : {}) }; };
  const h = (e) => {
    const m = e.data; if (m?.type !== "hm-guide" || m.id !== id || e.source !== hmFrame()?.contentWindow) return;
    heard = true;
    if ("box" in m) onBox(at(m.box)); if (m.hand) onHand(at(m.hand)); if (m.state) onState(m.state, m.info || {});
  };
  window.addEventListener("message", h);
  const ask = () => tellFrame({ type: "gq-guide", id, step });
  ask(); const again = setInterval(() => { if (!heard) ask(); else clearInterval(again); }, 700);
  const late = setTimeout(() => { if (!heard) onState("missing", {}); }, 15000);
  return () => { clearInterval(again); clearTimeout(late); window.removeEventListener("message", h); tellFrame({ type: "gq-guide-stop", id }); };
}

function placeCard(b, { w, h }) {
  if (innerWidth <= 760) return { phone: true, left: 0, top: innerHeight - h };
  const M = 16, W = innerWidth, H = innerHeight;
  if (!b) return { left: (W - w) / 2, top: Math.max(M, (H - h) / 2) };
  const cx = Math.max(M, Math.min(b.x, W - w - M)), cy = Math.max(M, Math.min(b.y, H - h - M));
  if (b.y + b.h + M + h < H - 4) return { left: cx, top: b.y + b.h + M };
  if (b.x + b.w + M + w < W - 4) return { left: b.x + b.w + M, top: cy };
  if (b.y - M - h > 4) return { left: cx, top: b.y - M - h };
  if (b.x - M - w > 4) return { left: b.x - M - w, top: cy };
  return { left: W - w - 28, top: H - h - 28 }; // the lit part fills the screen: sit in its corner
}
