// The owner's indicator list (2026-12-04) as a page: every indicator, what it measures, its priority from the
// document, and where it lives here (Chart lab study, built-in switch, screen fields, pages). Data: engine/indicatorCatalog.js.
// Readings are counts and states to look at and screen on; none of them is a score.
import { useMemo, useState } from "react";
import { PageHead, Badge } from "../components/ui.jsx";
import { href } from "../lib/router.js";
import { AREAS, CATALOG_INTRO, LIST_PRESETS } from "../../engine/indicatorCatalog.js";
import { STUDIES } from "../../engine/studies.js";
import { EXTRA, DEFAULTS, TIERS } from "../../engine/indicatorCatalog2.js";
import { positionSize, riskReward, atrStop, kelly, expectancy, recoveryGain } from "../../engine/riskTools.js";
import { FIELD } from "../../engine/fields.js";

const PRI = { Essential: "g", High: "b", Medium: "", Low: "" };
const PAGE_NAME = { chart: "Chart Lab", backtest: "Backtest & Patterns", breadth: "Market Breadth", screener: "Create Your Own Screener", scanners: "Pre-Built Screens", workspace: "Workspace", tiles: "Multi-Tile", alerts: "Alerts", rotation: "Sector Rotation (RRG)", rs: "Relative Strength", glocom: "GLOCOM / LOCOM" };

const f2 = (x) => (x == null || !Number.isFinite(x) ? "-" : Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(2));
function RiskTools() {
  const [v, setV] = useState({ capital: 1000000, riskPct: 1, entry: 100, stop: 95, target: 115, atr: 2, mult: 2, winRate: 50, payoff: 2, loss: 20 });
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value === "" ? "" : +e.target.value }));
  const box = (k, label) => <label className="small">{label}<input className="input sm" type="number" value={v[k]} onChange={set(k)} style={{ width: 110, display: "block" }} /></label>;
  const ps = positionSize(v), rr = riskReward(v), st = atrStop({ entry: v.entry, atr: v.atr, mult: v.mult }), k = kelly({ winRate: v.winRate / 100, payoff: v.payoff }), ex = expectancy({ winRate: v.winRate / 100, payoff: v.payoff });
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <b>Risk calculators</b>
      <div className="muted small">Arithmetic on the numbers you type. Nothing here is a recommendation.</div>
      <div className="row wrap" style={{ gap: 10 }}>{box("capital", "Capital")}{box("riskPct", "Risk per trade %")}{box("entry", "Entry")}{box("stop", "Stop")}{box("target", "Target")}{box("atr", "ATR")}{box("mult", "ATR multiple")}{box("winRate", "Win rate %")}{box("payoff", "Payoff (win / loss)")}{box("loss", "Loss to recover %")}</div>
      <div className="row wrap" style={{ gap: 18 }}>
        <div><b>Position size</b><div className="small">{ps ? `${ps.shares} shares, value ${f2(ps.positionValue)} (${f2(ps.pctOfCapital)}% of capital), money at risk ${f2(ps.riskAmount)}` : "needs capital, risk %, entry and a different stop"}</div></div>
        <div><b>Reward : risk</b><div className="small">{rr ? `${f2(rr.ratio)} : 1 (${rr.side}); breaks even at a ${f2(rr.breakEvenWinRate * 100)}% win rate` : "-"}</div></div>
        <div><b>ATR stop</b><div className="small">{st ? `long stop ${f2(st.stop)} (${f2(st.distancePct)}% away)` : "-"}</div></div>
        <div><b>Kelly / expectancy</b><div className="small">{k ? `full ${f2(k.full * 100)}%, half ${f2(k.half * 100)}% ${k.edge ? "" : "(no edge on these inputs)"}; expectancy ${f2(ex)} per unit risked` : "-"}</div></div>
        <div><b>Recovery</b><div className="small">{f2(recoveryGain(v.loss))}% gain needed after a {v.loss}% loss</div></div>
      </div>
    </div>
  );
}

function ExtraList() {
  const [tier, setTier] = useState("");
  const keys = Object.fromEntries(STUDIES.map((x) => [x.key, x.label]));
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div><b>Second list: moving averages, volume, volatility, structure and tools</b> <span className="muted small">Level = Basic, Advanced or Professional</span></div>
      <div className="row wrap" style={{ gap: 8 }}>{["", ...TIERS].map((t) => <button key={t || "all"} className={`btn sm ${tier === t ? "" : "ghost"}`} onClick={() => setTier(t)}>{t || "All levels"}</button>)}</div>
      {EXTRA.map((a) => { const items = a.items.filter((i) => !tier || i.tier === tier); return items.length ? (
        <div key={a.area}><b className="small">{a.area}</b>
          <table className="tbl"><thead><tr><th>Indicator</th><th>What it measures</th><th>Level</th><th>Where</th></tr></thead>
            <tbody>{items.map((i) => <tr key={i.name}><td><b>{i.name}</b></td><td>{i.measures}</td><td><Badge kind={i.tier === "Basic" ? "g" : i.tier === "Advanced" ? "b" : ""}>{i.tier}</Badge></td>
              <td className="small">{i.study ? <span>Chart lab study: {keys[i.study] || i.study}</span> : null}{i.builtin ? <span className="muted"> {i.builtin}</span> : null}{(i.pages || []).map((p) => <a key={p} href={href(p)} style={{ marginLeft: 8 }}>{PAGE_NAME[p] || p}</a>)}{i.note ? <span className="muted"> {i.note}</span> : null}</td></tr>)}</tbody></table>
        </div>) : null; })}
      <div><b className="small">Default settings</b><div className="row wrap" style={{ gap: 6, marginTop: 4 }}>{DEFAULTS.map(([n, d]) => <span key={n} className="chip"><b>{n}</b> {d}</span>)}</div></div>
    </div>
  );
}

export default function IndicatorLibrary() {
  const [q, setQ] = useState("");
  const [pri, setPri] = useState("");
  const studyName = useMemo(() => Object.fromEntries(STUDIES.map((s) => [s.key, s.name])), []);
  const areas = AREAS.map((a) => ({
    ...a,
    items: a.items.filter((i) => (!pri || i.priority === pri) && (!q || `${i.name} ${i.measures}`.toLowerCase().includes(q.toLowerCase()))),
  })).filter((a) => a.items.length);
  const total = AREAS.reduce((n, a) => n + a.items.length, 0);

  return (
    <div className="stack">
      <PageHead title="Indicator library" sub={`${total} indicators from the first list plus the second list's extras, and where each one is in XRayDar`} />
      <div className="note">{CATALOG_INTRO.map((t) => <div key={t}>{t}</div>)}
        <div className="muted small">Chart lab: open a chart, then Indicators, and pick the study. Screen fields fill after the nightly engine run; the "vs country" ones use the stock's own market index.</div></div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input" placeholder="Search indicators" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
        {["", "Essential", "High", "Medium", "Low"].map((p) => <button key={p || "all"} className={`btn sm ${pri === p ? "" : "ghost"}`} onClick={() => setPri(p)}>{p || "All"}</button>)}
      </div>
      {areas.map((a) => (
        <div key={a.key} className="card stack" style={{ gap: 6 }}>
          <div><b>{a.title}</b> <span className="muted small">{a.about}</span></div>
          <table className="tbl"><thead><tr><th>Indicator</th><th>What it measures</th><th>Priority</th><th>Chart lab</th><th>Screen on</th><th>Also on</th></tr></thead>
            <tbody>{a.items.map((i) => (
              <tr key={i.name}>
                <td><b>{i.name}</b></td>
                <td>{i.measures}</td>
                <td><Badge kind={PRI[i.priority]}>{i.priority}</Badge></td>
                <td className="small">{i.study ? <span>Study: {studyName[i.study] || i.study}</span> : null}{i.study && i.builtin ? <br /> : null}{i.builtin ? <span className="muted">{i.builtin}</span> : null}</td>
                <td className="small">{i.fields.length ? i.fields.map((f) => <span key={f} className="chip" title={f}>{FIELD[f]?.label || f}</span>) : <span className="muted">chart only</span>}</td>
                <td className="small">{(i.pages || []).map((p) => <a key={p} href={href(p)} style={{ marginRight: 8 }}>{PAGE_NAME[p] || p.replace("screens/", "")}</a>)}</td>
              </tr>
            ))}</tbody></table>
        </div>
      ))}
      <ExtraList />
      <RiskTools />
      <div className="card stack" style={{ gap: 6 }}>
        <b>Ready screens from this list</b>
        <div className="row wrap" style={{ gap: 6 }}>{LIST_PRESETS.map((p) => <a key={p.name} className="chip" href={href("screener", { preset: p.name })}>{p.name}</a>)}</div>
      </div>
    </div>
  );
}
