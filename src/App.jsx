import { EmptyFilm } from "./components/Film.jsx";
import { StorageNotice } from "./components/PrivacySettings.jsx";
import HelpLayer from "./components/HelpLayer.jsx";
import { FontSizer } from "./components/FontSizer.jsx";
import { SendToChatButton } from "./components/SendToChat.jsx";
import { Fragment, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { isHidden, HIDE_VOICE } from "./lib/features.js";
import { DataWindow } from "./components/DataWindow.jsx";
import { Tickers } from "./components/Tickers.jsx";
import { DataProvider, useData } from "./data/store.jsx";
import { useRoute, navigate, href } from "./lib/router.js";
import { parseCommand } from "../engine/nl.js";
import { isTilesCommand } from "../engine/tiles.js";
import { Loading } from "./components/ui.jsx";
import { usePersistent } from "./lib/storage.js";
import { AccountProvider, useAccount, AccountMenu } from "./components/Account.jsx";
import { QuickLookHost } from "./components/QuickLook.jsx";
import { setInrUnit } from "../engine/format.js";
import { TelegramLinkWatcher } from "./components/TelegramLink.jsx";
import { onUnread } from "./lib/community.js";
import { NAV, NAV_TREE, searchPages, WHAT, MENU_MINIMISED, ADMIN_ONLY, NOT_IN_MENU, NO_HEADING, navMatches } from "./lib/nav.js";
import { resolveAudience, isRestricted, audiencePending, isInhouse, restrictedLinkCss } from "./lib/audience.js";
import { HeatmapHost } from "./components/HeatmapHost.jsx";
import { NavIcon } from "./components/NavIcon.jsx";
import { ScanMark } from "./components/Ray.jsx";
import { SectionSizer } from "./components/SectionSizer.jsx";
import { resetSizes, pageOf } from "./lib/sectionSize.js";
import { GuideLayer } from "./components/Guide.jsx";
import { openGuide, startTour } from "./lib/guide/bus.js";
import { applyFont, savedFont } from "./lib/fonts.js";
import { MessagesSquare, Sparkles, SlidersHorizontal, RotateCw, Search, ArrowLeft, CirclePlay, Sun, Moon } from "lucide-react";
import { applyMenuPrefs, EMPTY_MENU_PREFS, moveBefore, moveToGroup, moveLeaf, toggleHidden } from "./lib/menuPrefs.js";
import { openHelp } from "./lib/helpOpen.js";
import { menuHelp } from "./lib/help/menuHelp.js";
import { playSound, DEFAULT_SOUNDS, inQuietHours } from "./lib/sound.js";
import { useFeatures, DEFAULT_FEATURES } from "./lib/uiPrefs.js";
import { useExtras, searchInstruments } from "./lib/instruments.js";
import { titleCase } from "./lib/titleCase.js";
import { AgentPanel, openAgent } from "./components/AgentPanel.jsx";
import { resolveTheme, watchSystemTheme } from "./lib/theme.js";
import { PageFoot } from "./components/PageFaq.jsx";
import { SectionJump } from "./components/PlainIntro.jsx";
import { inMain } from "./lib/nextSteps.js";
import { ErrorBoundary } from "./components/ErrorBoundary.jsx";
import { downloadPage } from "./lib/pagePicture.js";
import { Ic } from "./components/Ic.jsx";

// A page file can be missing after a new version is deployed while this tab stays open (the
// old file names no longer exist). One retry, then one reload of the app, instead of a blank screen.
const loaders = {};
function page(name, load) {
  loaders[name] = load;
  return lazy(() => load().catch(() => new Promise((r) => setTimeout(r, 600)).then(load)).catch((e) => {
    try {
      const last = Number(sessionStorage.getItem("gqta.chunkReload") || 0);
      if (Date.now() - last > 30000) { sessionStorage.setItem("gqta.chunkReload", String(Date.now())); window.location.reload(); return new Promise(() => {}); }
    } catch { /* storage blocked */ }
    throw e;
  }));
}
/** After the app is up, fetch the page files in the background so every menu click is instant. */
function prefetchPages() {
  const names = Object.keys(loaders);
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 200));
  const next = () => { const n = names.shift(); if (!n) return; loaders[n]().catch(() => {}).finally(() => idle(next)); };
  if (navigator.connection?.saveData) return;
  setTimeout(() => idle(next), 2500);
}

const pages = {
  home: page("home", () => import("./pages/Start.jsx")),
  market: page("market", () => import("./pages/CommandCentre.jsx")),
  explorer: page("explorer", () => import("./pages/Explorer.jsx")),
  learn: page("learn", () => import("./pages/Learn.jsx")),
  indices: page("indices", () => import("./pages/Indices.jsx")),
  ewcw: page("ewcw", () => import("./pages/EwCw.jsx")),
  ww: page("ww", () => import("./pages/WeightWatcher.jsx")),
  screens: page("screens", () => import("./pages/StackedScreens.jsx")),
  workspace: page("workspace", () => import("./pages/Workspace.jsx")),
  tiles: page("tiles", () => import("./pages/Tiles.jsx")),
  brp: page("brp", () => import("./pages/Brp.jsx")),
  portfolio: page("portfolio", () => import("./pages/Portfolio.jsx")),
  pms: page("pms", () => import("./pages/Pms.jsx")),
  pmsledger: page("pmsledger", () => import("./pages/PmsLedger.jsx")),
  rs: page("rs", () => import("./pages/RelativeStrength.jsx")),
  weinstein: page("weinstein", () => import("./pages/Weinstein.jsx")),
  screener: page("screener", () => import("./pages/Screener.jsx")),
  early: page("early", () => import("./pages/EarlyStage.jsx")),
  funnel: page("funnel", () => import("./pages/Funnel.jsx")),
  rotation: page("rotation", () => import("./pages/Rotation.jsx")),
  glocom: page("glocom", () => import("./pages/Glocom.jsx")),
  imbeti: page("imbeti", () => import("./pages/ImbEti.jsx")),
  grir: page("grir", () => import("./pages/Grir.jsx")),
  breadth: page("breadth", () => import("./pages/Breadth.jsx")),
  breadthan: page("breadthan", () => import("./pages/BreadthAnalyser.jsx")),
  indexsets: page("indexsets", () => import("./pages/IndexSets.jsx")),
  etfperf: page("etfperf", () => import("./pages/EtfPerformance.jsx")),
  newstv: page("newstv", () => import("./pages/NewsTv.jsx")),
  orb: page("orb", () => import("./pages/OpeningRange.jsx")),
  rsgloloc: page("rsgloloc", () => import("./pages/RsGloLoc.jsx")),
  gport: page("gport", () => import("./pages/GlocomPortfolios.jsx")),
  scores: page("scores", () => import("./pages/Scores.jsx")),
  assistant: page("assistant", () => import("./pages/Assistant.jsx")),
  briefs: page("briefs", () => import("./pages/Briefs.jsx")),
  backtest: page("backtest", () => import("./pages/Backtest.jsx")),
  alerts: page("alerts", () => import("./pages/Alerts.jsx")),
  watchlists: page("watchlists", () => import("./pages/Watchlists.jsx")),
  notes: page("notes", () => import("./pages/Notes.jsx")),
  community: page("community", () => import("./pages/Community.jsx")),
  telegram: page("telegram", () => import("./pages/TelegramPage.jsx")),
  connect: page("connect", () => import("./pages/ConnectAi.jsx")),
  finxray: page("finxray", () => import("./pages/FinXray.jsx")),
  admin: page("admin", () => import("./pages/Admin.jsx")),
  data: page("data", () => import("./pages/DataCentre.jsx")),
  stock: page("stock", () => import("./pages/Stock.jsx")),
  stocks: page("stocks", () => import("./pages/Stocks.jsx")),
  analysis: page("analysis", () => import("./pages/Stocks.jsx")),
  sectors: page("sectors", () => import("./pages/SectorAnalysis.jsx")),
  research: page("research", () => import("./pages/Research.jsx")),
  results: page("results", () => import("./pages/Results.jsx")),
  signals: page("signals", () => import("./pages/Signals.jsx")),
  sectorfund: page("sectorfund", () => import("./pages/SectorFund.jsx")),
  method: page("method", () => import("./pages/Methodology.jsx")),
  interviews: page("interviews", () => import("./pages/Interviews.jsx")),
  metrics: page("metrics", () => import("./pages/Metrics.jsx")),
  aireads: page("aireads", () => import("./pages/AiReports.jsx")),
  supply: page("supply", () => import("./pages/SupplyChain.jsx")),
  findco: page("findco", () => import("./pages/FindCompanies.jsx")),
  filings: page("filings", () => import("./pages/Filings.jsx")),
  dmf: page("dmf", () => import("./pages/MutualFunds.jsx")),
  histimport: page("histimport", () => import("./pages/HistoryImport.jsx")),
  dmacro: page("dmacro", () => import("./pages/MacroData.jsx")),
  macro: page("macro", () => import("./pages/Macro.jsx")),
  mktmacro: page("mktmacro", () => import("./pages/MarketMacro.jsx")),
  timemachine: page("timemachine", () => import("./pages/TimeMachine.jsx")),
  idx: page("idx", () => import("./pages/IndicesHub.jsx")),
  settings: page("settings", () => import("./pages/Settings.jsx")),
  chart: page("chart", () => import("./pages/ChartLab.jsx")),
  scanners: page("scanners", () => import("./pages/Scanners.jsx")),
  indicators: page("indicators", () => import("./pages/IndicatorLibrary.jsx")),
  tasks: page("tasks", () => import("./pages/Tasks.jsx")),
  paper: page("paper", () => import("./pages/Paper.jsx")),
  myindex: page("myindex", () => import("./pages/MyIndices.jsx")),
  xasset: page("xasset", () => import("./pages/CrossAsset.jsx")),
  dhome: page("dhome", () => import("./pages/deriv/DerivHome.jsx")),
  dchain: page("dchain", () => import("./pages/deriv/OptionChain.jsx")),
  dfut: page("dfut", () => import("./pages/deriv/Futures.jsx")),
  dvol: page("dvol", () => import("./pages/deriv/VolLab.jsx")),
  dstrat: page("dstrat", () => import("./pages/deriv/Strategy.jsx")),
  dexpiry: page("dexpiry", () => import("./pages/deriv/Expiry.jsx")),
  dunusual: page("dunusual", () => import("./pages/deriv/Unusual.jsx")),
  dscreen: page("dscreen", () => import("./pages/deriv/DerivScreener.jsx")),
  dresearch: page("dresearch", () => import("./pages/deriv/DerivResearch.jsx")),
  drisk: page("drisk", () => import("./pages/deriv/Risk.jsx")),
};


/** Back, where you are, and "Show me how" on every page. All drills are URL-based, so the browser history is the stack. */
function BackBar({ compact = false, pageKey }) {
  const goBack = () => {
    const before = window.location.hash;
    if (window.history.length > 1) window.history.back();
    // arrived on a deep link, or Back did not move: fall back to the Start page
    setTimeout(() => { if (window.location.hash === before) navigate("home"); }, 350);
  };
  const hit = NAV.flatMap(([g, items]) => items.map(([k, , l]) => ({ k, l, g }))).find((x) => x.k === pageKey);
  const parent = hit && NAV_TREE.flatMap(([, items]) => items).find(([p, , , kids]) => p !== hit.k && (kids || []).some(([k]) => k === hit.k));
  return (
    <div className={`backbar${compact ? " compact" : ""}`}>
      <button className="backbtn" onClick={goBack} title="Go back one step (Alt+←)"><ArrowLeft size={16} aria-hidden /> Back</button>
      {hit && <div className="bb-where">{hit && <SectionJump key={hit.k} pageKey={hit.k} />}{parent && <span aria-hidden>/</span>}{(parent || !NAV_TREE.some(([, l]) => l.some(([k, , t, kids]) => k === hit.k && kids && t === hit.l))) && <b>{hit.l.replace(`${parent?.[2]} · `, "")}</b>}</div>}
      {pageKey !== "heatmap" && <PageTools title={hit?.l} />}
      <button className="btn sm bb-how" data-nohelp onClick={() => startTour(null)} title="A step-by-step demonstration of this page"><CirclePlay size={15} aria-hidden /> Show me how</button>
    </div>
  );
}

/** On top of every page (Shankar Sir, 1 Jan 2027): the text size, and sharing this page. The heatmap is another app in a frame, so neither reaches it. */
const PageTools = ({ title }) => <span className="page-tools" data-nohelp data-html2canvas-ignore><FontSizer part={false} /><SendToChatButton title={title} /></span>;

/** Sidebar search: filters the menu as you type (Enter opens the first match, Esc clears). */
function MenuSearch({ q, setQ }) {
  return (
    <div className="menu-search">
      <input value={q} placeholder="Search the menu…" aria-label="Search the menu" onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setQ("");
          if (e.key === "Enter" && q.trim()) { const m = searchPages(q, isHidden)[0]; if (m) { navigate(m.page); setQ(""); } }
        }} />
      {q && <button className="menu-search-x" onClick={() => setQ("")} title="Clear">✕</button>}
    </div>
  );
}

function CommandBar() {
  const d = useData();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef(null), inputRef = useRef(null);
  // Ctrl / Cmd + K (or "/") jumps to the search box from anywhere
  useEffect(() => {
    const h = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) { e.preventDefault(); inputRef.current?.focus(); inputRef.current?.select(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  const extras = useExtras(d.api);
  const [hi, setHi] = useState(-1);
  // Pages first when the text names a section (Community, Scanners, GLOCOM ...), then instruments (stocks, ETFs, indices), then countries.
  const sugg = useMemo(() => {
    const s = q.trim();
    if (!s || !d.secs) return [];
    // one or two letters list every instrument starting with them, largest first (owner 2026-12-08: "m" shows all M's);
    // pages and countries follow. Longer text puts a matching page first.
    const short = s.length <= 2;
    const pages = searchPages(s, isHidden).filter((m) => !short || m.label.toLowerCase().startsWith(s.toLowerCase())).slice(0, short ? 3 : 5)
      .map((m) => ({ label: m.label, sub: `Page · ${m.group}`, exact: m.exact, go: () => navigate(m.page) }));
    const inst = [];
    for (const r of searchInstruments(d, extras, s, "All", { limit: short ? 60 : 25 }).slice(0, short ? 60 : 25)) {
      if (r.kind === "sec") inst.push({ label: r.label, sub: `${r.sub || ""} · stock page`, go: () => navigate(`stock/${r.id}`) });
      else if (r.kind === "index") inst.push({ label: r.label, sub: "GQ index · chart", go: () => (isHidden("screens") ? navigate("idx", { t: "gq", id: `h:${r.key}` }) : navigate(`screens/RSIMMA/i:${r.key}`)) });
      else if (r.kind === "x") inst.push({ label: r.label, sub: `${r.sub || "Index"} · chart`, go: () => (isHidden("screens") ? navigate("idx", { t: "ex" }) : navigate(`screens/RSIMMA/x:${r.key}`)) });
    }
    const low = s.toLowerCase();
    const ctry = (d.countries || []).filter((c) => c.toLowerCase().startsWith(low)).map((c) => ({ label: c, sub: "Country", go: () => navigate("explorer", { country: c }) }));
    const exactPage = pages.some((x) => x.exact);
    return (short && !exactPage ? [...inst, ...pages, ...ctry] : [...pages, ...inst, ...ctry]).slice(0, 80);
  }, [q, d.secs, d.countries, d.indices, extras]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setHi(-1); }, [q]);

  const run = (text) => {
    setOpen(false);
    // an arrow-selected suggestion, or text that IS a page name / a security's exact symbol, opens directly (before any command parsing)
    if (hi >= 0 && sugg[hi]) return sugg[hi].go();
    const exactPage = sugg.find((x) => x.exact);
    if (exactPage) return exactPage.go();
    const t = text.trim().toLowerCase();
    const symHit = d.secs?.find((x) => x.symbol.toLowerCase() === t);
    if (symHit && t.length >= 2) return navigate(`stock/${symHit.id}`);
    // "show us the top 8 US semiconductor companies ... daily charts in MMA format" -> chart tiles
    if (isTilesCommand(text)) return navigate("tiles", { q: text });
    const cmd = parseCommand(text, { securities: d.secs, countries: d.countries });
    if (cmd.intent === "theme") { d.setSetting("theme", cmd.theme); return; }
    if (cmd.intent === "navigate") return navigate(cmd.page);
    if (cmd.intent === "chart") return navigate(`${cmd.page}/${cmd.securityId}`);
    if (cmd.intent === "stock") return navigate(`stock/${cmd.securityId}`);
    if (cmd.intent === "screen") return navigate("screener", { q: text });
    // one clear page or instrument match for a short phrase opens it; anything longer is a question for the agent
    if (text.trim().split(/\s+/).length <= 4 && sugg.length) return sugg[0].go();
    return navigate("assistant", { q: text });
  };

  const voice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert("Voice commands need a browser with speech recognition (Chrome or Edge)."); return; }
    if (listening) { recRef.current?.stop(); return; }
    const r = new SR();
    r.lang = "en-IN"; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = (e) => { const t = Array.from(e.results).map((x) => x[0].transcript).join(" "); setQ(t); if (e.results[e.results.length - 1].isFinal) run(t); };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recRef.current = r; setListening(true); r.start();
  };

  return (
    <div className="cmd">
      <span className="ico"><Search size={16} aria-hidden /></span>
      <input ref={inputRef} value={q} title="Search (Ctrl+K)" placeholder={window.innerWidth < 760 ? "Search" : "Search a stock, a page, or ask a question"}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(sugg.length - 1, h + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(-1, h - 1)); }
          else if (e.key === "Enter" && q.trim()) run(q.trim());
          else if (e.key === "Escape") setOpen(false);
        }} />
      <div className="btns">
        {!HIDE_VOICE && <button className={`btn sm ${listening ? "primary" : "ghost"}`} title="Voice command" onClick={voice}>{listening ? "● rec" : "🎙"}</button>}
      </div>
      {open && q.trim() && (
        <div className="dropdown">
          <div className="hint">Type a stock, ETF, index or section name · ↑ ↓ to choose, Enter to open · or ask a question</div>
          {sugg.map((s, i) => <div key={i} className="it" style={i === hi ? { background: "var(--hover, rgba(34,197,94,.15))" } : null} onMouseDown={() => { s.go(); setOpen(false); }}><span>{s.label}</span><span className="muted small">{s.sub}</span></div>)}
          <div className="it" onMouseDown={() => { setHi(-1); setOpen(false); navigate("assistant", { q: q.trim() }); }}><span>Ask the GQ Agent: <b>{q}</b></span><span className="muted small">question</span></div>
        </div>
      )}
    </div>
  );
}

/** Download the current screen (charts and all) as a picture or a PDF page. */
function PageDownload({ route, asOf }) {
  const [busy, setBusy] = useState(false);
  const go = async (kind) => {
    const el = document.querySelector(".content");
    if (!el || busy) return;
    setBusy(true);
    const label = NAV.flatMap(([, items]) => items).find(([p]) => p === route.page || p === `${route.page}/${route.args[0]}`)?.[2] || route.page;
    try { await downloadPage(el, kind, { name: `${label}_${route.args.slice(1).join("_")}`, title: `GQ XRayDar · ${label}`, subtitle: `data to ${asOf || "n/a"} · ${window.location.hash}` }); }
    catch (e) { alert(`Could not make the picture: ${e.message}`); }
    finally { setBusy(false); }
  };
  return (
    <span className="seg" title="Download this screen" data-html2canvas-ignore>
      <button onClick={() => go("png")} disabled={busy}>{busy ? "…" : "PNG"}</button>
      <button onClick={() => go("pdf")} disabled={busy}>PDF</button>
    </span>
  );
}

/** Theme, text size, downloads and the ⓘ switch behind one button, so the top bar stays quiet. */
function ViewMenu({ d, route, tools }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }, esc = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away); window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [open]);
  const dark = resolveTheme(d.settings.theme) === "dark";
  return (
    <span className="view-pop row" ref={ref} style={{ gap: 6, flexWrap: "nowrap" }}>
      <button className="gqagent-btn" onClick={() => d.setSetting("theme", dark ? "light" : "dark")} title={dark ? "Switch to paper (light)" : "Switch to film (dark)"} aria-label={dark ? "Light theme" : "Dark theme"}>{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
      <button className="gqagent-btn m-hide" onClick={() => setOpen(!open)} aria-expanded={open} title="Text size, theme, download and explainers"><SlidersHorizontal size={16} aria-hidden /><span className="gqchat-t">View</span></button>
      {open && (
        <div className="card view-menu" data-nohelp>
          <div className="view-row"><span>Theme</span><div className="seg theme-seg">{[["light", "Paper"], ["dark", "Film"], ["system", "Device"]].map(([k, l]) => <button key={k} className={d.settings.theme === k ? "on" : ""} onClick={() => d.setSetting("theme", k)}>{l}</button>)}</div></div>
          <div className="view-row"><span>Text size</span><FontSizer /></div>
          {tools && <div className="view-row"><span>Download page</span><PageDownload route={route} asOf={d.info?.asOf} /></div>}
          <div className="view-row"><span>Explainers ⓘ</span><button className="btn sm help-toggle" onClick={() => window.dispatchEvent(new Event("gqta-help-toggle"))}>Show or hide</button></div>
          <div className="view-row"><span>Section sizes</span><span className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => resetSizes(pageOf())} title="Drag the edge or the corner of any section to resize it">Reset this page</button><button className="btn sm" onClick={() => resetSizes()}>Reset all</button></span></div>
          <div className="view-row"><span>Latest data</span><button className="btn sm" onClick={() => { setOpen(false); d.reload(); }}><RotateCw size={13} aria-hidden /> Reload</button></div>
          <a className="btn" style={{ textAlign: "center" }} href={href("settings")} onClick={() => setOpen(false)}>All settings, fonts and colours</a>
        </div>)}
    </span>
  );
}

/** Pages that do not use the market data the app loads at the start. */
const NO_DATA_PAGES = new Set(["heatmap", "community", "newstv", "telegram", "connect", "finxray", "dmf", "dmacro", "learn"]);
/** In the page's own place while the market data is on its way (first visit, or a new run). */
function Arriving({ d }) {
  const p = d.state.progress;
  if (d.state.phase === "error") return <div className="card" style={{ maxWidth: 560, margin: "10vh auto" }}><h2>The market data did not load</h2><p className="muted">{String(d.state.error?.message || d.state.error)}</p><button className="btn primary" onClick={() => d.reload()}>Try again</button></div>;
  return <div className="arriving" role="status"><ScanMark /><div>{d.mode === "demo" ? `Building the demo data${p ? `: ${p.phase}` : ""}` : "Bringing in the market data"}</div></div>;
}

function Shell() {
  const d = useData();
  const route = useRoute();
  const [collapsed, setCollapsed] = usePersistent("navCollapsed", typeof window !== "undefined" && window.innerWidth < 760);
  const acct = useAccount();
  const [sideWRaw, setSideW] = usePersistent("navWidth.v2", 300);
  const sideW = Number.isFinite(+sideWRaw) && +sideWRaw >= 160 && +sideWRaw <= 520 ? Math.round(+sideWRaw) : 300; // a bad saved width must never hide the menu
  const [unread, setUnread] = useState(0);
  useEffect(() => (acct.me ? onUnread(setUnread) : undefined), [acct.me]);
  // a sound (and, if chosen, a browser pop-up) when the unread count goes UP, per the person's Settings → Notifications
  const [sounds] = usePersistent("ui.sounds", DEFAULT_SOUNDS);
  const prevUnread = useRef(null);
  useEffect(() => {
    const before = prevUnread.current; prevUnread.current = unread;
    if (before == null || unread <= before) return;
    const p = { ...DEFAULT_SOUNDS, ...(sounds || {}) };
    if (inQuietHours(p)) return;
    playSound(p.chat, p.volume);
    if (p.desktopChat && document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
      try { new Notification("XRD Chat", { body: `${unread} unread message${unread > 1 ? "s" : ""}`, tag: "gq-chat" }); } catch { /* blocked */ }
    }
  }, [unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const feat = useFeatures(), [, setFeatRaw] = usePersistent("ui.features", DEFAULT_FEATURES), mainOnly = !!feat.mainMenu;
  const [menuPrefs, setMenuPrefs] = usePersistent("menu.prefs", EMPTY_MENU_PREFS);
  const [dragNav, setDragNav] = useState(null); // {g, p} of the menu item being dragged, or {group} for a section
  // the browser tab says it too, so a new message is noticed even from another tab
  useEffect(() => { const base = document.title.replace(/^\(\d+\+?\) /, ""); document.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${base}` : base; }, [unread]);
  const [menuQ, setMenuQ] = useState("");
  const [tip, setTip] = useState(null);
  const tipT = useRef(null);
  const [drawer, setDrawer] = useState(false); // phone: the menu is a slide-in drawer
  useEffect(() => { setDrawer(false); }, [route.path]);
  const [drag, setDrag] = useState(false);
  const startDrag = (e) => {
    e.preventDefault(); setDrag(true);
    const move = (ev) => setSideW(Math.max(160, Math.min(520, Math.round(ev.clientX))));
    const up = () => { setDrag(false); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  useEffect(() => {
    const apply = () => { document.documentElement.dataset.theme = resolveTheme(d.settings.theme); };
    apply();
    return d.settings.theme === "system" ? watchSystemTheme(apply) : undefined;
  }, [d.settings.theme]);
  const [font] = usePersistent("ui.font", savedFont());
  useEffect(() => { applyFont(font); }, [font]);
  setInrUnit(d.settings.inrUnit); // module-level unit for Indian market caps; set before children render
  // in-house vs outside member (src/lib/audience.js): module-level, so isHidden() works in every component this render
  resolveAudience({ serverOn: acct.serverOn, me: acct.me, meError: acct.meError, session: acct.session });
  const outside = !isInhouse();
  useEffect(() => {
    document.documentElement.dataset.audience = outside ? "outside" : "inhouse";
    if (!document.getElementById("gq-audience-css")) { const st = document.createElement("style"); st.id = "gq-audience-css"; st.textContent = restrictedLinkCss(); document.head.appendChild(st); }
  }, [outside]);
  const ready = d.state.phase === "ready";
  useEffect(() => { if (ready) prefetchPages(); }, [ready]);
  const [offline, setOffline] = useState(typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  const [loadErr, setLoadErr] = useState(null);
  const [retryKey, setRetryKey] = useState(0);
  useEffect(() => {
    const h = (e) => setLoadErr(e.detail);
    window.addEventListener("gqta-load-error", h);
    return () => window.removeEventListener("gqta-load-error", h);
  }, []);
  useEffect(() => { setLoadErr(null); }, [route.path]);
  const pageKey = route.page === "screens" ? `screens/${route.args[0] || "RSIMMA"}` : route.page;
  const restricted = isRestricted(pageKey);
  const Page = restricted ? (audiencePending() ? Loading : NotAvailable) : (!isHidden(route.page) && pages[route.page]) || pages.home;
  const menuHits = searchPages(menuQ, (p) => isHidden(p.split("?")[0]) || (ADMIN_ONLY.has(p) && !acct.me?.isAdmin)).slice(0, 14);
  const [openNav, setOpenNav] = usePersistent("nav.open.v2", {}); // dropdowns start closed (owner, 9 Dec 2026); .v2 drops the old open state
  const hiddenSet = new Set(menuPrefs.hidden || []);
  // children of a menu item, hidden ones included (flag `off`)
  const kidsOf = (p, kids) => (kids || []).filter(([k]) => !isHidden(k.split("?")[0]) && !MENU_MINIMISED.has(k) && !NOT_IN_MENU.has(k)).map(([k, ic, l]) => ({ k, off: hiddenSet.has(k), ic, l, to: href(k), on: navMatches(k, route) }));
  const hideKey = (key, hide) => setMenuPrefs(toggleHidden(menuPrefs, key, hide));
  const hideKid = (parent, kid, hide) => hideKey(kid.k, hide);
  const dropKid = (parent, key, before, all) => { setMenuPrefs({ ...EMPTY_MENU_PREFS, ...menuPrefs, kids: { ...(menuPrefs.kids || {}), [parent]: moveBefore(all, key, before) } }); setDragNav(null); };
  // the guide points at a menu entry: open the dropdown it sits in
  useEffect(() => {
    const h = (e) => {
      const key = e.detail?.key; setMenuQ("");
      const parent = applyMenuPrefs(NAV_TREE, menuPrefs, { keepHidden: true }).flatMap(([, items]) => items).find(([, , , kids]) => (kids || []).some(([k]) => k === key));
      if (parent) setOpenNav((o) => ({ ...(o || {}), [parent[0]]: true }));
    };
    window.addEventListener("gqta-nav-reveal", h);
    return () => window.removeEventListener("gqta-nav-reveal", h);
  }, [menuPrefs, setOpenNav]);
  // the ⓘ card for a menu entry: What it means / Why people use it / How to use it here (src/lib/help/menuHelp.js)
  const navCard = (key, label) => menuHelp(key, label) || { title: label, what: WHAT[key] || `${label} is one of the pages of XRayDar.`, why: "It is one of the tools of the dashboard.", how: "Click the name to open it." };
  const navHelp = (e, key, label, hover) => { if (hover) { clearTimeout(tipT.current); setTip(null); } openHelp(e, { entry: navCard(key, label), hover, side: "right" }); };
  const navTools = (key, label, onHide) => !collapsed && (
    <span className="navtools">
      <button className="nav-i" type="button" aria-label={`What is ${label}?`} onMouseEnter={(e) => navHelp(e, key, label, true)} onClick={(e) => navHelp(e, key, label, false)}>ⓘ</button>
      {onHide && <button className="nav-x" title={`Hide ${label} from the menu`} aria-label={`Hide ${label}`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onHide(); }}>✕</button>}
    </span>);
  const parentOn = (p) => navMatches(p, route) || (p === "analysis" && route.page === "stock");
  // menu item with a hover bubble saying what the page is for (first-time users, Shankar Sir Dec 2026)
  const navItem = (p, ic, l, group, on, to, tools, no) => (
    <a key={p} href={to || href(p)} draggable={false} data-nav={p} className={`navitem ${on ?? (activeKey === p || navMatches(p, route)) ? "active" : ""}`} aria-label={l}
      onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); clearTimeout(tipT.current); tipT.current = setTimeout(() => setTip({ p, l, top: r.top + r.height / 2, left: r.right }), 380); }}
      onMouseLeave={() => { clearTimeout(tipT.current); setTip(null); }} onClick={() => { setTip(null); setMenuQ(""); }}>
      {no != null && <span className="nav-no">{no}.</span>}<span className="ic"><NavIcon k={p} fallback={ic} /></span><span className="lbl">{l}{group && <span className="muted small"> · {group}</span>}</span>
      {p === "community" && unread > 0 && <span className="unread" title={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
      {tools}
    </a>);
  const activeKey = route.page === "screens" ? `screens/${route.args[0] || "RSIMMA"}` : route.page;
  // drag and drop in the left menu (Dec 9 2026): items within their section, and sections; saved like Settings → Left menu
  const dropItem = (g, key, before, shown, fromG = g) => {
    const tree = applyMenuPrefs(NAV_TREE.filter(([x]) => x !== "Settings"), menuPrefs, { keepHidden: true });
    const all = tree.find(([x]) => x === g)?.[1].map(([k]) => k) || shown;
    if (fromG !== g) setMenuPrefs(moveToGroup(menuPrefs, Object.fromEntries(tree.map(([x, its]) => [x, its.map(([k]) => k)])), key, g, before)); // into another section
    else setMenuPrefs({ ...EMPTY_MENU_PREFS, ...menuPrefs, items: { ...(menuPrefs.items || {}), [g]: moveBefore(all, key, before) } });
    setDragNav(null);
  };
  // drag a page into a dropdown (before `before`, or at its end) or out to the top level of a section (Dec 2026: 10.1 can go under 2.2)
  const menuNow = () => applyMenuPrefs(NAV_TREE.filter(([x]) => x !== "Settings"), menuPrefs, { keepHidden: true });
  const moveInto = (key, parent, before) => { setMenuPrefs(moveLeaf(menuPrefs, menuNow(), key, { parent }, before)); setDragNav(null); };
  const moveOut = (key, group, before) => { setMenuPrefs(moveLeaf(menuPrefs, menuNow(), key, { group }, before)); setDragNav(null); };
  const dragsPage = !!(dragNav?.kid || dragNav?.leaf);
  const canTop = !!dragNav?.kid && dragsPage && !String(dragNav.id).startsWith("self:"); // an option that is its dropdown's own page cannot become a second top-level entry
  const dropGroup = (group, before) => {
    const all = applyMenuPrefs(NAV_TREE.filter(([x]) => x !== "Settings"), menuPrefs, { keepHidden: true }).map(([x]) => x);
    setMenuPrefs({ ...EMPTY_MENU_PREFS, ...menuPrefs, groups: moveBefore(all, group, before) });
    setDragNav(null);
  };

  // no loading page (owner, 24 Dec 2026): the menu and the opening page are there at once; a page that needs the market
  // data shows a quiet mark in its own place until it arrives, and the pages that do not need it open right away
  const waiting = !ready && !NO_DATA_PAGES.has(route.page);

  return (
    <div className={`shell ${collapsed ? "collapsed" : ""} ${drawer ? "drawer-open" : ""}`} style={collapsed ? undefined : { "--side-w": `${sideW}px` }}>
      <nav className="side">
        {!collapsed && <div className={`side-grip ${drag ? "on" : ""}`} onPointerDown={startDrag} onDoubleClick={() => setSideW(300)} title="Drag to resize · double-click to reset" />}
        <div className="brand" onClick={() => setCollapsed(!collapsed)} style={{ cursor: "pointer" }} title="Collapse / expand">
          <div className="logo">GQ</div>
          <div className="bt"><div className="t1">GQ XRayDar</div><div className="t2">Global market intelligence · {d.mode === "demo" ? "demo data" : "live data"}</div></div>
        </div>
        {!collapsed && <MenuSearch q={menuQ} setQ={setMenuQ} />}
        <a href={href("settings")} className={`navitem side-settings ${route.page === "settings" ? "active" : ""}`} title="Settings: look, left menu, sounds, home page and features" aria-label="Settings">
          <span className="ic side-gear" aria-hidden><NavIcon k="settings" /></span><span className="lbl">Settings</span>
        </a>
        {!collapsed && !menuQ.trim() && <div className="menu-size" role="group" aria-label="How much of the menu to show" data-nohelp>{[[false, "All pages"], [true, "Main pages"]].map(([v, l]) => <button key={l} type="button" className={mainOnly === v ? "on" : ""} aria-pressed={mainOnly === v} title={v ? "A short menu: the pages most people use. Search still finds every page" : "The full menu"} onClick={() => setFeatRaw({ ...feat, mainMenu: v })}>{l}</button>)}</div>}
        {menuQ.trim() ? (
          <div className="navgroup">
            <div className="g">Matches</div>
            {menuHits.length ? menuHits.map(({ page: p, label: l, group }) => navItem(p, NAV.flatMap(([, it]) => it).find(([k]) => k === p)?.[1], l, group)) : <div className="small muted" style={{ padding: "4px 14px" }}>No menu item matches.</div>}
          </div>
        ) : (() => { let navNo = 0; return applyMenuPrefs(NAV_TREE.filter(([g]) => g !== "Settings"), menuPrefs, { keepHidden: true }).map(([g, all]) => [g, all.filter(([p, , , kids]) => (!isHidden(p) || (kids || []).some(([k]) => !isHidden(k.split("?")[0]))) && !MENU_MINIMISED.has(p) && !NOT_IN_MENU.has(p) && (!ADMIN_ONLY.has(p) || acct.me?.isAdmin))]).filter(([, items]) => items.length).map(([g, allItems]) => {
          const items = allItems.filter(([p]) => !hiddenSet.has(p)), gone = allItems.filter(([p]) => hiddenSet.has(p));
          if (mainOnly && !items.some(([p]) => inMain(p))) { navNo += items.length; return null; }
          return (
          <div className={`navgroup ${NO_HEADING.has(g) ? "no-head" : ""}`} key={g}
            onDragOver={(e) => { if ((dragNav?.group && dragNav.group !== g) || (dragNav?.p && dragNav.g !== g) || canTop) e.preventDefault(); }}
            onDrop={(e) => { if (canTop) { e.preventDefault(); moveOut(dragNav.id, g); return; } if (dragNav?.p && dragNav.g !== g) { e.preventDefault(); dropItem(g, dragNav.p, null, [], dragNav.g); return; } if (!dragNav?.group) return; e.preventDefault(); dropGroup(dragNav.group, g); }}>
            {!NO_HEADING.has(g) && <div className="g" draggable={!collapsed} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragNav({ group: g }); }} onDragEnd={() => setDragNav(null)} title="Drag to move this section">{g}</div>}
            {items.map(([p, ic, l, kids]) => {
              const no = ++navNo; // every menu entry is numbered (owner, 9 Dec 2026): 1, 2, 3 ... and 3.1, 3.2 inside a dropdown
              if (mainOnly && !inMain(p)) return null; // the numbers stay those of the full menu
              const allKs = kids ? kidsOf(p, kids) : [];
              const ks = allKs.filter((k) => !k.off), offKs = allKs.filter((k) => k.off);
              const hideMe = () => hideKey(p, true);
              const isOpen = !collapsed && openNav[p] === true;
              const isDrop = allKs.length > 0; // a dropdown that can take pages
              const dnd = collapsed ? {} : { draggable: true, onDragStart: (e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; setDragNav({ g, p, leaf: !allKs.length }); },
                onDragEnd: () => setDragNav(null),
                onDragOver: (e) => {
                  if (dragsPage && dragNav.kid) { e.preventDefault(); e.stopPropagation(); if (isDrop && !isOpen && dragNav.parent !== p) setOpenNav({ ...openNav, [p]: true }); return; }
                  if (dragNav?.p && dragNav.p !== p) { e.preventDefault(); e.stopPropagation(); } },
                onDrop: (e) => {
                  if (dragsPage && dragNav.kid) { e.preventDefault(); e.stopPropagation(); if (isDrop && dragNav.parent !== p) moveInto(dragNav.id, p); else if (!isDrop && canTop) moveOut(dragNav.id, g, p); else setDragNav(null); return; }
                  if (!dragNav?.p) return; e.preventDefault(); e.stopPropagation(); dropItem(g, dragNav.p, p, items.map(([k]) => k), dragNav.g); },
                className: dragNav?.g === g && dragNav.p === p ? "dragging" : undefined };
              if (!allKs.length) return <div key={p} {...dnd}>{navItem(p, ic, l, null, undefined, undefined, navTools(p, l, p === "home" ? null : hideMe), no)}</div>;
              const anyOn = ks.some((k) => k.on);
              const showOff = openNav[`${p}:off`];
              const agentRow = p === "market" && feat.agentTab && !collapsed ? (
                <div key="agent-nav" role="button" tabIndex={0} className="navitem nav-agent" onClick={() => openAgent()} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openAgent(); } }} title="Ask the GQ Agent">
                  <span className="nav-no">{++navNo}.</span><span className="ic"><Sparkles size={17} strokeWidth={1.75} /></span><span className="lbl">{titleCase("GQ Agent")}</span>
                  <span className="navtools"><button className="nav-i" type="button" aria-label="What is the GQ Agent?" onMouseEnter={(e) => navHelp(e, "assistant", "GQ Agent", true)} onClick={(e) => { e.stopPropagation(); navHelp(e, "assistant", "GQ Agent", false); }}>ⓘ</button></span>
                </div>) : null;
              return (
                <Fragment key={p}>
                <div {...dnd} className={`navparent ${isOpen ? "open" : ""} ${dnd.className || ""}`}>
                  <div className="navrow">
                    {navItem(p, ic, l, null, parentOn(p) || anyOn, isHidden(p) && ks[0] ? ks[0].to : undefined, navTools(p, l, hideMe), no)}
                    {!collapsed && <button className="navcaret" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} ${l} options`} title={isOpen ? "Hide options" : "Show options"} onClick={() => setOpenNav({ ...openNav, [p]: !isOpen })}>{isOpen ? "−" : "+"}</button>}
                  </div>
                  {isOpen && <div className="navkids">
                    {ks.map((k, ki) => mainOnly && !inMain(p, k.k) ? null : (
                      <a key={k.k} href={k.to} data-nav={k.k} className={`navitem navkid ${k.on ? "active" : ""} ${dragNav?.kid === k.k ? "dragging" : ""}`} onClick={() => setMenuQ("")}
                        draggable onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; setDragNav({ parent: p, kid: k.k, id: k.k === p ? `self:${k.k}` : k.k }); }} onDragEnd={() => setDragNav(null)}
                        onDragOver={(e) => { if (!dragNav || dragNav.kid === k.k || dragNav.p === k.k) return; if (dragNav.parent === p || dragsPage) { e.preventDefault(); e.stopPropagation(); } }}
                        onDrop={(e) => {
                          if (!dragNav || dragNav.kid === k.k) return;
                          if (dragNav.parent === p) { e.preventDefault(); e.stopPropagation(); dropKid(p, dragNav.kid, k.k, allKs.map((x) => x.k)); return; }
                          if (dragsPage) { e.preventDefault(); e.stopPropagation(); moveInto(dragNav.id || dragNav.p, p, k.k); } }}>
                        <span className="nav-no">{no}.{ki + 1}</span><span className="ic"><NavIcon k={k.k} size={15} fallback={k.ic} /></span><span className="lbl">{k.l}</span>
                        {k.k === "community" && unread > 0 && <span className="unread" title={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
                        {navTools(k.k, k.l, () => hideKid(p, k, true))}
                      </a>))}
                    {offKs.length > 0 && <button className="nav-restore" onClick={() => setOpenNav({ ...openNav, [`${p}:off`]: !showOff })}>{showOff ? "▾" : "＋"} {offKs.length} hidden {offKs.length === 1 ? "option" : "options"}</button>}
                    {showOff && offKs.map((k) => (
                      <div key={k.k} className="navitem navkid nav-off"><span className="ic"><NavIcon k={k.k} size={15} fallback={k.ic} /></span><span className="lbl">{k.l}</span>
                        <button className="nav-add" title={`Bring ${k.l} back`} onClick={() => hideKid(p, k, false)}>＋ Add</button></div>))}
                  </div>}
                </div>
                {agentRow}
                </Fragment>
              );
            })}
            {!collapsed && !mainOnly && gone.length > 0 && <>
              <button className="nav-restore" onClick={() => setOpenNav({ ...openNav, [`g:${g}:off`]: !openNav[`g:${g}:off`] })}>{openNav[`g:${g}:off`] ? "▾" : "＋"} {gone.length} hidden {gone.length === 1 ? "item" : "items"}</button>
              {openNav[`g:${g}:off`] && gone.map(([p, ic, l]) => (
                <div key={p} className="navitem nav-off"><span className="ic"><NavIcon k={p} fallback={ic} /></span><span className="lbl">{l}</span>
                  <button className="nav-add" title={`Bring ${l} back`} onClick={() => hideKey(p, false)}>＋ Add</button></div>))}
            </>}
          </div>);
        }); })()}
      </nav>
      {tip && WHAT[tip.p] && <div className="nav-tip" style={{ top: tip.top, left: tip.left + 10 }} role="tooltip"><b>{tip.l}</b><div>{WHAT[tip.p]}</div></div>}
      <div className="drawer-back" onClick={() => setDrawer(false)} />
      <nav className="phonebar" aria-label="Main pages">{[["home", "Home", "home"], ["analysis", "Stocks", "analysis?view=tf"], ["watchlists", "Watchlist", "watchlists"], ["alerts", "Alerts", "alerts"]].map(([p, l, to]) => <a key={p} href={`#/${to}`} className={route.page === p || (p === "analysis" && route.page === "stock") ? "on" : ""} aria-current={route.page === p ? "page" : undefined}><NavIcon k={p} size={20} /><span>{l}</span></a>)}<button type="button" onClick={() => setDrawer(true)}><Ic n="list" size={20} /><span>Menu</span></button></nav>
      <div className="main">
        {d.mode === "demo" && <div className="banner demo"><b>DEMO DATA</b> Synthetic universe generated in your browser and run through the real calculation engine. Connect the heatmap Supabase database to see live markets (README).</div>}
        {d.state.refreshing && <div className="banner demo" role="status"><b>UPDATING</b> Showing the previous run ({d.info?.asOf}) while the latest run downloads; the page updates by itself.</div>}
        {d.state.refreshError && <div className="banner demo" role="status"><b>NOT UPDATED</b> The latest run could not be loaded ({String(d.state.refreshError.message || d.state.refreshError).slice(0, 120)}); showing the run of {d.info?.asOf}. Use reload to try again.</div>}
        {offline && <div className="banner demo" role="status"><b>OFFLINE</b> No internet connection. What is already on screen still works; new data loads when the connection is back.</div>}
        <div className="topbar">
          <button className="btn sm hamb" onClick={() => setDrawer(true)} title="Menu" aria-label="Menu"><Ic n="list" /></button>
          <CommandBar />
          <div className="grow" />
          <span className="small muted m-hide tb-asof" title="Date of the last full analysis run (not a price date). Prices carry their own date on each page.">{d.info?.asOf ? <>Analysis as of <b className="mono">{d.info.asOf}</b></> : "Reading the markets"}</span>
          <button type="button" className="gqagent-btn guide-btn" onClick={() => openGuide()} title="Ray, your guide: takes you to any section and shows you how it works (press ?)"><CirclePlay size={16} aria-hidden /><span className="gqchat-t">Guide me</span></button>
          {feat.agentTab && <button type="button" className="gqagent-btn" onClick={() => openAgent()} title="Ask the GQ Agent: questions about any stock, chart or market"><Sparkles size={16} aria-hidden /><span className="gqchat-t">GQ Agent</span></button>}
          {acct.me && feat.chatButton && <a className={`gqchat-btn ${route.page === "community" ? "on" : ""} ${unread > 0 ? "has-unread" : ""}`} href={href("community")} title={unread > 0 ? `XRD Chat: ${unread} unread message${unread > 1 ? "s" : ""}` : "XRD Chat: your chats, groups and rooms"}>
            <MessagesSquare size={16} aria-hidden /><span className="gqchat-t">XRD Chat</span>{unread > 0 && <span key={unread} className="gqchat-badge">{unread > 99 ? "99+" : unread}</span>}</a>}
          <ViewMenu d={d} route={route} tools={feat.topTools} />
          <AccountMenu />
        </div>
        {ready && <ErrorBoundary silent><Tickers /></ErrorBoundary>}
        <DataWindow />
        <HeatmapHost on={route.page === "heatmap"} query={route.query} />
        <div className={`content ${route.page === "heatmap" ? "flush" : ""}`}>
          {(route.page === "home" || !feat.backBar) && route.page !== "heatmap" && <div className="backbar tools-only"><PageTools title={route.page === "home" ? "Home" : undefined} /></div>}
          {route.page !== "home" && feat.backBar && <BackBar compact={["screens", "tiles", "workspace", "chart"].includes(route.page)} pageKey={NAV.flatMap(([, it]) => it).find(([k]) => k.includes("?") && navMatches(k, route))?.[0] || activeKey} />}
          {loadErr && (
            <div className="note warn row between" role="alert" style={{ marginBottom: 8 }}>
              <span>Some data on this page could not be loaded ({String(loadErr).slice(0, 160)}). Check the connection and try again.</span>
              <span className="row" style={{ gap: 6 }}><button className="btn sm primary" onClick={() => { setLoadErr(null); setRetryKey((k) => k + 1); }}>Retry</button><button className="btn sm ghost" onClick={() => setLoadErr(null)}>Dismiss</button></span>
            </div>
          )}
          <ErrorBoundary resetKey={route.path + retryKey}>
            <Suspense fallback={<Loading />}>
              {route.page === "heatmap" ? null : waiting ? <Arriving d={d} /> : <Page route={route} key={route.page + (route.args[0] || "") + retryKey} />}
            </Suspense>
          </ErrorBoundary>
          <StorageNotice />
          {ready && !["home", "heatmap", "screens", "tiles", "workspace", "chart", "learn"].includes(route.page) && <ErrorBoundary silent><PageFoot key={route.page + (route.args[0] || "") + retryKey} route={route} /></ErrorBoundary>}
        </div>
      </div>
      {ready && feat.agentTab && <ErrorBoundary silent><AgentPanel /></ErrorBoundary>}
      <ErrorBoundary silent><HelpLayer /></ErrorBoundary>
      <ErrorBoundary silent><SectionSizer /></ErrorBoundary>
      <ErrorBoundary silent><GuideLayer route={route} /></ErrorBoundary>
      {ready && <ErrorBoundary silent><QuickLookHost /></ErrorBoundary>}
      <ErrorBoundary silent><TelegramLinkWatcher /></ErrorBoundary>
    </div>
  );
}

/** An in-house page opened by an outside member (by link or bookmark). */
function NotAvailable() {
  return (
    <div className="card"><EmptyFilm scene="locked" title="This Page Is Not Available" action={<a className="btn primary" href={href("home")}>Go to Home</a>}>
      <div className="muted">This page is not part of your plan. Use the left menu, or return to the home page.</div>
    </EmptyFilm></div>
  );
}

export default function App() {
  return <ErrorBoundary title="GQ XRayDar hit a problem"><AccountProvider><DataProvider><Shell /></DataProvider></AccountProvider></ErrorBoundary>;
}
