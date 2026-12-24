// Set up three kinds of alert the server checks: intraday readings, raw-material moves and theme filings.
import { useState } from "react";
import { uid } from "../lib/storage.js";
import { Select, Check, Empty } from "./ui.jsx";
import { INTRADAY_EVENTS } from "../../engine/eventAlerts.js";
import { THEMES } from "../../engine/themes.js";
const name = (t) => t.name || t[0];
export function EventAlerts({ rules, setRules, wls }) {
  const lists = Object.entries(wls || {}), [wl, setWl] = useState(""), list = wl || lists[0]?.[0] || "", [ev, setEv] = useState({ orbUp: true, orbDown: true }), [pct, setPct] = useState(5), [theme, setTheme] = useState(name(THEMES[0]));
  const mine = rules.filter((r) => ["intraday", "raw", "theme"].includes(r.kind));
  const add = (r) => setRules([...rules, { id: uid(), enabled: true, ...r }]);
  const pick = <Select label="Watchlist" value={list} onChange={setWl} options={lists.map(([k, v]) => ({ value: k, label: v.name }))} />;
  return <div className="stack">
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Intraday (Checked Every Few Minutes While The Market Is Open)</h4>
      {!lists.length ? <Empty>Make a watchlist first.</Empty> : <><div className="row wrap" style={{ gap: 10 }}>{pick}</div>
        {Object.entries(INTRADAY_EVENTS).map(([k, l]) => <Check key={k} checked={!!ev[k]} onChange={(v) => setEv({ ...ev, [k]: v })}>{l}</Check>)}
        <button className="btn sm primary" onClick={() => add({ kind: "intraday", watchlistId: list, events: ev, name: `Intraday · ${wls[list]?.name}` })}>Add intraday alert</button>
        <div className="small muted">India and US stocks, first 60 of the list, each event once a day.</div></>}</div>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Raw Materials</h4>
      {!lists.length ? <Empty>Make a watchlist first.</Empty> : <div className="row wrap" style={{ gap: 10, alignItems: "end" }}>{pick}<label className="small muted">Weekly move of at least %<input className="input sm" type="number" min="1" style={{ width: 70, display: "block" }} value={pct} onChange={(e) => setPct(+e.target.value)} /></label><button className="btn sm primary" onClick={() => add({ kind: "raw", watchlistId: list, pct, name: `Raw materials · ${wls[list]?.name}` })}>Add raw-material alert</button></div>}
      <div className="small muted">Tells you when oil, metals or farm goods move sharply, and which companies on the list buy or sell them (by the kind of business).</div></div>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Theme Filings</h4>
      <div className="row wrap" style={{ gap: 10, alignItems: "end" }}><Select label="Theme" value={theme} onChange={setTheme} options={THEMES.map((t) => ({ value: name(t), label: name(t) }))} /><button className="btn sm primary" onClick={() => add({ kind: "theme", theme, name: `Theme · ${theme}` })}>Add theme alert</button></div>
      <div className="small muted">Orders, acquisitions, fund raising and offers filed by any Indian company of the theme, on your lists or not.</div></div>
    <div className="card"><h4 style={{ margin: "0 0 6px" }}>Your Alerts Of These Kinds</h4>
      {!mine.length ? <Empty>None yet.</Empty> : mine.map((r) => <div key={r.id} className="row between wrap"><span>{r.name}</span><button className="btn sm ghost" onClick={() => setRules(rules.filter((x) => x.id !== r.id))}>✕</button></div>)}</div>
  </div>;
}
