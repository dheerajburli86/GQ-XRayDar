// Trailing stop loss for the Portfolio manager (owner's "Trailing Stop Loss / PMS" note, Dec 2026).
// A portfolio-wide rule plus a rule of its own for any holding, six methods, highest price since purchase or since an
// activation date, a manual override, the stop's history on a chart, an alert when a stop is hit and an audit trail of
// every change. It never places an order: a triggered stop is a suggestion to review the holding.
import { AlertBotsPanel } from "./AlertBots.jsx";
import { useMemo, useState } from "react";
import { Badge, Check, Empty, Select, StockLink } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { TvChart } from "./TvChart.jsx";
import { usePersistent, uid } from "../lib/storage.js";
import { fmtNum } from "../lib/format.js";
import { TSL_METHODS, TSL_DEFAULT, tslConfig, describeTsl, trailingStop, holdingStart, effectiveTsl } from "../../engine/trailingStop.js";
import { localToday } from "../lib/today.js";
import { Ic } from "./Ic.jsx";

const METHOD_OPTS = Object.entries(TSL_METHODS).map(([value, label]) => ({ value, label }));
const pc = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(2)}%`);

/** Stops for every open holding of the portfolio (used by the Holdings column and the Trailing Stops tab). */
export function useTrailingStops(pf, openRows, series) {
  const tsl = pf?.tsl, txs = pf?.txs;
  return useMemo(() => {
    const out = new Map();
    if (!tsl || !series) return out;
    for (const r of openRows) {
      const eff = effectiveTsl(tsl, r.ref);
      if (!eff) continue;
      const bars = series.get(r.ref);
      const startBuy = holdingStart(txs || [], r.ref);
      const start = eff.config.from === "activation" && eff.config.activation ? (eff.config.activation > (startBuy || "") ? eff.config.activation : startBuy) : startBuy;
      if (!bars || !start) { out.set(r.ref, { eff, res: null, start }); continue; }
      const res = trailingStop(bars, { start, entry: eff.config.from === "activation" ? null : r.avgCost, config: eff.config, manual: eff.manual });
      out.set(r.ref, { eff, res, start });
    }
    return out;
  }, [tsl, txs, openRows, series]);
}

/** Holdings-table cell: the stop, the distance to it and a red flag once it is hit. */
export function TslCell({ t }) {
  if (!t?.res) return <span className="muted">—</span>;
  const { res } = t;
  if (res.status === "triggered") return <span title={`Closed at ${fmtNum(res.trigger.price)} on ${res.trigger.date}, at or below the stop ${fmtNum(res.trigger.stop)}`} style={{ color: "var(--neg)" }}>{fmtNum(res.stop)} · hit {res.trigger.date}</span>;
  if (res.stop == null) return <span className="muted" title="Not enough history yet for this method">warming up</span>;
  return <span className="mono" title={describeTsl(t.eff.config)}>{fmtNum(res.stop)} <span className={res.distance != null && res.distance < 0.03 ? "neg" : "muted"}>({pc(res.distance)})</span></span>;
}

function RuleEditor({ value, onChange, compact = false }) {
  const c = { ...TSL_DEFAULT, ...(value || {}) };
  const set = (k, v) => onChange({ ...c, [k]: v });
  const box = (k, label, step = "any", w = 70) => (
    <label className="lbl-ctl small">{label} <input className="input sm" type="number" step={step} value={c[k] ?? ""} onChange={(e) => set(k, e.target.value === "" ? "" : +e.target.value)} style={{ width: w }} /></label>
  );
  return (
    <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
      <Select label="Method" value={c.method} options={METHOD_OPTS} onChange={(v) => set("method", v)} />
      {c.method === "pct" && box("pct", "Trailing %", "0.5")}
      {c.method === "amount" && box("amount", "Amount below the high", "1", 90)}
      {c.method === "atr" && <>{box("atrN", "ATR period", "1")}{box("atrMult", "Multiplier", "0.5")}</>}
      {c.method === "ma" && <><Select label="Average" value={c.maKind} options={[{ value: "ema", label: "EMA" }, { value: "sma", label: "SMA" }]} onChange={(v) => set("maKind", v)} />{box("maN", "Period", "1")}</>}
      {c.method === "supertrend" && <>{box("stN", "ATR period", "1")}{box("stMult", "Multiplier", "0.5")}</>}
      {c.method === "swing" && box("swingN", "Bars each side", "1")}
      {!compact && <>
        <Select label="Monitoring" value={c.basis} options={[{ value: "close", label: "Daily close" }, { value: "intraday", label: "Intraday (daily high / low)" }]} onChange={(v) => set("basis", v)} />
        <Select label="Highest price since" value={c.from} options={[{ value: "purchase", label: "Purchase" }, { value: "activation", label: "Activation date" }]} onChange={(v) => set("from", v)} />
        {c.from === "activation" && <label className="lbl-ctl small">Activation date <input className="input sm" type="date" value={c.activation || ""} onChange={(e) => set("activation", e.target.value || null)} /></label>}
      </>}
    </div>
  );
}

export function TrailingStops({ pf, put, openRows, stops, series }) {
  const tsl = pf.tsl || { enabled: false, default: { ...TSL_DEFAULT }, holdings: {}, log: [] };
  const [rules, setRules] = usePersistent("alerts.rules", null);
  const ruleList = Array.isArray(rules) ? rules : [];
  const alertRule = ruleList.find((r) => r.kind === "tsl" && r.portfolioId === pf.id);
  const [draft, setDraft] = useState(tsl.default || TSL_DEFAULT);
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null); // { ref, mode: "rule" | "manual", config, price, date, note }
  const writeTsl = (next, entry) => {
    const log = [...(tsl.log || []), { at: new Date().toISOString(), ...entry }].slice(-500);
    put({ tsl: { ...tsl, ...next, log } });
  };
  const saveDefault = (enabled) => writeTsl({ enabled, default: tslConfig(draft) }, { ref: null, action: enabled ? (tsl.enabled ? "portfolio rule changed" : "portfolio rule switched on") : "portfolio rule switched off", before: tsl.enabled ? describeTsl(tsl.default) : "off", after: enabled ? describeTsl(draft) : "off" });
  const setHolding = (ref, patch, action, before, after) => writeTsl({ holdings: { ...(tsl.holdings || {}), [ref]: { ...(tsl.holdings?.[ref] || {}), ...patch } } }, { ref, action, before, after });
  const toggleAlert = (on) => {
    if (on && !alertRule) setRules([...ruleList, { id: uid(), kind: "tsl", portfolioId: pf.id, name: `${pf.name}: trailing stop hit`, enabled: true, createdAt: new Date().toISOString() }]);
    if (!on && alertRule) setRules(ruleList.filter((r) => r !== alertRule));
  };
  const labelOf = (r) => r.sec?.symbol || r.label;
  const rows = openRows.map((r) => {
    const t = stops.get(r.ref);
    const own = tsl.holdings?.[r.ref];
    return { ...r, t, own, status: !t ? (own?.enabled === false ? "off" : "no rule") : !t.res ? "no prices" : t.res.status };
  });
  const triggered = rows.filter((r) => r.status === "triggered");
  const selRow = rows.find((r) => r.ref === sel) || rows.find((r) => r.t?.res?.series?.length);
  const chart = useMemo(() => {
    const t = selRow?.t;
    if (!t?.res?.series?.length) return null;
    const s = t.res.series, bars = series?.get(selRow.ref);
    const startIdx = bars ? Math.max(0, bars.time.indexOf(s[0].date) - 20) : 0;
    const px = bars ? bars.time.slice(startIdx).map((time, i) => ({ time, value: bars.close[startIdx + i] })) : s.map((x) => ({ time: x.date, value: x.close }));
    const out = [
      { id: "px", name: `${labelOf(selRow)} close`, type: "line", data: px, options: { color: "#2f86e8", lineWidth: 2 } },
      { id: "stop", name: "Trailing stop", type: "line", data: s.filter((x) => x.stop != null).map((x) => ({ time: x.date, value: x.stop })), options: { color: "#dc2626", lineWidth: 2, lineType: 1 } },
    ];
    return out;
  }, [selRow?.ref, selRow?.t]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="stack">
      <div className="card">
        <h3>Portfolio Trailing Stop Rule</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          A trailing stop follows the price up and never moves down. Set one rule for the whole portfolio here; any holding can have its own rule, be left out, or get a manual stop below.
          The stop is recalculated with every new daily close. Nothing is sold automatically: a hit stop is shown in red and, if you switch the alert on, sent to you.
        </p>
        <RuleEditor value={draft} onChange={setDraft} />
        <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
          {tsl.enabled ? <>
            <button className="btn primary" onClick={() => saveDefault(true)}>Save Rule</button>
            <button className="btn" onClick={() => saveDefault(false)}>Switch Off For The Portfolio</button>
            <span className="small muted">Now: {describeTsl(tsl.default)}</span>
          </> : <button className="btn primary" onClick={() => saveDefault(true)}>Switch On For Every Holding</button>}
          <Check checked={!!alertRule} onChange={toggleAlert}><Ic n="bell" /> Alert me when a stop is hit (Telegram / phone)</Check>
          {alertRule && <AlertBotsPanel only="portfolio" />}
        </div>
      </div>
      {triggered.length > 0 && (
        <div className="note" style={{ borderColor: "var(--neg)" }}>
          <b>Stops hit — review these holdings:</b>
          <ul style={{ margin: "6px 0 0" }}>{triggered.map((r) => <li key={r.ref}><b>{labelOf(r)}</b>: closed at {fmtNum(r.t.res.trigger.price)} on {r.t.res.trigger.date}, at or below the trailing stop {fmtNum(r.t.res.trigger.stop)} ({describeTsl(r.t.eff.config)}). Exit suggested; execution can be worse than the stop on a gap or in thin trading.</li>)}</ul>
        </div>
      )}
      <div className="card">
        <h3>Trailing Stops By Holding</h3>
        {!rows.length ? <Empty>No open holdings.</Empty> : (
          <DataTable exportName={`trailing_stops_${pf.name}`} rows={rows} pageSize={100} initialSort={{ key: "dist", dir: "asc" }} columns={[
            { key: "sym", label: "Holding", value: (r) => labelOf(r), render: (r) => (r.sec ? <span style={{ cursor: "pointer" }} onClick={() => setSel(r.ref)}><StockLink sec={r.sec} /></span> : labelOf(r)) },
            { key: "px", label: "Close Price", num: true, value: (r) => r.price, render: (r) => fmtNum(r.price) },
            { key: "avg", label: "Average Cost", num: true, value: (r) => r.avgCost, render: (r) => fmtNum(r.avgCost) },
            { key: "hi", label: "Highest Since Start", num: true, value: (r) => r.t?.res?.highest, render: (r) => fmtNum(r.t?.res?.highest) },
            { key: "stop", label: "Trailing Stop", num: true, value: (r) => r.t?.res?.stop, render: (r) => <span className="mono">{fmtNum(r.t?.res?.stop)}</span> },
            { key: "dist", label: "Distance To Stop", num: true, value: (r) => (r.status === "triggered" ? -1 : r.t?.res?.distance ?? null), render: (r) => (r.status === "triggered" ? "—" : pc(r.t?.res?.distance)) },
            { key: "lock", label: "Locked-In vs Cost", num: true, title: "How far the stop is above (or below) the average cost: the gain (or loss) the stop protects", value: (r) => (r.t?.res?.stop && r.avgCost ? r.t.res.stop / r.avgCost - 1 : null), render: (r) => pc(r.t?.res?.stop && r.avgCost ? r.t.res.stop / r.avgCost - 1 : null) },
            { key: "rule", label: "Rule", value: (r) => (r.t ? describeTsl(r.t.eff.config) : ""), render: (r) => <span className="small">{r.t ? `${r.t.eff.own ? "Own: " : "Portfolio: "}${describeTsl(r.t.eff.config).split(";")[0]}` : r.status === "off" ? "Left out" : "—"}{r.t?.eff.manual?.length ? " · manual override" : ""}</span> },
            { key: "since", label: "Since", value: (r) => r.t?.start || "", render: (r) => <span className="mono small">{r.t?.start || "—"}</span> },
            { key: "status", label: "Status", value: (r) => r.status, render: (r) => (r.status === "triggered" ? <Badge kind="r">Hit {r.t.res.trigger.date}</Badge> : r.status === "active" ? <Badge kind="g">Active</Badge> : <span className="small muted">{r.status === "none" ? "warming up" : r.status}</span>) },
            { key: "act", label: "", sortable: false, value: () => "", render: (r) => (
              <span className="row" style={{ gap: 4 }}>
                <button className="btn sm ghost" onClick={() => { setSel(r.ref); setEdit({ ref: r.ref, mode: "rule", config: r.own?.config || tsl.default || TSL_DEFAULT }); }}>Own rule</button>
                <button className="btn sm ghost" onClick={() => { setSel(r.ref); setEdit({ ref: r.ref, mode: "manual", price: r.t?.res?.stop ?? "", date: r.priceDate || localToday(), note: "" }); }}>Set stop</button>
                {r.own?.enabled === false ? <button className="btn sm ghost" onClick={() => setHolding(r.ref, { enabled: undefined }, "holding back on the portfolio rule", "left out", "portfolio rule")}>Include</button>
                  : <button className="btn sm ghost" title="No trailing stop for this holding" onClick={() => setHolding(r.ref, { enabled: false }, "holding left out", r.t ? describeTsl(r.t.eff.config) : "—", "left out")}>Leave out</button>}
              </span>) },
          ]} />
        )}
        {edit && (
          <div className="card tight" style={{ marginTop: 8, borderColor: "var(--act, #7c3aed)" }}>
            <b>{edit.mode === "rule" ? "Own rule for" : "Manual stop for"} {labelOf(rows.find((r) => r.ref === edit.ref) || { label: edit.ref })}</b>
            {edit.mode === "rule" ? (
              <>
                <RuleEditor value={edit.config} onChange={(config) => setEdit({ ...edit, config })} />
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  <button className="btn sm primary" onClick={() => { setHolding(edit.ref, { enabled: true, config: tslConfig(edit.config) }, "holding rule set", tsl.holdings?.[edit.ref]?.config ? describeTsl(tsl.holdings[edit.ref].config) : "portfolio rule", describeTsl(edit.config)); setEdit(null); }}>Save Own Rule</button>
                  {tsl.holdings?.[edit.ref]?.config && <button className="btn sm" onClick={() => { setHolding(edit.ref, { enabled: undefined, config: undefined }, "holding rule removed", describeTsl(tsl.holdings[edit.ref].config), "portfolio rule"); setEdit(null); }}>Use The Portfolio Rule</button>}
                  <button className="btn sm ghost" onClick={() => setEdit(null)}>Cancel</button>
                </div>
              </>
            ) : (
              <>
                <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
                  <label className="lbl-ctl small">Stop price <input className="input sm" type="number" step="any" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} style={{ width: 110 }} /></label>
                  <label className="lbl-ctl small">From date <input className="input sm" type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></label>
                  <label className="lbl-ctl small">Reason <input className="input sm" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} style={{ width: 220 }} placeholder="e.g. results due, tighten" /></label>
                </div>
                <div className="small muted" style={{ marginTop: 4 }}>The stop is set to this price on that trading day (it may move down this way); from the next day it trails up again by the rule. A date that is not a trading day applies from the next session in the history.</div>
                <div className="row" style={{ gap: 8, marginTop: 6 }}>
                  <button className="btn sm primary" disabled={!(+edit.price > 0) || !edit.date} onClick={() => {
                    const cur = tsl.holdings?.[edit.ref]?.manual || [];
                    setHolding(edit.ref, { manual: [...cur.filter((m) => m.date !== edit.date), { date: edit.date, price: +edit.price, note: edit.note || "", at: new Date().toISOString() }] }, "manual stop set", fmtNum(stops.get(edit.ref)?.res?.stop), `${fmtNum(+edit.price)} from ${edit.date}${edit.note ? ` (${edit.note})` : ""}`);
                    setEdit(null);
                  }}>Save Manual Stop</button>
                  {(tsl.holdings?.[edit.ref]?.manual || []).length > 0 && <button className="btn sm" onClick={() => { setHolding(edit.ref, { manual: [] }, "manual stops cleared", `${tsl.holdings[edit.ref].manual.length} override(s)`, "none"); setEdit(null); }}>Clear Manual Stops</button>}
                  <button className="btn sm ghost" onClick={() => setEdit(null)}>Cancel</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
      {chart && (
        <div className="card">
          <h3>Stop History · {labelOf(selRow)}</h3>
          <div className="small muted">{describeTsl(selRow.t.eff.config)}. Click a holding's name above to see another one.</div>
          <TvChart height={300} series={chart} legend rangeKey={`tsl|${selRow.ref}|${chart[1].data.length}`} downloadName={`trailing_stop_${labelOf(selRow)}`} />
        </div>
      )}
      <div className="card">
        <h3>Stop Change Audit Trail</h3>
        {!(tsl.log || []).length ? <Empty>Every change to a rule, a manual stop or a holding left out is recorded here with the time.</Empty> : (
          <DataTable exportName={`trailing_stop_audit_${pf.name}`} rows={[...tsl.log].reverse().map((x, i) => ({ ...x, i }))} pageSize={50} columns={[
            { key: "at", label: "Time", value: (x) => x.at, render: (x) => <span className="mono small">{x.at.slice(0, 19).replace("T", " ")} UTC</span> },
            { key: "ref", label: "Holding", value: (x) => (x.ref ? labelOf(rows.find((r) => r.ref === x.ref) || { label: x.ref }) : "Whole portfolio") },
            { key: "action", label: "Change", value: (x) => x.action },
            { key: "before", label: "Before", value: (x) => x.before || "" },
            { key: "after", label: "After", value: (x) => x.after || "" },
          ]} />
        )}
        <div className="small muted" style={{ marginTop: 6 }}>The stop's daily moves are not listed one by one: they follow from the rule and are drawn in the Stop History chart above.</div>
      </div>
    </div>
  );
}
