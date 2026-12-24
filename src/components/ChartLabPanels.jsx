// The chart lab's tool panels (owner's additional feature list): indicators, own formulas,
// drawings (with alerts), conditional projections, bar replay with practice orders,
// seasonality and market profile. They only edit settings; every number comes from engine/.
import { STUDY_NOTE } from "../../engine/studyNotes.js";
import { useMemo, useState } from "react";
import { Check, Badge, Seg } from "./ui.jsx";
import { STUDIES, MA_KINDS, SOURCE_STUDIES, SOURCES, DERIVED_SOURCES, SOURCE_LABEL, CUSTOM_MA_KINDS } from "../../engine/studies.js";
import { DRAW_TOOLS, alertLevels, measureStats } from "../../engine/drawings.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { setLocked, setHidden, setAll, removeOne, clearUnlocked, counts, alertsFor, dropAlertsFor, toggleAlertEnabled } from "../../engine/drawingList.js";
import { FORMULA_HELP, parseFormula, isCondition, importFormulas, exportFormulas } from "../../engine/formula.js";
import { confluenceAcross } from "../../engine/confluence.js";
import { METHODS, parseProjectionText } from "../../engine/projection.js";
import { paperStats } from "../../engine/paperStats.js";
import { seasonality } from "../../engine/seasonality.js";
import { tpoProfiles } from "../../engine/chartTools.js";
import { exportCsv } from "../lib/exporters.js";
import { usePersistent, uid } from "../lib/storage.js";
import { usePanelMode } from "../lib/overlayPanes.js";
import { listInputs, dependentsOf, removeWithDependents, listInstances, describeInput } from "../../engine/indicatorGraph.js";

// studies drawn only as green / red bars: their colours are the up / down pair, not a line colour
const HIST_ONLY = new Set(["cmf", "elder", "force", "chaikinOsc", "coppock", "volosc", "ao", "bop"]);
// which studies have up / down colours (dots, bars, upper / lower level lines, pivot R / S lines)
const UPDOWN = (s) => ["psar", "supertrend", "pivots", "ppo", "macd"].includes(s.key) || HIST_ONLY.has(s.key) || ("hi" in (s.params || {}));
const UP_TITLE = (s) => (["psar", "supertrend"].includes(s.key) ? "Colour when the trend is up / down" : s.key === "pivots" ? "Support (S) / resistance (R) lines" : HIST_ONLY.has(s.key) || s.key === "ppo" ? "Bars above / below zero" : "Lower / upper level lines");
import { indexAt, baseKey, isCopyKey } from "../lib/chartOverlays.js";
import { indicatorSources } from "../lib/indicatorSources.js";
import { ShareButton } from "./Share.jsx";

const pct = (v, d = 2) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(d)}%`);

/** Inputs a moving average / indicator can be built on besides price: every output of every indicator already on the chart, named in full
 *  ("RSI 2 — RSI 1 (14)", "MACD 1 — Histogram"), never one that would make a circle (Technical Specification, Input Series). The one
 *  already chosen stays listed, so an old saved layout still reads. Price is always offered by the caller. */
function IndicatorSources({ studies = {}, selfKey = "", current }) {
  const items = listInputs(studies, selfKey).filter((x) => x.group !== "Price Data");
  const legacy = indicatorSources(studies, selfKey, current).filter(([v]) => v === "rsc" || v === current);
  const have = new Set(items.map((x) => x.value));
  // RSI and RSC are always offered as inputs, even when only the toolbar's own RSI / RSC switch is on (no RSI study exists then)
  const always = [["rsi", "RSI (14)"], ["rsc", "RSC (vs benchmark)"]];
  const extra = [...always, ...legacy].filter(([v], i, a) => !have.has(v) && a.findIndex(([w]) => w === v) === i);
  if (current && /^ind:/.test(current) && !have.has(current)) extra.push([current, `${describeInput(studies, current)} (not available)`]);
  return items.length || extra.length ? <optgroup label="Existing Indicators">{items.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}{extra.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</optgroup> : null;
}
/** Where an indicator is shown: the shared indicator panel under the price (default, all overlapping), its own panel,
 *  another indicator's panel (same scale), or over the price chart. */
function DisplaySelect({ st, set, panes }) {
  const v = st.display === "price" ? "price" : st.display === "own" ? "own" : st.join ? `join:${st.join}` : "";
  return (
    <label className="small muted stack" style={{ gap: 2 }} title="Indicator panel: the one panel under the price where all indicators overlap, each on its own scale. Its own panel: a separate panel. Add to another indicator: shares that indicator's scale. On the price chart: drawn over the candles.">show in
      <select className="input sm" value={v} onChange={(e) => { const x = e.target.value; set(x === "price" ? { display: "price", join: undefined } : x === "own" ? { display: "own", join: undefined } : x.startsWith("join:") ? { display: undefined, join: x.slice(5) } : { display: undefined, join: undefined }); }}>
        <option value="">Indicator panel (overlapping)</option>
        <option value="own">Its own panel</option>
        {panes.map((p) => <option key={p.value} value={`join:${p.value}`}>Add to {p.label} (same scale)</option>)}
        <option value="price">On the price chart</option>
      </select></label>
  );
}
/** One indicator's settings: its periods / levels, price source, line width and colours. */
function StudySettings({ s, st, set, studies = {}, selfKey = "", panes = [] }) {
  const params = { ...s.params, ...(st.params || {}) };
  const keys = Object.keys(params);
  return (
    <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
      {!keys.length && <span className="small muted">This indicator has no settings to change.</span>}
      {keys.map((k) => {
        const val = params[k];
        if (k === "kind") return <label key={k} className="small muted stack" style={{ gap: 2 }}>{s.key === "pivots" ? "type" : "average type"}<select className="input sm" value={val} onChange={(e) => set(s.key, { params: { ...params, kind: e.target.value } })}>{(s.key === "pivots" ? ["standard", "fibonacci", "camarilla", "woodie", "demark"] : MA_KINDS).map((x) => <option key={x}>{x}</option>)}</select></label>;
        if (k === "session") return <label key={k} className="small muted stack" style={{ gap: 2 }}>session<select className="input sm" value={val} onChange={(e) => set(s.key, { params: { ...params, session: e.target.value } })}>{[["Auto", "auto"], ["D", "day"], ["W", "week"], ["M", "month"], ["Q", "quarter"], ["Y", "year"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>;
        if (k === "centered") return <Check key={k} checked={!!+val} onChange={(on) => set(s.key, { params: { ...params, centered: on ? 1 : 0 } })}>centred</Check>;
        if (k === "source") return null;
        return <label key={k} className="small muted stack" style={{ gap: 2 }}>{PARAM_LABEL[k] || k}<input className="input sm" style={{ width: 70 }} value={val ?? ""} onChange={(e) => set(s.key, { params: { ...params, [k]: e.target.value } })} /></label>;
      })}
      {s.pane !== "price" && <DisplaySelect st={st} set={(patch) => set(s.key, patch)} panes={panes.filter((p) => p.value !== selfKey)} />}
      {SOURCE_STUDIES.has(s.key) && <label className="small muted stack" style={{ gap: 2 }} title={s.pane === "price" ? "Price used" : "What the indicator is computed on: price, the RSI, the RSI of RSI, or RSC against the comparison series"}>{s.pane === "price" ? "price used" : "input"}<select className="input sm" value={params.source || "close"} onChange={(e) => set(s.key, { params: { ...params, source: e.target.value } })}>
        <optgroup label="Price">{SOURCES.map((x) => <option key={x} value={x}>{SOURCE_LABEL[x] || x}</option>)}</optgroup>
        {(s.pane !== "price" || /^ma\d?$/.test(s.key)) && <IndicatorSources studies={studies} selfKey={selfKey} current={params.source} />}
      </select></label>}
      {!HIST_ONLY.has(s.key) && s.key !== "pivots" && <label className="small muted stack" style={{ gap: 2 }} title="Line width">line width<select className="input sm" value={st.width || ""} onChange={(e) => set(s.key, { width: e.target.value })}><option value="">auto</option>{[1, 2, 3, 4].map((x) => <option key={x}>{x}</option>)}</select></label>}
      {!["psar", "supertrend"].includes(s.key) && !HIST_ONLY.has(s.key) && <label className="small muted stack" style={{ gap: 2 }}>colour<input type="color" value={st.color || (s.key === "pivots" ? "#e5e7eb" : "#38bdf8")} onChange={(e) => set(s.key, { color: e.target.value })} title={s.key === "pivots" ? "Colour of the pivot (P) line" : "Colour of the main line"} /></label>}
      {UPDOWN(s) && <>
        <label className="small muted stack" style={{ gap: 2 }} title={UP_TITLE(s)}>up colour<input type="color" value={st.upColor || "#16a34a"} onChange={(e) => set(s.key, { upColor: e.target.value })} /></label>
        <label className="small muted stack" style={{ gap: 2 }} title={UP_TITLE(s)}>down colour<input type="color" value={st.downColor || "#dc2626"} onChange={(e) => set(s.key, { downColor: e.target.value })} /></label></>}
      {(st.color || st.width || st.params || st.upColor || st.downColor) && <button className="btn sm" title="Back to the starting values" onClick={() => set(s.key, { color: undefined, width: undefined, params: undefined, upColor: undefined, downColor: undefined, display: undefined, join: undefined })}>↺ Reset</button>}
    </div>
  );
}
const PARAM_LABEL = { n: "period", hi: "upper level", lo: "lower level", fast: "fast period", slow: "slow period", signal: "signal period", k: "%K / width", d: "%D", m: "multiplier", mult: "multiplier", step: "step", max: "max", level: "level", smooth: "smoothing" };

/** Indicators: pick one from a dropdown, set it up, add it. Any indicator can be added as many times as wanted (two RSIs of
 *  different periods, any number of moving averages; meeting 2026-12-09): the first copy is studies[key], every further
 *  copy studies["key~id"]. The ones on the chart are chips (click to edit that copy, ✕ to remove it). */
const shortParams = (st) => { const p = st?.params || {}; const bits = [p.kind, p.n, p.fast && `${p.fast}/${p.slow}/${p.signal}`].filter((x) => x != null && x !== ""); return bits.length ? ` ${bits.join(" ")}` : ""; };
export function StudiesPanel({ studies = {}, onChange }) {
  const mas = Array.isArray(studies.mas) ? studies.mas : [];
  const setMas = (list) => onChange({ ...studies, mas: list });
  const list = STUDIES.filter((s) => s.key !== "avwap");
  // ma2 / ma3 were the second and third moving average before copies existed: still drawn and listed when on, not offered
  const offered = list.filter((s) => !["ma2", "ma3", "rsi2"].includes(s.key) || studies[s.key]?.on);   // rsi2 (stand-alone RSI of RSI) is not offered: add an RSI and pick RSI as its input
  const byKey = new Map(list.map((x) => [x.key, x]));
  const activeKeys = Object.keys(studies).filter((k) => k !== "mas" && studies[k]?.on && byKey.has(baseKey(k)));
  const copiesOf = (base) => activeKeys.filter((k) => baseKey(k) === base);
  const [selK, setSelK] = useState(() => activeKeys[0] || "ma");
  const [panelMode, setPanelMode] = usePanelMode();
  const base = byKey.has(baseKey(selK)) ? baseKey(selK) : "ma";
  const s = byKey.get(base);
  const st = studies[selK] || {};
  const isOn = !!st.on;
  const set = (k, patch) => onChange({ ...studies, [k]: { ...(studies[k] || {}), ...patch } });
  const labelOf = (k) => { const x = byKey.get(baseKey(k)); const c = copiesOf(baseKey(k)); const i = c.indexOf(k); const name = c.length > 1 ? (x?.label || k).replace(/ \(.*\)$/, "") : x?.label || k; return `${name}${c.length > 1 ? shortParams({ params: { ...(x?.params || {}), ...(studies[k]?.params || {}) } }) || ` #${i + 1}` : shortParams(studies[k])}`; };
  const drop = (k) => {
    // deleting an indicator that others are built on: say which, and let the person cancel or take them along (spec: dependency warning)
    const deps = dependentsOf(studies, k);
    if (deps.length && !window.confirm(`${nameOf(k)} is the input of: ${deps.map((d) => d.name).join(", ")}.\n\nOK removes ${nameOf(k)} and everything built on it. Cancel keeps all of them.`)) return;
    const r = removeWithDependents(studies, k);
    const next = isCopyKey(k) ? r.studies : { ...r.studies, [k]: { ...(studies[k] || {}), on: false } };
    onChange(next);
    if (k === selK || r.removed.includes(selK)) setSelK(baseKey(k));
  };
  const nameOf = (k) => listInstances(studies).find((i) => i.key === k)?.name || labelOf(k);
  const toggleHide = (k) => set(k, { hidden: !studies[k]?.hidden });
  const panePicks = activeKeys.filter((k) => byKey.get(baseKey(k))?.pane !== "price").map((k) => ({ value: k, label: labelOf(k) }));
  const add = () => {
    if (!isOn && (selK === base || isCopyKey(selK))) { set(selK, { on: true }); return; }
    // already on the chart: a further copy with the starting values, selected so its settings can be changed at once
    const k = `${base}~${uid()}`;
    onChange({ ...studies, [k]: { on: true } });
    setSelK(k);
  };
  const pick = (b) => { const c = copiesOf(b); setSelK(c[0] || b); };
  const groups = [["On the price chart", offered.filter((x) => x.pane === "price")], ["In the indicator panel below the price (or choose where)", offered.filter((x) => x.pane !== "price")]];
  return (
    <div className="stack" style={{ gap: 8 }} data-nohelp="">
      <div className="row small" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }} title="One indicator panel: RSI, RSI of RSI, MACD, RSC and the rest overlap in one panel under the price, each on its own scale (hover to read each). Separate panels: one panel per indicator. The price chart stays clean either way.">
        <span className="muted">Indicators below the price:</span>
        <span className="seg">
          <button type="button" className={panelMode === "shared" ? "on" : ""} onClick={() => setPanelMode("shared")}>One panel, overlapping</button>
          <button type="button" className={panelMode === "separate" ? "on" : ""} onClick={() => setPanelMode("separate")}>Separate panels</button>
        </span>
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className="small muted stack" style={{ gap: 2 }}>Select indicator
          <select className="input" style={{ minWidth: 280 }} value={base} onChange={(e) => pick(e.target.value)}>
            {groups.map(([g, xs]) => <optgroup key={g} label={g}>{xs.map((x) => { const n = copiesOf(x.key).length; return <option key={x.key} value={x.key}>{n ? `✓ ${n > 1 ? `(${n}) ` : ""}` : ""}{x.label}</option>; })}</optgroup>)}
          </select></label>
        <button className="btn primary" onClick={add} title={isOn ? "Add one more of this indicator, with its own settings" : "Put this indicator on the chart"}>{isOn ? `＋ Add another ${s.label.replace(/ \(.*\)$/, "")}` : "＋ Add to chart"}</button>
        {isOn && <button className="btn" onClick={() => drop(selK)}>Remove this one</button>}
      </div>
      <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px" }}>
        <div className="small" style={{ marginBottom: 6 }}><b>Indicator settings · {isOn ? labelOf(selK) : s.label}</b> <span className="muted">{s.pane === "price" ? "(drawn on the price chart)" : "(drawn in its own panel)"}{isOn ? "" : " · not on the chart yet"}</span></div>
        {STUDY_NOTE[base] && <div className="note small" style={{ marginBottom: 6 }}>{STUDY_NOTE[base]}</div>}
        <StudySettings s={s} st={st} set={(_k, patch) => set(selK, patch)} studies={studies} selfKey={selK} panes={panePicks} />
      </div>
      {activeKeys.length > 0 && <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <span className="small muted">On the chart:</span>
        {activeKeys.map((k) => <span key={k} className={`badge${k === selK ? " g" : ""}`} style={{ cursor: "pointer", display: "inline-flex", gap: 6, alignItems: "center" }} onClick={() => setSelK(k)} title="Click to change its settings"><span style={{ opacity: studies[k]?.hidden ? 0.45 : 1 }}>{labelOf(k)}</span>{byKey.get(baseKey(k))?.pane !== "price" && <a href="#" onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleHide(k); }} title={studies[k]?.hidden ? "Show it again" : "Hide it (anything built on it keeps working)"}>{studies[k]?.hidden ? "🙈" : "👁"}</a>}<a href="#" onClick={(e) => { e.preventDefault(); e.stopPropagation(); drop(k); }} title="Remove">✕</a></span>)}
        <button className="btn sm ghost" onClick={() => { onChange(Object.fromEntries(Object.entries(studies).filter(([k]) => !isCopyKey(k)).map(([k, v]) => [k, k === "mas" ? [] : { ...v, on: false }]))); setSelK(base); }}>Remove all</button>
      </div>}
      <CustomMas mas={mas} setMas={setMas} studies={studies} onAll={onChange} />
      <div className="small muted">Calculated on the candles of the chart's timeframe (a weekly ADX uses weekly candles). Anchored VWAP and anchored volume profile are drawing tools in the Chart lab.</div>
    </div>
  );
}

const MA_COLOURS = ["#38bdf8", "#f59e0b", "#a78bfa", "#22c55e", "#f43f5e", "#e5e7eb", "#14b8a6", "#eab308"];
/** Custom moving averages on the price chart: add as many as wanted, each Simple / Exponential (or another type), any period and colour. */
function CustomMas({ mas, setMas, studies = {}, onAll }) {
  // nothing is pre-filled: the type, the period and the price used are the user's own choice (owner 2026-12-08)
  const [draft, setDraft] = useState({ kind: "", n: "", source: "" });
  const upd = (id, patch) => setMas(mas.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  // one period or several at once ("12, 48, 96"): each becomes its own line; there is no limit on how many
  const periods = String(draft.n).split(/[\s,;]+/).filter(Boolean).map((x) => Math.round(+x));
  const ready = !!draft.kind && !!draft.source && periods.length > 0 && periods.every((n) => n >= 1 && n <= 2000);
  const add = () => { if (!ready) return; setMas([...mas, ...periods.map((n, i) => ({ id: uid(), on: true, kind: draft.kind, n, source: draft.source, color: MA_COLOURS[(mas.length + i) % MA_COLOURS.length], width: 2 }))]); setDraft({ kind: "", n: "", source: "" }); };
  const kindSel = (v, on, blank) => <select className="input sm" value={v} onChange={(e) => on(e.target.value)}>{blank && <option value="">Choose…</option>}{CUSTOM_MA_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
  const srcSel = (v, on, blank) => <select className="input sm" value={v} onChange={(e) => on(e.target.value)}>{blank && <option value="">Choose…</option>}<optgroup label="Price">{SOURCES.map((x) => <option key={x} value={x}>{SOURCE_LABEL[x] || x}</option>)}</optgroup><IndicatorSources studies={studies} current={v} /></select>;
  return (
    <div style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 10px" }}>
      <div className="small" style={{ marginBottom: 6 }}><b>Moving averages (as many as you like)</b> <span className="muted">(on the price chart, or on the RSI / RSC pane when the price used is RSI / RSC; add as many as you like, they all share that pane. Saved to your account.)</span></div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className="small muted stack" style={{ gap: 2 }}>type{kindSel(draft.kind, (kind) => setDraft({ ...draft, kind }), true)}</label>
        <label className="small muted stack" style={{ gap: 2 }}>period(s)<input className="input sm" style={{ width: 120 }} placeholder="e.g. 12, 48, 96" value={draft.n} onChange={(e) => setDraft({ ...draft, n: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} /></label>
        <label className="small muted stack" style={{ gap: 2 }}>price used{srcSel(draft.source, (source) => setDraft({ ...draft, source }), true)}</label>
        <button className="btn primary sm" disabled={!ready} title={ready ? "" : "Choose the type, one or more periods (12, 48, 96) and the price used"} onClick={add}>＋ Add {periods.length > 1 ? `${periods.length} moving averages` : "moving average"}</button>
      </div>
      {mas.length > 0 && <div className="stack" style={{ gap: 4, marginTop: 8 }}>
        {mas.map((m) => (
          <div key={m.id} className="row small" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <Check checked={m.on !== false} onChange={(on) => upd(m.id, { on })} color={m.color} />
            {kindSel(m.kind, (kind) => upd(m.id, { kind }))}
            <input className="input sm" style={{ width: 64 }} value={m.n} onChange={(e) => upd(m.id, { n: e.target.value })} title="Period" />
            {srcSel(m.source || "close", (source) => upd(m.id, { source }))}
            <input type="color" value={m.color || "#38bdf8"} onChange={(e) => upd(m.id, { color: e.target.value })} title="Colour" />
            <select className="input sm" value={m.width || 2} onChange={(e) => upd(m.id, { width: +e.target.value })} title="Line width">{[1, 2, 3, 4].map((x) => <option key={x}>{x}</option>)}</select>
            {/^ind:/.test(m.source || "") && <select className="input sm" value={m.join === "new" ? "new" : "parent"} onChange={(e) => upd(m.id, { join: e.target.value === "new" ? "new" : undefined })} title="Where the average is drawn: on the panel of the indicator it averages, or on a panel of its own"><option value="parent">On its indicator's panel</option><option value="new">New panel</option></select>}
            <button className="btn sm ghost" onClick={() => { const r = removeWithDependents({ ...studies, mas }, `ma:${m.id}`); if (r.removed.length > 1 && !window.confirm(`Other indicators are built on this average and are removed with it.`)) return; onAll({ ...r.studies, mas: r.studies.mas || [] }); }} title="Remove">✕</button>
          </div>))}
      </div>}
    </div>
  );
}

/** Own indicators written as formulas; saved for every chart. */
export function FormulaPanel({ list, setList, onScan }) {
  const [draft, setDraft] = useState({ name: "", formula: "", pane: "own", color: "#22d3ee" });
  const [imp, setImp] = useState(null);
  let err = null;
  try { if (draft.formula.trim()) parseFormula(draft.formula); } catch (e) { err = e.message; }
  const add = () => { if (err || !draft.formula.trim()) return; setList([...list, { id: uid(), on: true, name: draft.name || draft.formula.slice(0, 24), formula: draft.formula, pane: draft.pane, color: draft.color }]); setDraft({ ...draft, name: "", formula: "" }); };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <input className="input sm" style={{ width: 140 }} placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input className="input sm" style={{ flex: 1, minWidth: 260, fontFamily: "monospace" }} placeholder="e.g. ema(close, 10) - ema(close, 30)   or   rsi(close, 14) > 60 and close > ema(close, 50)" value={draft.formula} onChange={(e) => setDraft({ ...draft, formula: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        <Seg value={draft.pane} options={[{ value: "own", label: "Own pane" }, { value: "price", label: "On price" }]} onChange={(pane) => setDraft({ ...draft, pane })} />
        <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
        <button className="btn sm primary" disabled={!!err || !draft.formula.trim()} onClick={add}>Add</button>
      </div>
      {err && <div className="note warn small">{err}</div>}
      <div className="row small" style={{ gap: 6 }}>
        <label className="btn sm" title="Import formulas from a .txt or .json file: one 'name = formula' per line, or a JSON list. Only this formula language is read; Pine, AFL or JavaScript is not run.">
          Import file…<input type="file" accept=".txt,.json,.csv,.formula" style={{ display: "none" }} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (!f) return;
            const r = importFormulas(await f.text());
            const have = new Set(list.map((x) => `${x.name}|${x.formula}`));
            const fresh = r.items.filter((x) => !have.has(`${x.name}|${x.formula}`));
            if (fresh.length) setList([...list, ...fresh.map((x) => ({ id: uid(), on: true, ...x }))]);
            setImp({ added: fresh.length, dup: r.items.length - fresh.length, errors: r.errors, file: f.name });
          }} /></label>
        {list.length > 0 && <button className="btn sm" onClick={() => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([exportFormulas(list)], { type: "application/json" })); a.download = "my_formulas.json"; a.click(); }}>Export my formulas</button>}
        {imp && <span className={imp.errors.length ? "warn" : "muted"}>{imp.file}: {imp.added} added{imp.dup ? `, ${imp.dup} already there` : ""}{imp.errors.length ? `, ${imp.errors.length} not read` : ""}</span>}
      </div>
      {imp?.errors?.length > 0 && <div className="note warn small">{imp.errors.slice(0, 6).map((m, i) => <div key={i}>{m}</div>)}{imp.errors.length > 6 && <div>…and {imp.errors.length - 6} more</div>}</div>}
      {list.map((f) => (
        <div key={f.id} className="row small" style={{ gap: 6 }}>
          <Check checked={f.on} onChange={(on) => setList(list.map((x) => (x.id === f.id ? { ...x, on } : x)))} color={f.color}><b>{f.name}</b></Check>
          <span className="mono muted">{f.formula}</span>
          <Badge>{isCondition(f.formula) ? "condition: arrows where it starts" : f.pane === "price" ? "line on price" : "own pane"}</Badge>
          {isCondition(f.formula) && onScan && <button className="btn sm" onClick={() => onScan(f)}>Scan a watchlist</button>}
          <ShareButton sourceKey="customIndicators" item={f.id} title={f.name} label="" />
          <button className="btn sm ghost" onClick={() => setList(list.filter((x) => x.id !== f.id))}>✕</button>
        </div>
      ))}
      <details className="small"><summary>What a formula can use</summary>
        <div className="muted">Series: {FORMULA_HELP.series.join(", ")}, rsc (relative strength vs the "Compare with" series). Operators: + - * / &gt; &lt; &gt;= &lt;= == != and or not, a ? b : c.</div>
        <ul className="muted">{FORMULA_HELP.functions.map((x) => <li key={x} className="mono">{x}</li>)}</ul>
      </details>
    </div>
  );
}

/** Return and CAGR between the two points of a Measure drawing; change either date and the figures update at once (list 43). */
function MeasureCard({ dw, bars, onPoint }) {
  const m = measureStats(bars, dw);
  if (!m) return null;
  const sg = (x) => (x == null ? "—" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(2)}%`);
  const first = bars.time[0], last = bars.time[bars.time.length - 1];
  const col = (v) => (v == null ? undefined : v >= 0 ? "var(--up, #16a34a)" : "var(--down, #dc2626)");
  return (
    <div className="card tight" style={{ margin: "4px 0 6px 22px" }}>
      <div className="row small wrap" style={{ gap: 10 }}>
        <label className="muted">Start <input type="date" className="input sm" min={first} max={last} value={dw.a.time} onChange={(e) => e.target.value && onPoint("a", e.target.value)} /></label>
        <label className="muted">End <input type="date" className="input sm" min={first} max={last} value={dw.b.time} onChange={(e) => e.target.value && onPoint("b", e.target.value)} /></label>
      </div>
      <table className="tbl compact" style={{ marginTop: 4 }}><tbody>
        <tr><td className="muted">Starting date</td><td className="mono">{m.startDate}</td><td className="muted">Starting price</td><td className="num">{m.startPrice.toFixed(2)}</td></tr>
        <tr><td className="muted">Ending date</td><td className="mono">{m.endDate}</td><td className="muted">Ending price</td><td className="num">{m.endPrice.toFixed(2)}</td></tr>
        <tr><td className="muted">Total return</td><td><b style={{ color: col(m.totalReturn) }}>{sg(m.totalReturn)}</b></td><td className="muted">CAGR</td><td><b style={{ color: col(m.cagr) }}>{sg(m.cagr)}</b></td></tr>
      </tbody></table>
      <div className="small muted">{m.days} calendar days ({m.years.toFixed(2)} years), {m.bars} candles. Prices are the closes of those candles. CAGR = (end / start)^(1 / years) − 1.{m.short ? " The window is under 30 days, so CAGR is annualised from a very short period: read it with care." : ""} Prices are not adjusted for dividends.</div>
    </div>
  );
}

/** Drawings on this instrument: show / hide, lock, delete, and an alert on the drawing (the alert is linked to it). */
export function DrawingsPanel({ drawings, setDrawings, bars, sec, onAlert, alertRules = [], setAlertRules = null, notes = [] }) {
  const label = (t) => DRAW_TOOLS.find((x) => x.value === t)?.label || t;
  const n = counts(drawings);
  const del = (id) => { const next = removeOne(drawings, id); if (next === drawings) return; setDrawings(next); if (setAlertRules && alertsFor(alertRules, id).length) setAlertRules(dropAlertsFor(alertRules, id)); };
  const clear = () => { const next = clearUnlocked(drawings), gone = drawings.filter((x) => !next.includes(x)); setDrawings(next); if (setAlertRules && gone.some((g) => alertsFor(alertRules, g.id).length)) setAlertRules(gone.reduce((r, g) => dropAlertsFor(r, g.id), alertRules)); };
  return (
    <div className="stack" style={{ gap: 4 }}>
      {drawings.length > 0 && <div className="row small wrap" style={{ gap: 6 }}>
        <ShareButton sourceKey="drawings" item={sec.id} title={`Drawings on ${sec.symbol}`} label="Share these drawings" />
        <span className="muted">{n.total} drawn · {n.hidden} hidden · {n.locked} locked</span>
        <button className="btn sm" onClick={() => setDrawings(setAll(drawings, "hidden", n.hidden < n.total))}>{n.hidden < n.total ? "Hide all" : "Show all"}</button>
        <button className="btn sm" title="A locked drawing cannot be deleted, undone or cleared" onClick={() => setDrawings(setAll(drawings, "locked", n.locked < n.total))}>{n.locked < n.total ? "Lock all" : "Unlock all"}</button>
        <button className="btn sm ghost" disabled={n.locked === n.total} onClick={() => confirmTwice(`Delete every drawing that is not locked on ${sec.symbol}?`) && clear()}>Delete unlocked</button>
      </div>}
      {!drawings.length && <div className="small muted">Nothing drawn on {sec.symbol} yet. Pick a tool under Draw and click on the chart. Drawings are saved for this instrument and come back next time.</div>}
      {drawings.map((dw) => {
        const lv = dw.type === "trend" || dw.type === "channel" ? "line" : alertLevels({ ...dw, a: dw.a && { i: indexAt(bars.time, dw.a.time), price: dw.a.price }, b: dw.b && { i: indexAt(bars.time, dw.b.time), price: dw.b.price }, c: dw.c && { i: indexAt(bars.time, dw.c.time), price: dw.c.price } }, bars.time.length - 1);
        const al = alertsFor(alertRules, dw.id);
        return (
          <div key={dw.id}>
          <div className="row small" style={{ gap: 6 }}>
            <Check checked={!dw.hidden} onChange={(on) => setDrawings(setHidden(drawings, dw.id, !on))}><b>{label(dw.type)}</b></Check>
            <span className="muted mono">{[dw.a, dw.b, dw.c].filter(Boolean).map((p) => `${p.time} ${(+p.price).toFixed(2)}`).join(" → ")}{dw.text ? ` "${dw.text}"` : ""}</span>
            <button className={`btn sm ${dw.locked ? "primary" : "ghost"}`} title={dw.locked ? "Locked: it cannot be deleted, undone or cleared. Click to unlock" : "Lock this drawing so it cannot be deleted by accident"} onClick={() => setDrawings(setLocked(drawings, dw.id, !dw.locked))}>{dw.locked ? "Locked" : "Lock"}</button>
            {al.length > 0 ? <>
              <button className={`btn sm ${al[0].enabled ? "primary" : ""}`} title={al[0].enabled ? "This drawing has an alert. Click to pause it" : "The alert is paused. Click to switch it on"} onClick={() => setAlertRules && setAlertRules(al.reduce((r, x) => toggleAlertEnabled(r, x.id), alertRules))}>{al[0].enabled ? "Alert on" : "Alert paused"}</button>
              <button className="btn sm ghost" title="Remove the alert, keep the drawing" onClick={() => setAlertRules && setAlertRules(dropAlertsFor(alertRules, dw.id))}>Remove alert</button>
            </> : (lv === "line" || lv.length > 0) && <button className="btn sm" title="Alert when the close crosses this drawing" onClick={() => onAlert(dw, lv)}>Alert</button>}
            <button className="btn sm ghost" disabled={!!dw.locked} title={dw.locked ? "Unlock it first" : "Delete (its alert goes with it)"} onClick={() => del(dw.id)}>✕</button>
          </div>
          {dw.type === "measure" && <MeasureCard dw={dw} bars={bars} onPoint={(which, date) => {
            const t = bars.time; let k = -1; for (let i = 0; i < t.length; i++) { if (t[i] <= date) k = i; else break; }
            const i = Math.max(0, k);
            setDrawings(drawings.map((x) => (x.id === dw.id ? { ...x, [which]: { time: t[i], price: +bars.close[i].toFixed(4) } } : x)));
          }} />}
          </div>
        );
      })}
      {notes.map((n, i) => <div key={i} className="small muted">{n}</div>)}
    </div>
  );
}

/** Conditional projections for this instrument. */
export function ProjectionPanel({ list, setList, results, bars, tf, onAlert, shareId = null, shareTitle = "" }) {
  const blank = { name: "", side: "up", condition: "", targetKind: "price", targetValue: "", method: "atr", methodValue: "", horizon: 20, invalidate: "", onInvalid: "mark" };
  const [f, setF] = useState(blank);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState(null);
  let err = null;
  try { if (f.condition.trim()) parseFormula(f.condition); } catch (e) { err = e.message; }
  const add = (spec) => { setList([...list, { id: uid(), since: bars.time.at(-1), ...spec }]); };
  const fromForm = () => add({ name: f.name || (f.targetValue ? `${f.side} to ${f.targetValue}` : `${f.side} (${f.method})`), side: f.side, condition: f.condition,
    target: f.targetValue !== "" ? { kind: f.targetKind, value: +f.targetValue } : null, method: f.method, methodValue: f.methodValue, horizon: +f.horizon || 20, invalidate: f.invalidate, onInvalid: f.onInvalid });
  const fromText = () => { const r = parseProjectionText(text); setMsg(`Read as: ${r.understood.join(" · ")}${r.tf && r.tf !== tf ? ` — note: the chart is on ${tf}; switch the timeframe to ${r.tf} to run it there` : ""}`); add({ name: text.slice(0, 40), ...r.spec }); setText(""); };
  const res = new Map((results || []).map((r) => [r.id, r]));
  const csv = (p) => { const r = res.get(p.id); if (r?.path) exportCsv(`projection_${(p.name || "path").replace(/\W+/g, "_")}`, [{ label: "date", value: (x) => x.time }, { label: "projected", value: (x) => +x.value.toFixed(4) }, { label: "future", value: (x) => (x.future ? "yes" : "no") }], r.path); };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 6 }}>
        <input className="input sm" style={{ flex: 1 }} value={text} placeholder='Write it: "Project price to 2450 if RSC turns up and price breaks 2380" · "down 8% if close falls below 410, invalid above 432, 30 candles"' onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim() && fromText()} />
        <button className="btn sm primary" disabled={!text.trim()} onClick={fromText}>Add from sentence</button>
      </div>
      {msg && <div className="small muted">{msg}</div>}
      <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
        <input className="input sm" style={{ width: 110 }} placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Seg value={f.side} options={[{ value: "up", label: "Up" }, { value: "down", label: "Down" }]} onChange={(side) => setF({ ...f, side })} />
        <input className="input sm mono" style={{ width: 260 }} placeholder="Condition (formula), empty = from now" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })} />
        <select className="input sm" value={f.targetKind} onChange={(e) => setF({ ...f, targetKind: e.target.value })}><option value="price">Target price</option><option value="pct">Target %</option><option value="atr">Target x ATR</option></select>
        <input className="input sm" style={{ width: 70 }} placeholder="(none)" value={f.targetValue} onChange={(e) => setF({ ...f, targetValue: e.target.value })} />
        <select className="input sm" value={f.method} disabled={f.targetValue !== ""} title="Used when there is no target" onChange={(e) => setF({ ...f, method: e.target.value })}>{METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
        {["atr", "pct", "slope"].includes(f.method) && f.targetValue === "" && <input className="input sm" style={{ width: 54 }} placeholder={f.method === "atr" ? "2" : f.method === "pct" ? "5" : "0.25"} value={f.methodValue} onChange={(e) => setF({ ...f, methodValue: e.target.value })} />}
        <label className="muted">candles <input className="input sm" style={{ width: 48 }} value={f.horizon} onChange={(e) => setF({ ...f, horizon: e.target.value })} /></label>
        <input className="input sm" style={{ width: 90 }} placeholder="Invalidation" value={f.invalidate} onChange={(e) => setF({ ...f, invalidate: e.target.value })} />
        <select className="input sm" value={f.onInvalid} onChange={(e) => setF({ ...f, onInvalid: e.target.value })} title="When the condition fails"><option value="mark">Invalid: mark red</option><option value="remove">Invalid: remove</option></select>
        <button className="btn sm primary" disabled={!!err} onClick={fromForm}>Add projection</button>
      </div>
      {err && <div className="note warn small">{err}</div>}
      {shareId && list.length > 0 && <div><ShareButton sourceKey="projections" item={shareId} title={shareTitle || "Chart projections"} label="Share these projections" /></div>}
      {list.map((p) => { const r = res.get(p.id); return (
        <div key={p.id} className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
          <Check checked={!p.hidden} onChange={(on) => setList(list.map((x) => (x.id === p.id ? { ...x, hidden: !on } : x)))}><b>{p.name}</b></Check>
          {r && <Badge kind={r.status === "reached" ? "g" : r.status === "invalidated" ? "r" : r.status === "active" ? "b" : ""}>{r.status}</Badge>}
          <span className="muted">{r?.statusText}{r?.methodNote ? ` · method: ${r.methodNote}` : ""}{r?.stats ? ` · best ${pct(r.stats.best)}, worst ${pct(r.stats.worst)}` : ""}</span>
          {onAlert && r?.target && <button className="btn sm" title="Alert when the close reaches the projected target" onClick={() => onAlert({ type: "projection", name: p.name }, [{ price: r.target, label: `projection target (${p.name})` }])}>Alert at target</button>}
          <button className="btn sm" onClick={() => csv(p)}>CSV</button>
          <button className="btn sm ghost" onClick={() => setList(list.filter((x) => x.id !== p.id))}>✕</button>
        </div>); })}
      <div className="small muted">Recomputed from the candles every time they change (new data, another timeframe), so a triggered, reached or failed projection updates itself. Solid = candles already passed, dashed = still ahead.</div>
    </div>
  );
}

/** Replay controls and practice orders on the replayed candles. */
export function ReplayPanel({ replay, setReplay, fullBars, sec }) {
  const [startDate, setStartDate] = useState("");
  const n = fullBars.time.length;
  const start = () => {
    const i = startDate ? Math.max(30, indexAt(fullBars.time, startDate)) : Math.max(30, n - 250);
    setReplay({ idx: Math.min(n - 1, i), playing: false, speed: 1, trades: [] });
  };
  if (!replay) return (
    <div className="row small" style={{ gap: 6 }}>
      <span>Replay from</span><input type="date" className="input sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
      <button className="btn sm primary" onClick={start}>Start replay</button>
      <span className="muted">The chart hides every candle after the replay point; studies, drawings and projections recompute as it moves. Practice orders fill at the replayed close.</span>
    </div>
  );
  const px = fullBars.close[replay.idx], date = fullBars.time[replay.idx];
  const trades = replay.trades || [];
  const st = paperStats(trades.map((t) => ({ id: "r", side: t.side, qty: t.qty, price: t.price, date: t.date })));
  const pos = st.open[0]?.qty || 0;
  const order = (side) => setReplay({ ...replay, trades: [...trades, { side, qty: 1, price: px, date }] });
  const flat = () => pos && setReplay({ ...replay, trades: [...trades, { side: pos > 0 ? "sell" : "buy", qty: Math.abs(pos), price: px, date }] });
  const openPnl = pos ? (px - st.open[0].avg) * pos : 0;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
        <b className="mono">{date}</b><span className="mono">close {px.toFixed(2)}</span>
        <button className="btn sm" onClick={() => setReplay({ ...replay, idx: Math.max(30, replay.idx - 1), playing: false })}>◀ Step</button>
        <button className="btn sm primary" onClick={() => setReplay({ ...replay, playing: !replay.playing })}>{replay.playing ? "Pause" : "Play"}</button>
        <button className="btn sm" onClick={() => setReplay({ ...replay, idx: Math.min(n - 1, replay.idx + 1), playing: false })}>Step ▶</button>
        <Seg value={replay.speed} options={[1, 2, 5, 10].map((x) => ({ value: x, label: `${x}x` }))} onChange={(speed) => setReplay({ ...replay, speed })} />
        <span className="sep" />
        <button className="btn sm" style={{ color: "#16a34a" }} onClick={() => order("buy")}>Buy 1</button>
        <button className="btn sm" style={{ color: "#dc2626" }} onClick={() => order("sell")}>Sell 1</button>
        <button className="btn sm" disabled={!pos} onClick={flat}>Close position</button>
        <span>Position {pos} · open {openPnl.toFixed(2)} · realised {st.realised.toFixed(2)}</span>
        <button className="btn sm ghost" onClick={() => setReplay(null)}>Exit replay</button>
      </div>
      {st.n > 0 && <div className="small muted">{st.n} closed trade{st.n > 1 ? "s" : ""} on {sec.symbol}: win rate {Math.round(st.winRate * 100)}%, average win {st.avgWin.toFixed(2)}, average loss {st.avgLoss.toFixed(2)}, expectancy {st.expectancy.toFixed(2)} per trade, deepest drop {st.maxDrawdown.toFixed(2)}.</div>}
    </div>
  );
}

/** Day-of-week / month-of-year statistics; the overlay toggle draws the average year on the chart. */
export function SeasonalityPanel({ daily, overlay, setOverlay }) {
  const s = useMemo(() => (daily ? seasonality(daily.time, daily.close) : null), [daily]);
  if (!s) return null;
  const cell = (x) => <span className={x.avg > 0 ? "pos" : x.avg < 0 ? "neg" : ""}>{pct(x.avg)}</span>;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <Check checked={overlay} onChange={setOverlay}>Show the average year on the chart ({s.years} full year{s.years === 1 ? "" : "s"} of history)</Check>
      <div className="grid" style={{ gridTemplateColumns: "1fr 2fr", gap: 10 }}>
        <table className="table small"><thead><tr><th>Day</th><th>Avg</th><th>Median</th><th>Up days</th><th>n</th></tr></thead>
          <tbody>{s.dayOfWeek.map((x) => <tr key={x.label}><td>{x.label}</td><td>{cell(x)}</td><td>{pct(x.median)}</td><td>{x.up == null ? "—" : `${Math.round(x.up * 100)}%`}</td><td>{x.n}</td></tr>)}</tbody></table>
        <table className="table small"><thead><tr><th>Month</th><th>Avg</th><th>Median</th><th>Up years</th><th>n</th></tr></thead>
          <tbody>{s.monthOfYear.map((x) => <tr key={x.label}><td>{x.label}</td><td>{cell(x)}</td><td>{pct(x.median)}</td><td>{x.up == null ? "—" : `${Math.round(x.up * 100)}%`}</td><td>{x.n}</td></tr>)}</tbody></table>
      </div>
      <div className="small muted">Close-to-close returns in the instrument's own currency over its stored history. Economic, earnings and central-bank calendars are not in this app's data yet, so event statistics are not shown.</div>
    </div>
  );
}

/** Market profile (TPO) from candles: letters per period, POC, value area, single prints. */
export function TpoView({ bars }) {
  const [block, setBlock] = usePersistent("chartlab.tpoBlock", "M");
  const [count, setCount] = useState(6);
  const H = 520;
  const profs = useMemo(() => {
    const blk = block === "20" ? 20 : block;
    const first = tpoProfiles(bars, { block: blk, rows: 10 }).slice(-count);
    if (!first.length) return [];
    // one price step for every profile: about 11 px per row on this chart
    const lo0 = Math.min(...first.map((p) => p.rows[0].lo)), hi0 = Math.max(...first.map((p) => p.rows.at(-1).hi));
    const tick = (hi0 - lo0) / ((H - 30) / 11) || 1;
    const from = bars.time.indexOf(first[0].from);
    return tpoProfiles(bars, { block: blk, tick, from: Math.max(0, from) }).slice(-count);
  }, [bars, block, count]);
  if (!profs.length) return null;
  const lo = Math.min(...profs.map((p) => p.rows[0].lo)), hi = Math.max(...profs.map((p) => p.rows.at(-1).hi));
  const y = (v) => H - ((v - lo) / (hi - lo || 1)) * (H - 30) - 10;
  const colW = Math.max(150, Math.min(260, 8 + 7 * Math.max(...profs.map((p) => p.periods))));
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="row small" style={{ gap: 6 }}>
        <Seg value={block} options={[{ value: "W", label: "Weekly blocks" }, { value: "M", label: "Monthly blocks" }, { value: "Q", label: "Quarterly blocks" }, { value: "20", label: "20 candles" }]} onChange={setBlock} />
        <Seg value={count} options={[4, 6, 10].map((x) => ({ value: x, label: `${x} profiles` }))} onChange={setCount} />
        <span className="muted">Each letter is one candle of the chart (A = first). End-of-day data has no intraday periods, so a profile spans a block of candles.</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <svg width={profs.length * colW + 60} height={H} style={{ fontFamily: "monospace", fontSize: 9 }}>
          {profs.map((p, k) => {
            const x0 = 10 + k * colW;
            return (
              <g key={p.key}>
                <text x={x0} y={12} fill="var(--muted)" fontSize="10">{p.from} → {p.to}</text>
                {p.vah != null && <rect x={x0} y={y(p.vah)} width={colW - 14} height={Math.max(1, y(p.val) - y(p.vah))} fill="rgba(56,189,248,.10)" />}
                {p.rows.map((r, j) => (
                  <text key={j} x={x0} y={y((r.lo + r.hi) / 2) + 3} fill={p.singles.some((sg) => sg[0] === r.lo) ? "#f59e0b" : "var(--text)"} fontSize="10">{r.letters}</text>
                ))}
                {p.poc != null && <line x1={x0} x2={x0 + colW - 14} y1={y(p.poc)} y2={y(p.poc)} stroke="#f43f5e" strokeWidth="1.5" />}
              </g>
            );
          })}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => { const v = lo + f * (hi - lo); return <text key={f} x={profs.length * colW + 14} y={y(v) + 3} fill="var(--muted)" fontSize="10">{v.toFixed(2)}</text>; })}
        </svg>
      </div>
      <div className="small muted">Red line = point of control (most letters); blue band = value area (70% of letters); orange letters = single prints.</div>
    </div>
  );
}

const VOTE = { 1: ["g", "bullish"], [-1]: ["r", "bearish"], 0: ["", "neutral"] };
/** How many signals agree on the chart's instrument, with every vote and its reason. A count, not a forecast. */
export function ConfluencePanel({ snap }) {
  const tf = snap?.snap?.tf;
  if (!tf) return <div className="small muted">No stored calculation for this instrument yet.</div>;
  const x = confluenceAcross(tf);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8 }}><b>{x.text}</b><Badge kind={x.aligned ? (x.D.lean === "bullish" ? "g" : "r") : ""}>{x.aligned ? "daily and weekly aligned" : "not aligned"}</Badge></div>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 10 }}>
        {["D", "W"].map((k) => { const c = x[k]; return (
          <div key={k} className="card tight" style={{ padding: 8 }}>
            <div className="row" style={{ gap: 6 }}><b>{k === "D" ? "Daily" : "Weekly"}</b>{c ? <><Badge kind={c.lean === "bullish" ? "g" : c.lean === "bearish" ? "r" : ""}>{c.lean}{c.strength ? ` · ${c.strength}` : ""}</Badge>
              <span className="muted small">{c.bull} bullish · {c.bear} bearish · {c.neutral} neutral of {c.counted} readable</span></> : <span className="muted small">not enough candles</span>}</div>
            {c && <table className="small"><tbody>{c.items.map((i) => <tr key={i.key}><td>{i.label}</td><td><Badge kind={VOTE[i.vote][0]}>{VOTE[i.vote][1]}</Badge></td><td className="muted">{i.why}</td></tr>)}</tbody></table>}
          </div>); })}
      </div>
      <div className="small muted">Each signal is read from the stored calculation for that timeframe and votes +1, -1 or 0; a signal that cannot be read is left out. This is a count of agreement, not a forecast, a rating or a recommendation.</div>
    </div>
  );
}

const EVENT_KINDS = [["results", "Results / earnings", "#38bdf8"], ["dividend", "Dividend / ex-date", "#22c55e"], ["policy", "Central bank / policy", "#f59e0b"], ["macro", "Economic data", "#a78bfa"], ["corp", "Corporate action / AGM", "#f472b6"], ["other", "Other", "#9ca3af"]];
export const eventColor = (k) => (EVENT_KINDS.find((x) => x[0] === k) || EVENT_KINDS[5])[2];
/** Events you enter yourself (no calendar feed is connected); shown as dots on this instrument's charts. */
export function EventsPanel({ list, setList }) {
  const [f, setF] = useState({ date: "", label: "", kind: "results", all: false });
  const add = () => { if (!f.date || !f.label.trim()) return; setList([...list, { id: uid(), date: f.date, label: f.label.trim(), kind: f.kind, all: f.all }].sort((a, b) => (a.date < b.date ? -1 : 1))); setF({ ...f, label: "" }); };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="small muted">No earnings, central-bank or economic calendar is connected, so nothing here is fetched. Add the dates you care about; they show as dots on this chart (and on every chart if you tick "all instruments"). Upcoming ones are listed first.</div>
      <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
        <input type="date" className="input sm" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        <select className="input sm" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{EVENT_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input className="input sm" style={{ width: 260 }} placeholder="e.g. Q2 results · RBI policy · ex-dividend 12" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} onKeyDown={(e) => e.key === "Enter" && add()} />
        <Check checked={f.all} onChange={(all) => setF({ ...f, all })}>all instruments</Check>
        <button className="btn sm primary" disabled={!f.date || !f.label.trim()} onClick={add}>Add event</button>
      </div>
      {list.length === 0 ? <div className="small muted">No events yet.</div> : list.map((e) => (
        <div key={e.id} className="row small" style={{ gap: 6 }}>
          <span style={{ width: 9, height: 9, borderRadius: 9, background: eventColor(e.kind), display: "inline-block" }} />
          <span className="mono">{e.date}</span><b>{e.label}</b>{e.all && <Badge>all instruments</Badge>}
          <button className="btn sm ghost" onClick={() => setList(list.filter((x) => x.id !== e.id))}>✕</button>
        </div>))}
    </div>
  );
}
