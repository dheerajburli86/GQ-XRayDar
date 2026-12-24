// Custom screening workflow builder: any combination of fields, timeframes,
// geography and fundamentals, saved and reusable. Also runs natural-language
// queries from the command bar (?q=...) and shows exactly how they were read.
import { useEffect, useMemo, useState } from "react";
import { isGlocomRestricted, glocomHidden } from "../lib/audience.js";
import { useData } from "../data/store.jsx";
import { PageHead, Select, Badge, Seg } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { ScopeFilter, ScopeNote, applyScope, idColumns, fieldColumn } from "../components/pickers.jsx";
import { FIELDS, FIELD, FIELD_GROUPS, OPS, testCondition } from "../../engine/fields.js";
import { parseCommand } from "../../engine/nl.js";
import { usePersistent, uid } from "../lib/storage.js";
import { navigate, href } from "../lib/router.js";
import { ShareButton } from "../components/Share.jsx";
import { LIST_PRESETS } from "../../engine/indicatorCatalog.js";
import { MORE_SCANS, packScreen, unpackScreen } from "../../engine/scanMore.js";
import { WhyThese } from "../components/PeerTags.jsx";
import { ScreenTracker } from "../components/ScreenTracker.jsx";
import { ForwardProof } from "../components/ForwardProof.jsx";
import { ScanLibrary } from "../components/ScanLibrary.jsx";
import { SCREEN_CATEGORIES, categoryOf, fieldsIn } from "../lib/screenerCategories.js";
import { INR_UNITS } from "../../engine/format.js";
import { Ic } from "../components/Ic.jsx";

/** "+ Valuation", "+ Growth", ... (TradingView-style): pick a category, then a criterion inside it. */
function AddCriterion({ onAdd }) {
  const [open, setOpen] = useState(null);
  const groups = open ? fieldsIn(open) : null;
  return (
    <div className="add-crit">
      <span className="small muted">Add a criterion:</span>
      {SCREEN_CATEGORIES.map(([name, kind]) => <button key={name} className={`btn sm crit-cat ${kind} ${open === name ? "on" : ""}`} onClick={() => setOpen(open === name ? null : name)}>+ {catLabel(name)}</button>)}
      {groups && (
        <select autoFocus className={`crit-pick ${categoryOf([...groups.values()][0]?.[0]?.key).kind}`} value="" onChange={(e) => { const f = FIELD[e.target.value]; if (!f) return; onAdd({ field: f.key, op: OPS[f.type][0], value: f.values?.[0] ?? "" }); setOpen(null); }}>
          <option value="">{catLabel(open)}: choose…</option>
          {[...groups].map(([g, fs]) => <optgroup key={g} label={g}>{fs.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</optgroup>)}
        </select>)}
      <span className="small muted crit-legend"><span className="crit-sw fa" /> fundamental <span className="crit-sw ta" /> technical</span>
    </div>
  );
}

/** "Relative strength & GLOCOM" reads "Relative strength" for outside members (GLOCOM is in-house only). */
const catLabel = (n) => (glocomHidden() ? n.replace(" & GLOCOM", "") : n);
export const PRESETS = [
  { name: "New 52-week highs on volume", conditions: [{ field: "atHigh52", op: "is true" }, { field: "volRatio", op: ">=", value: 1.5 }] },
  { name: "All-time high breaks", conditions: [{ field: "athBreak", op: "is true" }] },
  { name: "52-week lows", conditions: [{ field: "atLow52", op: "is true" }] },
  { name: "Weekly MMA compression", conditions: [{ field: "compressionW", op: "is true" }] },
  { name: "Post-consolidation MMA break (W)", conditions: [{ field: "postConsBreakW", op: "is true" }] },
  { name: "Bullish weekly alignment, daily just turned", conditions: [{ field: "mmaBullW", op: "is true" }, { field: "mmaNewBullD", op: "is true" }] },
  { name: "Volume-supported breakouts", conditions: [{ field: "breakoutVolume", op: "is true" }] },
  { name: "High delivery day (India)", conditions: [{ field: "delivHigh", op: "is true" }] },
  { name: "High delivery on a rising price (India)", conditions: [{ field: "delivHigh", op: "is true" }, { field: "ret1D", op: ">", value: 1 }] },
  { name: "High delivery on a falling price (India)", conditions: [{ field: "delivHigh", op: "is true" }, { field: "ret1D", op: "<", value: -1 }] },
  { name: "Mostly delivered, near a 52-week high (India)", conditions: [{ field: "delivPct", op: ">=", value: 60 }, { field: "pctFromHigh52", op: ">=", value: -5 }] },
  { name: "Delivered shares 3x the usual (India)", conditions: [{ field: "delivX", op: ">=", value: 3 }] },
  { name: "Strong latest result (India)", conditions: [{ field: "resSalesYoY", op: ">=", value: 10 }, { field: "resProfitYoY", op: ">=", value: 15 }, { field: "resDays", op: "<=", value: 100 }] },
  { name: "Promoters bought in the year, nothing pledged (India)", conditions: [{ field: "promoterChgY", op: ">=", value: 1 }, { field: "pledgePct", op: "<=", value: 0 }] },
  { name: "High promoter pledge (India)", conditions: [{ field: "pledgePct", op: ">=", value: 25 }] },
  { name: "Piotroski 8 or 9", conditions: [{ field: "piotroski", op: ">=", value: 8 }] },
  { name: "Altman distress zone", conditions: [{ field: "altmanZ", op: "<", value: 1.81 }] },
  { name: "Accumulation with rising RSC", conditions: [{ field: "accumulation", op: "is true" }, { field: "rscRising_country_W", op: "is true" }] },
  { name: "Rally on falling volume (caution)", conditions: [{ field: "pvDivergence", op: "is", value: "rally_on_falling_volume" }] },
  { name: "Oversold in a long-term uptrend", conditions: [{ field: "rsiD", op: "<", value: 35 }, { field: "above200", op: "is true" }] },  // a full weekly MMA bull alignment and a daily RSI < 35 almost never coexist (1 stock in 30,000 on 2026-12-03)
  { name: "Strong multi-indicator agreement", conditions: [{ field: "agreement", op: "is", value: "strong_bull" }] },
  { name: "Indicator conflict", conditions: [{ field: "agreement", op: "is", value: "conflict" }] },
  { name: "Trend reversal up (weekly)", conditions: [{ field: "reversalUpW", op: "is true" }] },
  { name: "Golden cross (last 3 days)", conditions: [{ field: "goldenCross", op: "is", value: "bull" }] },
  { name: "Improving fundamentals + breakout", conditions: [{ field: "fundImproving", op: "is true" }, { field: "breakoutW", op: "is true" }] },
  { name: "Growth at a reasonable price", conditions: [{ field: "epsGrowthYoY", op: ">", value: 20 }, { field: "pe", op: "<", value: 25 }, { field: "roe", op: ">", value: 15 }] },
  { name: "Liquid large caps (> $50M/day)", conditions: [{ field: "tradedValueUsd", op: ">", value: 5e7 }] },
  ...MORE_SCANS,
  ...LIST_PRESETS,  // the owner's indicator list (2026-12-04)
];

export default function Screener({ route }) {
  const d = useData();
  const [saved, setSaved] = usePersistent("screens", []);
  const [scope, setScope] = useState({});
  const [conds, setConds] = useState([]);
  const [match, setMatch] = useState("all");
  const [sort, setSort] = useState(null);
  const [limit, setLimit] = useState(null);
  const [understood, setUnderstood] = useState(null);
  const [name, setName] = useState("");
  const [extraCols, setExtraCols] = useState([]);

  useEffect(() => {
    const q = route.query.q;
    if (!q) return;
    const c = parseCommand(q, { securities: d.secs, countries: d.countries });
    setConds(c.conditions); setScope({ ...c.scope }); setSort(c.sort); setLimit(c.limit); setUnderstood(c);
  }, [route.query.q, d.secs, d.countries]);

  useEffect(() => {
    const p = PRESETS.find((x) => x.name === route.query.preset);
    if (p) { setConds(p.conditions); setScope({}); setMatch("all"); setSort(null); setLimit(null); setUnderstood(null); }
  }, [route.query.preset]);

  useEffect(() => { // a screen somebody shared as a link opens here as your own copy
    const s = route.query.c ? unpackScreen(route.query.c) : null;
    if (!s) return;
    setConds(s.conditions.filter((c) => !isGlocomRestricted(c.field))); setScope(s.scope); setMatch(s.match); setName(s.name); setSort(null); setLimit(null); setUnderstood(null);
  }, [route.query.c]);
  const [copied, setCopied] = useState(false);
  const copyLink = async () => { const u = `${window.location.origin}${window.location.pathname}${href("screener", { c: packScreen({ name, match, scope, conditions: conds }) })}`; try { await navigator.clipboard.writeText(u); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { window.prompt("Copy this link", u); } };

  const rows = useMemo(() => {
    let r = applyScope(d.rows, scope);
    if (conds.length) r = r.filter((x) => (match === "any" ? conds.some((c) => testCondition(x, c)) : conds.every((c) => testCondition(x, c))));
    if (sort) { const f = FIELD[sort.field]; r = [...r].sort((a, b) => { const x = f?.get(a), y = f?.get(b); if (x == null) return 1; if (y == null) return -1; return sort.dir === "desc" ? y - x : x - y; }); }
    if (limit) r = r.slice(0, limit);
    return r;
  }, [d.rows, scope, conds, match, sort, limit]);

  const condFields = [...new Set([...conds.map((c) => c.field), ...extraCols])].filter((k) => FIELD[k] && !["country", "sector", "cap"].includes(k));
  // starting columns: identity, the fields in use, a few fundamentals and technicals; every one can be removed, reordered, resized or added from "⚙ Columns"
  const base = ["pe", "roe", "revenueGrowthYoY", "netMargin", "debtToEquity", "ret3M", "score"];
  const columns = [...idColumns(["country", "sector", "cap"]), ...condFields.map((k) => fieldColumn(k)), ...(sort && !condFields.includes(sort.field) && FIELD[sort.field] ? [fieldColumn(sort.field)] : []), ...base.filter((k) => !condFields.includes(k) && FIELD[k]).map((k) => fieldColumn(k))];
  const addable = FIELDS.filter((f) => !["symbol", "name"].includes(f.key) && !isGlocomRestricted(f)).map((f) => ({ key: f.key, label: f.label, group: f.group }));
  const load = (s) => { setConds(s.conditions || []); setScope(s.scope || {}); setMatch(s.match || "all"); setSort(s.sort || null); setLimit(s.limit || null); setUnderstood(null); };

  return (
    <div className="stack">
      <PageHead title="Create Your Own Screener" sub="Build a screen from any combination of technical, relative-strength, volume, fundamental and Weight Watcher fields. Missing data never passes a condition.">
        <Select label="Preset" value="" options={PRESETS.map((p, i) => [p, i]).filter(([p]) => !p.conditions.some((c) => isGlocomRestricted(c.field))).map(([p, i]) => ({ value: String(i), label: p.name }))} onChange={(v) => v != null && load(PRESETS[+v])} allowEmpty="—" />
        <Select label="India market cap in" value={d.settings.inrUnit || "cr"} options={INR_UNITS} onChange={(v) => d.setSetting("inrUnit", v)} />
        <Select label="Saved" value="" options={saved.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => { const s = saved.find((x) => x.id === v); if (s) load(s); }} allowEmpty="—" />
      </PageHead>
      {saved.length > 0 && (
        <div className="row wrap small" style={{ gap: 6 }}><span className="muted">My saved screens:</span>
          {saved.map((s) => <span key={s.id} className="chip"><a style={{ cursor: "pointer" }} onClick={() => load(s)}>{s.name}</a><button className="btn sm ghost" title="Alert me when a new stock starts to match this screen" onClick={() => navigate("alerts", { fromScreen: JSON.stringify({ name: s.name, conditions: s.conditions, match: s.match, scope: s.scope || {} }) })}><Ic n="bell" /></button><ShareButton sourceKey="screens" item={s.id} title={s.name} label="" /><button className="btn sm ghost" title="Delete" onClick={() => confirm(`Delete "${s.name}"?`) && setSaved(saved.filter((x) => x.id !== s.id))}>✕</button></span>)}
        </div>
      )}
      <ScanLibrary scans={PRESETS} onLoad={(cs) => { setConds(cs); setMatch("all"); setUnderstood(null); }} />
      {understood && (
        <div className="note">Read "<b>{understood.raw}</b>" as: {understood.understood.length ? understood.understood.map((u) => <Badge key={u} kind="g">{u}</Badge>) : <i>nothing recognised</i>}
          {understood.intent === "unknown" && <span> — try the <a href="#/assistant">assistant</a>.</span>}</div>
      )}
      <div className="card stack" style={{ gap: 8 }}>
        <ScopeFilter scope={scope} onChange={setScope} show={["region", "classification", "country", "sector", "cap"]} />
        <ScopeNote scope={scope} count={rows.length} onClear={() => setScope({})} />
        <AddCriterion onAdd={(c) => setConds([...conds, c])} />
        {conds.map((c, i) => <ConditionRow key={i} c={c} onChange={(nc) => setConds(conds.map((x, k) => (k === i ? nc : x)))} onRemove={() => setConds(conds.filter((_, k) => k !== i))} />)}
        <div className="row">
          <Seg value={match} options={[{ value: "all", label: "Match all" }, { value: "any", label: "Match any" }]} onChange={setMatch} />
          <Select label="Sort" value={sort?.field || ""} options={FIELDS.filter((f) => ["num", "pct", "money"].includes(f.type) && !isGlocomRestricted(f)).map((f) => ({ value: f.key, label: f.label }))} onChange={(v) => setSort(v ? { field: v, dir: sort?.dir || "desc" } : null)} allowEmpty="—" />
          {sort && <Seg value={sort.dir} options={[{ value: "desc", label: "High→low" }, { value: "asc", label: "Low→high" }]} onChange={(dir) => setSort({ ...sort, dir })} />}
          <label className="lbl-ctl">Limit <input type="number" style={{ width: 70 }} value={limit || ""} onChange={(e) => setLimit(e.target.value ? +e.target.value : null)} /></label>
          <Select label="+ Column" value="" options={FIELDS.filter((f) => !["symbol", "name"].includes(f.key) && !isGlocomRestricted(f)).map((f) => ({ value: f.key, label: `${f.group}: ${f.label}` }))} onChange={(v) => v && setExtraCols([...extraCols, v])} allowEmpty="—" />
          <span className="grow" style={{ flex: 1 }} />
          <input placeholder="Screen name" value={name} onChange={(e) => setName(e.target.value)} style={{ width: 160 }} />
          <button className="btn sm primary" disabled={!name} onClick={() => { setSaved([...saved, { id: uid(), name, conditions: conds, scope, match, sort, limit }]); setName(""); }}>Save screen</button>
          <button className="btn sm" disabled={!conds.length} onClick={copyLink} title="Anyone with XRayDar can open this link, change the screen and save it as their own">{copied ? "Link copied" : "Copy link"}</button>
          <button className="btn sm" onClick={() => navigate("alerts", { fromScreen: JSON.stringify({ name, conditions: conds, match, scope }) })} disabled={!conds.length} title="Send me a message when a new stock starts to match this screen">Alert me on new matches</button>
        </div>
      </div>
      {conds.length > 0 && <ForwardProof conds={conds} match={match} matched={rows} scoped={applyScope(d.rows, scope)} />}
      <WhyThese rows={rows} conds={conds} match={match} />
      <ScreenTracker name={name || saved.find((s) => JSON.stringify(s.conditions) === JSON.stringify(conds))?.name || ""} rows={rows} asOf={d.info?.asOf} ready={conds.length > 0} />
      <DataTable exportName="screen" tableId="screener" addable={addable} makeColumn={fieldColumn} rows={rows} columns={columns} initialSort={sort ? null : { key: "score", dir: "desc" }} />
    </div>
  );
}

export function ConditionRow({ c, onChange, onRemove }) {
  if (c.kind === "level" || c.kind === "line") {
    // from a drawing on the chart: price above / below a level or a trend line
    return (
      <div className="row">
        <span className="small">Close</span>
        <select value={c.side} onChange={(e) => onChange({ ...c, side: e.target.value })}><option value="above">crosses above</option><option value="below">crosses below</option></select>
        {c.kind === "level" ? <input value={c.price} style={{ width: 110 }} onChange={(e) => onChange({ ...c, price: e.target.value })} title="Price level" />
          : <span className="small mono">line {c.a.time} {(+c.a.price).toFixed(2)} → {c.b.time} {(+c.b.price).toFixed(2)} (extended)</span>}
        {c.label && <span className="small muted">{c.label}</span>}
        <button className="btn sm ghost" onClick={onRemove}>✕</button>
      </div>
    );
  }
  const f = FIELD[c.field];
  const ops = OPS[f?.type || "num"];
  const cat = categoryOf(c.field);
  return (
    <div className={`row cond-row ${cat.kind}`}>
      <span className="cond-cat" title={cat.kind === "fa" ? "Fundamental criterion" : cat.kind === "ta" ? "Technical criterion" : "Classification"}>{cat.name}</span>
      <select value={c.field} onChange={(e) => { const nf = FIELD[e.target.value]; onChange({ field: e.target.value, op: OPS[nf.type][0], value: nf.values?.[0] ?? "" }); }} style={{ maxWidth: 340 }}>
        {SCREEN_CATEGORIES.map(([name]) => <optgroup key={name} label={catLabel(name)}>{[...fieldsIn(name).values()].flat().map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>)}
      </select>
      <select value={c.op} onChange={(e) => onChange({ ...c, op: e.target.value })}>{ops.map((o) => <option key={o}>{o}</option>)}</select>
      {!["is true", "is false", "is set"].includes(c.op) && (f?.values && (c.op === "is" || c.op === "is not")
        ? <select value={c.value} onChange={(e) => onChange({ ...c, value: e.target.value })}>{f.values.map((v) => <option key={v}>{v}</option>)}</select>
        : <input value={c.value ?? ""} onChange={(e) => onChange({ ...c, value: e.target.value })} style={{ width: 120 }} placeholder={c.op === "in" ? "a,b,c" : "value"} />)}
      {c.op === "between" && <input value={c.value2 ?? ""} onChange={(e) => onChange({ ...c, value2: e.target.value })} style={{ width: 90 }} placeholder="and" />}
      <button className="btn sm ghost" onClick={onRemove}>✕</button>
    </div>
  );
}
