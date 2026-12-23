// Ray, the guide (owner, 24 Dec 2026). Three things in one place:
//   Welcome     greets you by the time of day, asks what you want to work on; pick a section or type it
//   Take me     shows where the page sits in the menu, then opens it
//   Show me     a step-by-step demonstration of any page: a pointer moves, presses and types on the real page
// The words live in lib/guide/tours.js; the page's own ⓘ text opens every demonstration, so nothing is said twice.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, ArrowRight, ArrowLeft, CirclePlay, Volume2, VolumeX, MousePointer2, CornerDownLeft, Play, Pause, ListTree } from "lucide-react";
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
import { findTarget, typeInto, press } from "../lib/guide/find.js";
import { TOURS, tourKeyFor, searchGuide, routeOf } from "../lib/guide/tours.js";
import { loadInstrument } from "../lib/series.js";
import { useLiveQuotes } from "../lib/live.js";
import { fmtNum, fmtPct } from "../lib/format.js";
import { speak, stopSpeaking } from "../lib/voice.js";
import { marketClock } from "../lib/guide/clock.js";
import "./guide.css";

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
  const [open, setOpen] = useState(null);   // {q, hello} the welcome screen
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
    if (prefs.welcome === "full" && !window.__gqDeepLink) setOpen({ q: "", hello: true }); else setCard(true);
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
  useEffect(() => { if (!here) return undefined; const t = setTimeout(() => setHere(null), 9000); return () => clearTimeout(t); }, [here]);

  if (!ready) return null;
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
  const extras = useExtras(d.api);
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
    const st = searchInstruments(d, extras, s, "All", { limit: 5 }).filter((r) => r.kind === "sec").slice(0, 4).map((r) => ({ stock: true, id: r.id, label: r.label, sub: r.sub || "Stock page" }));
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
        <span className="g-brand"><Ray size={30} /> GQ XRayDar</span>
        <span className="g-clock">{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</span>
        <button className="g-skip" onClick={onClose}>{hello ? "Skip to the dashboard" : "Close"} <X size={16} /></button>
      </div>
      <div className="g-main">
        <div className="g-hello">
          <h1>{hello ? <>{greeting(now)}{name ? <>,<br />{name}.</> : "."}</> : "Where to?"}</h1>
          <p>{hello ? "What do you want to work on?" : "Pick a section, or type what you need. I'll take you there or show you how it works."}</p>
          <Plate d={d} />
        </div>
        <div className="g-ask">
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

/** The market as an X-ray plate: a year of closes as hairlines, a beam passing over them. */
function Plate({ d }) {
  const sec = useMemo(() => { const us = d.settings.market === "US"; const list = us ? ["^GSPC", "I:SPX"] : ["NIFTY 50"]; return d.secs.find((s) => s.assetClass === "Index" && list.includes(s.symbol)) || d.secs.find((s) => s.assetClass === "Index" && !String(s.id).startsWith("h:")) || null; }, [d.secs, d.settings.market]);
  const [c, setC] = useState(null);
  useEffect(() => { let on = true; if (sec) loadInstrument(d.api, { kind: "sec", id: sec.id }, d).then((x) => { if (on) setC((x?.close || []).filter((v) => v > 0).slice(-250)); }).catch(() => {}); return () => { on = false; }; }, [sec, d]);
  const live = useLiveQuotes(sec ? [sec.id] : []).quotes[sec?.id];
  if (!sec || !c || c.length < 30) return null;
  const lo = Math.min(...c), hi = Math.max(...c), y = (v) => 8 + (1 - (v - lo) / (hi - lo || 1)) * 74;
  const px = live?.price ?? c.at(-1), ch = live?.changePct ?? (c.at(-1) / c.at(-2) - 1) * 100, yr = (px / c[0] - 1) * 100;
  return (
    <a className="g-plate" href={`#/stock/${sec.id}`} onClick={() => window.dispatchEvent(new Event("gqta-guide-close"))} title={`${sec.name}: the last year of closes`}>
      <svg viewBox={`0 0 ${c.length} 100`} preserveAspectRatio="none" aria-hidden>{c.map((v, i) => <line key={i} x1={i + 0.5} x2={i + 0.5} y1={y(v)} y2={100} style={{ opacity: 0.1 + 0.5 * ((v - lo) / (hi - lo || 1)) }} />)}<polyline points={c.map((v, i) => `${i + 0.5},${y(v)}`).join(" ")} /></svg>
      <span className="g-plate-t"><b>{sec.name.replace(/ \([A-Z]{3}\)$/, "")}</b><b className="g-plate-px">{fmtNum(px, 0)}</b><span className={ch >= 0 ? "up" : "dn"}>{fmtPct(ch, 2)} today</span><span className="g-sub" style={{ margin: 0 }}>{fmtPct(yr, 1)} in a year</span></span>
    </a>
  );
}

/* ------------------------------------------------ demonstration ------------------------------------------------ */
const secsFor = (t) => Math.max(4200, 1600 + t.length * 52);

/** Everything on the screen that has an explainer, as steps: "Explain everything here". */
function stepsFromScreen() {
  const out = [], seen = new Set(), H = innerHeight;
  for (const el of document.querySelectorAll(".content .tabs button, .content .page-head h1, .content h2, .content h3, .content .kpi .l, .content .lbl-ctl, .content .seg button.on, .content th[data-help]")) {
    const id = el.dataset.help; if (!id || id.startsWith("page:") || id.startsWith("fb:") || seen.has(id) || !el.offsetParent) continue;
    const e = helpEntry(id, el.dataset.helpLabel); if (!e) continue;
    seen.add(id); out.push({ el, title: e.title, body: `${e.what} ${e.how || ""}`.trim(), y: el.getBoundingClientRect().top });
    if (out.length >= 40) break;
  }
  return out.sort((a, b) => Math.round(a.y / (H / 4)) - Math.round(b.y / (H / 4)));
}

function Player({ d, route, tour, prefs, setPrefs, onClose }) {
  const stock = useMemo(() => demoStock(d), [d]);
  const T = TOURS[tour.key];
  const name = labelOf(tour.key);
  const [auto, setAuto] = useState(false);
  const [screen, setScreen] = useState(null);
  const steps = useMemo(() => {
    if (screen) return screen;
    const help = helpEntry(`page:${T?.help || tour.key.split("?")[0]}`) || helpEntry(`page:${tour.key}`);
    const own = (T?.steps || []).filter((s) => !(glocomHidden() && /GLOCOM|LOCOM/i.test(`${s.title} ${s.body} ${s.target}`)));
    if (tour.only) return own.length ? own : [{ target: "title", title: name, body: help?.what || "" }];
    return [{ target: "title || ^.hm-host:not([hidden]) || ^.bb-where", title: name, body: help ? `${help.what} ${help.why}` : WHAT[tour.key] || "", intro: true }, ...own, { target: null, title: "That's the whole page", body: "Try it yourself now, or let me explain every label you can see on the screen.", end: true }];
  }, [T, tour.key, tour.only, name, screen]);
  const [i, setI] = useState(() => Math.max(0, Math.min(tour.i, steps.length - 1)));
  const s = steps[Math.min(i, steps.length - 1)];
  const fill = (t) => String(t || "").replaceAll("{sym}", stock?.symbol || "RELIANCE").replaceAll("{name}", stock?.name || "the company").replaceAll("{id}", stock?.id || "");
  const [box, setBox] = useState(null);     // the lit area
  const [hand, setHand] = useState(null);   // the pointer
  const [tap, setTap] = useState(0);
  const [miss, setMiss] = useState(false);
  const [seek, setSeek] = useState(0);      // the page redrew and the lit thing went away: look for it again
  const elRef = useRef(null), acted = useRef(new Set());
  const [startPage] = useState(() => routeOf(tour.key, stock));

  // what the demonstration changes on your own charts is put back when it ends
  const kept = useRef(null);
  useEffect(() => {
    if (T?.keep && !kept.current) kept.current = T.keep.map((k) => [k, load(k, undefined)]);
    return () => { if (kept.current && acted.current.size) for (const [k, v] of kept.current) { if (v !== undefined && JSON.stringify(load(k, undefined)) !== JSON.stringify(v)) save(k, v); } };
  }, [T]);
  useEffect(() => { if (!navMatches(startPage, parseHash()) && !tour.only) navigate(startPage); }, [tour.only, startPage]);

  // find, light up, move the pointer, and (in a demonstration) press or type
  useEffect(() => {
    let on = true;
    setMiss(false);
    (async () => {
      let el = s.el?.isConnected ? s.el : null;
      if (!s.end) for (let k = 0; k < (s.target?.startsWith("title") ? 40 : 22) && on && !el; k++) { el = findTarget(fill(s.target)); if (!el) { const p = steps[i - 1]; if (k === 3 && s.target?.includes(".dropdown") && p?.act?.startsWith("type ")) { const f = findTarget(fill(p.target)); if (f) { f.blur(); typeInto(f, fill(p.act.slice(5))); } } await wait(180); } }
      if (!on) return;
      elRef.current = el;
      if (!el) { setBox(null); setHand(null); setMiss(!s.end && !!s.target && s.target !== "-" && !acted.current.has(i)); return; } // pressed and gone: it did its job
      const r0 = el.getBoundingClientRect(), H = innerHeight;
      if (r0.top < 90 || r0.bottom > H - 40) el.scrollIntoView({ block: r0.height > H * 0.6 ? "start" : "center", behavior: calm() ? "auto" : "smooth" });
      await wait(calm() ? 30 : 380);
      if (!on || !el.isConnected) return;
      const r = el.getBoundingClientRect();
      setHand({ x: r.left + Math.min(r.width * 0.6, r.width - 10, 220), y: r.top + Math.min(r.height * 0.6, 46) });
      if (!s.act || !prefs.demo || acted.current.has(i)) return;
      await wait(900);
      if (!on || !el.isConnected) return;
      acted.current.add(i); setTap((t) => t + 1);
      await wait(180);
      if (s.act === "click") press(el);
      else if (s.act.startsWith("type ")) { const text = fill(s.act.slice(5)); for (let k = 1; k <= text.length && on; k++) { typeInto(el, text.slice(0, k)); await wait(calm() ? 0 : 70); } }
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, s, prefs.demo, seek]);

  // the light follows the thing it is on (scrolling, loading, resizing)
  useEffect(() => {
    let raf, last = "";
    const loop = () => {
      const el = elRef.current;
      if (el && el.isConnected && !s.end) { const r = el.getBoundingClientRect(), P = 6, b = [r.left - P, Math.max(r.top - P, 4), Math.min(r.width + 2 * P, innerWidth - 8), Math.min(r.height + 2 * P, innerHeight - 12)].map(Math.round); const k = b.join(); if (k !== last && r.width) { last = k; setBox({ x: b[0], y: b[1], w: b[2], h: b[3] }); } }
      else if (last) { last = ""; setBox(null); }
      if (el && !el.isConnected && !s.end) { elRef.current = null; setSeek((n) => n + 1); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [s]);

  const lastStep = i >= steps.length - 1;
  // Next before the pointer has pressed: press first, so the following steps have something to show
  const next = useCallback(async () => {
    const at = i, st = steps[at];
    if (st?.act && prefs.demo && !acted.current.has(at)) {
      acted.current.add(at);
      const el = st.el?.isConnected ? st.el : findTarget(fill(st.target));
      if (el) { setTap((t) => t + 1); if (st.act === "click") press(el); else typeInto(el, fill(st.act.slice(5))); await wait(220); }
    }
    setI(Math.min(steps.length - 1, at + 1));
  }, [i, steps, prefs.demo]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = useCallback(() => setI((x) => Math.max(0, x - 1)), []);
  const close = useCallback(() => { stopSpeaking(); onClose(); }, [onClose]);
  useEffect(() => { if (s.end) { const done = load("guide.done", {}) || {}; if (!done[tour.key]) save("guide.done", { ...done, [tour.key]: Date.now() }); } }, [s, tour.key]);
  useEffect(() => {
    const h = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") && !acted.current.has(i);
      if (e.key === "Escape") { e.stopPropagation(); close(); } else if (!typing && e.key === "ArrowRight") { e.preventDefault(); next(); } else if (!typing && e.key === "ArrowLeft") { e.preventDefault(); back(); }
    };
    window.addEventListener("keydown", h, true); return () => window.removeEventListener("keydown", h, true);
  }, [next, back, close, i]);
  // read aloud
  const text = fill(s.body);
  useEffect(() => { if (!prefs.voice) return undefined; speak(`${fill(s.title)}. ${text}`, { lang: load("agent.voiceLang", "en-IN") }); return () => stopSpeaking(); }, [i, prefs.voice, text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!auto || lastStep) { if (lastStep) setAuto(false); return undefined; } const t = setTimeout(next, secsFor(text) + (s.act ? 1200 : 0)); return () => clearTimeout(t); }, [auto, i, lastStep, text, next, s]);

  const away = !tour.only && !screen && startPage.split("/")[0].split("?")[0] !== route.page && !navMatches(startPage.split("?")[0], { ...route, query: {} }) && !(T?.also || []).includes(route.page);
  // the card sits where it covers the least of what is lit
  const cardRef = useRef(null);
  const [size, setSize] = useState({ w: 380, h: 230 });
  useEffect(() => { const e = cardRef.current; if (e) { const r = { w: e.offsetWidth, h: e.offsetHeight }; if (Math.abs(r.w - size.w) > 2 || Math.abs(r.h - size.h) > 2) setSize(r); } }); // eslint-disable-line react-hooks/exhaustive-deps
  // typing opens a list under the box: keep the card off it
  const listH = s.act?.startsWith("type ") ? 300 : 0;
  const pos = useMemo(() => placeCard(box && listH ? { ...box, h: box.h + listH } : box, size), [box, size, listH]);
  const look = box ? (Math.atan2(box.y + box.h / 2 - (pos.top + 30), box.x + box.w / 2 - (pos.left + 30)) * 180) / Math.PI : 0;

  return (
    <div className="g-tour" data-nohelp data-notitle onMouseDown={(e) => e.preventDefault()}>
      {box ? <div className="g-light" style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h }} /> : <div className="g-dark" />}
      {box && hand && <div className="g-hand" style={{ transform: `translate(${hand.x}px, ${hand.y}px)` }}><svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 3l16 7.2-6.8 2.3L10.6 20z" className="g-hand-p" /></svg>{tap > 0 && <i key={tap} className="g-ripple" />}</div>}
      <div className="g-card" ref={cardRef} style={pos.phone ? undefined : { left: pos.left, top: pos.top }} role="dialog" aria-live="polite" aria-label={`Demonstration: ${name}`}>
        <div className="g-card-top"><Ray size={36} talking={prefs.voice} look={look} /><div className="g-card-name">{screen ? `Everything on ${name}` : name}</div><span className="g-count">{Math.min(i + 1, steps.length)} of {steps.length}</span><button className="g-x" onClick={close} aria-label="End the demonstration"><X size={17} /></button></div>
        <div className="g-bar"><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
        {away ? <><b className="g-title">You've moved to another page</b><p>This demonstration is about {name}.</p><div className="g-btns"><button className="btn" onClick={close}>End</button><button className="btn g-next" onClick={() => navigate(startPage)}>Go back to it</button></div></> : <>
          <b className="g-title">{fill(s.title)}</b>
          <p>{text}</p>
          {miss && <p className="g-miss">{T?.empty || "This part isn't on the screen right now. It shows once the page has something to put in it."}</p>}
          {s.end ? (
            <div className="g-btns wrap"><button className="btn" onClick={() => { const list = stepsFromScreen(); if (list.length) { setScreen(list); setI(0); } else close(); }}><ListTree size={15} /> Explain every label</button><button className="btn" onClick={() => { acted.current = new Set(); setI(0); }}>Watch again</button><button className="btn g-next" onClick={close}>Try it myself</button></div>
          ) : (
            <div className="g-btns">
              <button className="btn" onClick={back} disabled={i === 0} aria-label="Previous step"><ArrowLeft size={16} /></button>
              <button className="btn g-next" onClick={lastStep ? close : next}>{lastStep ? "Done" : "Next"} {!lastStep && <ArrowRight size={16} />}</button>
              <span className="grow" />
              <button className="g-ico" onClick={() => setAuto(!auto)} aria-pressed={auto} title={auto ? "Pause" : "Play all steps by themselves"}>{auto ? <Pause size={16} /> : <Play size={16} />}</button>
              <button className="g-ico" onClick={() => setPrefs({ voice: !prefs.voice })} aria-pressed={prefs.voice} title={prefs.voice ? "Stop reading aloud" : "Read aloud"}>{prefs.voice ? <Volume2 size={16} /> : <VolumeX size={16} />}</button>
              <button className="g-ico" onClick={() => setPrefs({ demo: !prefs.demo })} aria-pressed={prefs.demo} title={prefs.demo ? "Ray presses the buttons. Click to press them yourself." : "You press the buttons. Click to let Ray do it."}><MousePointer2 size={16} /></button>
            </div>)}
        </>}
      </div>
    </div>
  );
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
