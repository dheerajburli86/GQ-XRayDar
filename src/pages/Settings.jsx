// Dashboard settings (owner, Dec 2026): one place for how the app looks and behaves for this person. Everything here is
// a saved preference (synced to the account where the key is in SYNC_KEYS); nothing changes market data or calculations.
import { PrivacySettings } from "../components/PrivacySettings.jsx";
import { useEffect, useState } from "react";
import { isHidden } from "../lib/features.js";
import { useData } from "../data/store.jsx";
import { usePersistent, load, save } from "../lib/storage.js";
import { PageHead, Tabs, Seg, Check, Select } from "../components/ui.jsx";
import { FontSizer } from "../components/FontSizer.jsx";
import { TickerManager } from "../components/Tickers.jsx";
import { NAV_TREE, NOT_IN_MENU } from "../lib/nav.js";
import { applyMenuPrefs, moveIn, EMPTY_MENU_PREFS } from "../lib/menuPrefs.js";
import { SOUNDS, DEFAULT_SOUNDS, playSound } from "../lib/sound.js";
import { FONTS, DEFAULT_FONT } from "../lib/fonts.js";
import { GUIDE_PREFS } from "../lib/guide/bus.js";
import { IndicatorSettingsPanel } from "../components/IndicatorSettings.jsx";
import { href } from "../lib/router.js";
import { DEFAULT_FEATURES, DEFAULT_LAUNCH } from "../lib/uiPrefs.js";

const TABS = [
  { value: "look", label: "Appearance" }, { value: "menu", label: "Left menu" }, { value: "sound", label: "Notifications & sounds" },
  { value: "home", label: "Home page" }, { value: "features", label: "Features" }, { value: "charts", label: "Charts & indicators" }, { value: "privacy", label: "Privacy" }, { value: "reset", label: "Reset" },
];

export default function Settings({ route }) {
  const [tab, setTab] = useState(TABS.some((t) => t.value === route.query.tab) ? route.query.tab : "look");
  return (
    <div className="stack settings-page">
      <PageHead title="Settings" sub="Make the dashboard yours: look, left menu, sounds, home page and which features you see. Saved to your account, so they follow you to every device." />
      <Tabs value={tab} onChange={setTab} tabs={TABS} />
      {/* the controls here explain themselves; no ⓘ on every tick box */}
      <div className="stack" data-nohelp>
      {tab === "look" && <Look />}
      {tab === "menu" && <Menu />}
      {tab === "sound" && <Sounds />}
      {tab === "home" && <Home />}
      {tab === "features" && <Features />}
      {tab === "charts" && <div className="card"><IndicatorSettingsPanel /></div>}
      {tab === "privacy" && <PrivacySettings />}
      {tab === "reset" && <Reset />}
      </div>
    </div>
  );
}

const Row = ({ label, help, children }) => (
  <div className="set-row"><div className="set-l"><b>{label}</b>{help && <div className="small muted">{help}</div>}</div><div className="set-c">{children}</div></div>
);

function Look() {
  const d = useData(), s = d.settings;
  const [font, setFont] = usePersistent("ui.font", DEFAULT_FONT);
  // the samples are drawn in their own typeface
  useEffect(() => { FONTS.forEach((f) => f.load?.().catch(() => {})); }, []);
  return (
    <div className="card stack">
      <Row label="Theme" help="Film is white on black, paper is black on white. The menu stays black in both."><Seg value={s.theme} options={[{ value: "light", label: "Paper (light)" }, { value: "dark", label: "Film (dark)" }, { value: "system", label: "Same as device" }]} onChange={(v) => d.setSetting("theme", v)} /></Row>
      <div className="set-row"><div className="set-l"><b>Typeface</b><div className="small muted">Changes every page and chart at once.</div></div>
        <div className="font-pick">{FONTS.map((f) => <button key={f.key} className={`font-card ${font === f.key ? "on" : ""}`} onClick={() => setFont(f.key)} aria-pressed={font === f.key} style={{ fontFamily: `${f.head}, sans-serif` }}>
          <span className="font-ag">₹1,240.55</span><b>{f.label}</b><span className="small muted">{f.note}</span></button>)}</div></div>
      <Row label="Text size" help="Every page and chart follows it."><FontSizer /></Row>
      <Row label="Default market" help="Which market pages open on (Central Command, Heatmaps, market briefs and others)."><Seg value={s.market} options={["India", "US", "Global"]} onChange={(v) => d.setSetting("market", v)} /></Row>
      <Row label="Indian market caps in" help="How rupee market caps are written."><Seg value={s.inrUnit || "cr"} options={[{ value: "cr", label: "₹ Crore" }, { value: "mn", label: "₹ Million" }, { value: "full", label: "Full rupees" }]} onChange={(v) => d.setSetting("inrUnit", v)} /></Row>
      <Row label="Returns shown in" help="Local currency of each market, or everything in US dollars."><Seg value={s.ccy} options={[{ value: "LCL", label: "Local currency" }, { value: "USD", label: "US dollars" }]} onChange={(v) => d.setSetting("ccy", v)} /></Row>
      <Row label="Default period" help="The return period pages start on."><Seg value={s.horizon} options={["1W", "1M", "3M", "6M", "12M"]} onChange={(v) => d.setSetting("horizon", v)} /></Row>
    </div>
  );
}

function Menu() {
  const [prefs, setPrefs] = usePersistent("menu.prefs", EMPTY_MENU_PREFS);
  const [w, setW] = usePersistent("navWidth.v2", 300);
  const [collapsed, setCollapsed] = usePersistent("navCollapsed", false);
  const [, setOpen] = usePersistent("nav.open.v2", {});
  const p = { ...EMPTY_MENU_PREFS, ...(prefs || {}) };
  const hidden = new Set(p.hidden || []);
  const tree = applyMenuPrefs(NAV_TREE.filter(([g]) => g !== "Settings").map(([g, items]) => [g, items.filter(([k, , , kids]) => !NOT_IN_MENU.has(k) && (!isHidden(k) || (kids || []).some(([c]) => !isHidden(c.split("?")[0])))).map(([k, ic, l, kids]) => [k, ic, l, kids ? kids.filter(([c]) => !isHidden(c.split("?")[0])) : kids])]).filter(([, it]) => it.length), p, { keepHidden: true });
  const set = (patch) => setPrefs({ ...p, ...patch });
  const toggle = (k, show) => { const h = new Set(hidden); if (show) h.delete(k); else h.add(k); set({ hidden: [...h] }); };
  const moveGroup = (i, dir) => set({ groups: moveIn(tree.map(([g]) => g), i, dir) });
  const moveItem = (g, items, i, dir) => set({ items: { ...p.items, [g]: moveIn(items.map(([k]) => k), i, dir) } });
  const parents = tree.flatMap(([, items]) => items.filter(([, , , kids]) => kids?.length).map(([k]) => k));
  return (
    <div className="stack">
      <div className="card stack">
        <Row label="Menu width" help="You can also drag the menu's right edge."><span className="row" style={{ gap: 8 }}><input type="range" min={160} max={520} value={+w || 228} onChange={(e) => setW(+e.target.value)} /><span className="mono small">{+w || 228}px</span><button className="btn sm ghost" onClick={() => setW(228)}>Reset</button></span></Row>
        <Row label="Menu style" help="Icons only gives the page more room; click the GQ logo to switch any time."><Seg value={collapsed ? "icons" : "full"} options={[{ value: "full", label: "Icons and names" }, { value: "icons", label: "Icons only" }]} onChange={(v) => setCollapsed(v === "icons")} /></Row>
        <Row label="Dropdowns" help="Whether each section's list starts open."><span className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => setOpen(Object.fromEntries(parents.map((k) => [k, true])))}>Open all</button><button className="btn sm" onClick={() => setOpen(Object.fromEntries(parents.map((k) => [k, false])))}>Close all</button><button className="btn sm ghost" onClick={() => setOpen({ portfolio: true })}>As it came</button></span></Row>
      </div>
      <div className="card stack">
        <div className="row between"><h3 style={{ margin: 0 }}>Order and Visibility</h3><button className="btn sm ghost" onClick={() => setPrefs(EMPTY_MENU_PREFS)}>Reset menu</button></div>
        <div className="small muted">Use ▲ ▼ to move a section or an item, or drag items and section headings directly in the left menu; untick an item to hide it from your menu. Hidden pages still open from links and search. The Heatmaps list is ordered on the Heatmaps page (⚙ Customise).</div>
        {tree.map(([g, items], gi) => (
          <div key={g} className="menu-ed-group">
            <div className="menu-ed-g"><b>{g === "Start" ? "Top (no heading)" : g === "Main" ? "Main tools (no heading)" : g}</b><span className="row" style={{ gap: 2 }}><button className="btn sm ghost" disabled={gi === 0} onClick={() => moveGroup(gi, -1)} aria-label={`Move ${g} up`}>▲</button><button className="btn sm ghost" disabled={gi === tree.length - 1} onClick={() => moveGroup(gi, 1)} aria-label={`Move ${g} down`}>▼</button></span></div>
            {items.map(([k, ic, l, kids], i) => (
              <div key={k} className={`menu-ed-item ${hidden.has(k) ? "off" : ""}`}>
                <div className="row between">
                  <Check checked={!hidden.has(k)} onChange={(v) => toggle(k, v)}><span className="ic">{ic}</span> {l}</Check>
                  <span className="row" style={{ gap: 2 }}><button className="btn sm ghost" disabled={i === 0} onClick={() => moveItem(g, items, i, -1)} aria-label={`Move ${l} up`}>▲</button><button className="btn sm ghost" disabled={i === items.length - 1} onClick={() => moveItem(g, items, i, 1)} aria-label={`Move ${l} down`}>▼</button></span>
                </div>
                {kids?.length > 0 && !hidden.has(k) && <div className="menu-ed-kids">{kids.map(([c, i2, l2]) => <Check key={c} checked={!hidden.has(c)} onChange={(v) => toggle(c, v)}><span className="ic">{i2}</span> {l2}</Check>)}</div>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Sounds() {
  const [s0, setS] = usePersistent("ui.sounds", DEFAULT_SOUNDS);
  const s = { ...DEFAULT_SOUNDS, ...(s0 || {}) };
  const set = (patch) => setS({ ...s, ...patch });
  const [perm, setPerm] = useState(typeof Notification !== "undefined" ? Notification.permission : "unsupported");
  const ask = async () => { if (typeof Notification === "undefined") return; setPerm(await Notification.requestPermission()); };
  return (
    <div className="card stack">
      <Row label="New chat message" help="Plays when someone messages you in XRD Chat."><span className="row" style={{ gap: 6 }}><Select value={s.chat} options={SOUNDS} onChange={(v) => { set({ chat: v }); playSound(v, s.volume); }} /><button className="btn sm" onClick={() => playSound(s.chat, s.volume)}>▶ Test</button></span></Row>
      <Row label="New alert" help="Plays when one of your alerts fires while the app is open."><span className="row" style={{ gap: 6 }}><Select value={s.alert} options={SOUNDS} onChange={(v) => { set({ alert: v }); playSound(v, s.volume); }} /><button className="btn sm" onClick={() => playSound(s.alert, s.volume)}>▶ Test</button></span></Row>
      <Row label="Volume"><span className="row" style={{ gap: 8 }}><input type="range" min={0} max={1} step={0.05} value={s.volume} onChange={(e) => set({ volume: +e.target.value })} onMouseUp={() => playSound(s.chat, s.volume)} /><span className="mono small">{Math.round(s.volume * 100)}%</span></span></Row>
      <Row label="Pop-up notifications" help="A notification from your browser, even when this tab is in the background.">
        <div className="stack" style={{ gap: 4 }}>
          <Check checked={s.desktopChat} onChange={(v) => { set({ desktopChat: v }); if (v && perm === "default") ask(); }}>For new chat messages</Check>
          <Check checked={s.desktopAlert} onChange={(v) => { set({ desktopAlert: v }); if (v && perm === "default") ask(); }}>For alerts</Check>
          <span className="small muted">Browser permission: <b>{perm === "granted" ? "allowed" : perm === "denied" ? "blocked (change it in your browser's site settings)" : perm === "unsupported" ? "not supported here" : "not asked yet"}</b> {perm === "default" && <button className="btn sm" onClick={ask}>Allow</button>}</span>
        </div>
      </Row>
      <Row label="Quiet hours" help="No sounds or pop-ups in this window; the red count still updates.">
        <span className="row" style={{ gap: 6 }}><Check checked={s.quietHours} onChange={(v) => set({ quietHours: v })}>On</Check><input type="time" value={s.quietFrom} onChange={(e) => set({ quietFrom: e.target.value })} /> to <input type="time" value={s.quietTo} onChange={(e) => set({ quietTo: e.target.value })} /></span>
      </Row>
      <div className="small muted">Telegram and phone alerts are set on the <a href={href("alerts", { tab: "telegram" })}>Alerts page</a>.</div>
    </div>
  );
}

function Home() {
  const [lay, setLay] = usePersistent("home.layout", null);
  const [g0, setG] = usePersistent("guide.prefs", GUIDE_PREFS);
  const g = { ...GUIDE_PREFS, ...(g0 || {}) };
  // the shortcut sections and the guide are home widgets (meeting 2026-12-09): ticking adds one, unticking removes it
  const ws = lay?.v === 2 ? lay.widgets || [] : null;
  const has = (id) => (ws ? ws.some((w) => w.id === id) : true);
  const toggle = (id, w0, on) => {
    if (!ws) return;
    const rest = ws.filter((w) => w.id !== id);
    setLay({ ...lay, widgets: on ? [{ ...w0, id, g: null }, ...rest] : rest });
  };
  return (
    <div className="card stack">
      {!ws && <div className="small muted">Open the home page once and these switches will follow your layout.</div>}
      <Row label="Sections on the home page" help="They are widgets like the others: move and resize them on the home page."><div className="stack" style={{ gap: 4 }}>
        <Check checked={has("launch-cc")} onChange={(v) => toggle("launch-cc", { type: "launch", section: "cc" }, v)}>Central Command (Indian / US / Global)</Check>
        <Check checked={has("launch-ac")} onChange={(v) => toggle("launch-ac", { type: "launch", section: "ac" }, v)}>Analysis Centre shortcuts</Check>
        <Check checked={has("launch-ue")} onChange={(v) => toggle("launch-ue", { type: "launch", section: "ue" }, v)}>User Essentials (XRD Chat, Portfolio, Watchlists)</Check>
        <Check checked={has("guide")} onChange={(v) => toggle("guide", { type: "guide" }, v)}>Guide to Every Page</Check>
      </div></Row>
      <Row label="Welcome" help="Ray greets you when you open XRayDar and asks what you want to work on."><Seg value={g.welcome} options={[{ value: "full", label: "Full screen" }, { value: "small", label: "Small card" }, { value: "off", label: "Off" }]} onChange={(v) => setG({ ...g, welcome: v })} /></Row>
      <Row label="Read demonstrations aloud" help="Uses the voice you picked in the GQ Agent."><Seg value={g.voice ? "on" : "off"} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={(v) => setG({ ...g, voice: v === "on" })} /></Row>
      <Row label="Scrolling tickers" help="Strips under the top bar. Make as many as you like, each with stocks, ETFs, indices and / or news."><TickerManager /></Row>
      <Row label="Home widgets" help="Add, remove, move and resize them on the home page itself."><a className="btn sm" href={href("home")}>Open Home → Customise</a></Row>
    </div>
  );
}

function Features() {
  const [f0, setF] = usePersistent("ui.features", DEFAULT_FEATURES);
  const f = { ...DEFAULT_FEATURES, ...(f0 || {}) };
  const [help, setHelp] = useState(() => load("help.icons", true) !== false);
  const flipHelp = (on) => { if (on !== help) window.dispatchEvent(new Event("gqta-help-toggle")); setHelp(on); };
  useEffect(() => { const h = () => setHelp(load("help.icons", true) !== false); window.addEventListener("gqta-store", h); return () => window.removeEventListener("gqta-store", h); }, []);
  return (
    <div className="stack">
      <div className="card stack">
        <Row label="ⓘ explainers" help="The small ⓘ next to headings and labels that explain what things mean."><Seg value={help ? "on" : "off"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => flipHelp(v === "on")} /></Row>
        <Row label="Plain words on every page" help="One simple sentence under each page title, the figures said in words, and How to read this page."><Seg value={f.plainWords !== false ? "on" : "off"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => setF({ ...f, plainWords: v === "on" })} /></Row>
        <Row label="Left menu shows" help="Main pages is a short menu of the pages most people use. Nothing is removed: every other page is still found by search."><Seg value={f.mainMenu ? "main" : "all"} options={[{ value: "all", label: "All pages" }, { value: "main", label: "Main pages" }]} onChange={(v) => setF({ ...f, mainMenu: v === "main" })} /></Row>
        <Row label="GQ Agent button" help="The ✦ GQ Agent button in the top bar and under Central Command in the left menu."><Seg value={f.agentTab ? "on" : "off"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => setF({ ...f, agentTab: v === "on" })} /></Row>
        <Row label="XRD Chat button in the top bar"><Seg value={f.chatButton ? "on" : "off"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => setF({ ...f, chatButton: v === "on" })} /></Row>
        <Row label="Download and share buttons" help="PNG / PDF under View in the top bar."><Seg value={f.topTools ? "on" : "off"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => setF({ ...f, topTools: v === "on" })} /></Row>
        <Row label="Resize any section" help="Drag the edge or the corner of a card, table or chart on any page. View in the top bar puts sizes back."><Seg value={f.resize ? "on" : "off"} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={(v) => setF({ ...f, resize: v === "on" })} /></Row>
        <Row label="Back button" help="The big ← Back at the top of every page."><Seg value={f.backBar ? "on" : "off"} options={[{ value: "on", label: "Show" }, { value: "off", label: "Hide" }]} onChange={(v) => setF({ ...f, backBar: v === "on" })} /></Row>
      </div>
    </div>
  );
}

function Reset() {
  const defaults = { "menu.prefs": EMPTY_MENU_PREFS, "nav.open.v2": {}, "navWidth.v2": 300, navCollapsed: false, "ui.sounds": DEFAULT_SOUNDS, "ui.features": DEFAULT_FEATURES,
    "home.launch": DEFAULT_LAUNCH, "home.guide": true, "home.cols": "auto", "news.ticker": true, tickers: null, "ui.font": DEFAULT_FONT, "guide.prefs": GUIDE_PREFS };
  const [done, setDone] = useState(false);
  return (
    <div className="card stack">
      <div>Put the menu, sounds, home page sections, features, typeface and guide back as they came. Your watchlists, portfolios, alerts, notes, My Home widgets and chart settings are <b>not</b> touched.</div>
      <div><button className="btn" onClick={() => { if (!confirm("Reset these dashboard settings?")) return; for (const [k, v] of Object.entries(defaults)) save(k, v); if (load("help.icons", true) === false) window.dispatchEvent(new Event("gqta-help-toggle")); setDone(true); }}>Reset dashboard settings</button>{done && <span className="small pos" style={{ marginLeft: 8 }}>Done. Everything is back as it came.</span>}</div>
    </div>
  );
}
