// Derivatives & confluence screener: preset scans, custom conditions, a
// plain-English query box, saved scans with "new since last look" alerts, and
// the technical + derivatives confluence view.
import { useMemo, useState } from "react";
import { PageHead, Seg, Badge, Tabs } from "../../components/ui.jsx";
import { DataTable } from "../../components/DataTable.jsx";
import { href } from "../../lib/router.js";
import { usePersistent, uid } from "../../lib/storage.js";
import { useDerivRows, DerivGate, DataNote, fp, fn, pc, BUILD_BADGE } from "./common.jsx";
import { DERIV_FIELDS, DERIV_FIELD, DERIV_GROUPS, DERIV_PRESETS, matches, parseDerivQuery } from "../../../engine/deriv/screen.js";
import { getDerivApi } from "../../data/derivApi.js";
import { useAsync } from "../../lib/useAsync.js";
import { Select, Loading, Empty } from "../../components/ui.jsx";
import { enrichChain } from "../../../engine/deriv/chain.js";
import { strikeRows, runStrikeScan, STRIKE_SCANS } from "../../../engine/deriv/strikeScan.js";
import { BUILDUP } from "../../../engine/deriv/positioning.js";

const UNSIGNED = new Set(["oiPercentile", "mwplPct", "atmIv", "ivRank", "ivPct", "rolloverPct", "expMovePct", "buildupConf"]);
const show = (f, v) => (v == null ? "—" : f.type === "pct" ? (UNSIGNED.has(f.key) ? pc(v, 1) : fp(v)) : f.type === "bool" ? (v ? "Yes" : "No") : f.type === "cat" ? (f.labels?.[v] || String(v).replace(/_/g, " ")) : fn(v));

export default function DerivScreener() {
  const { status, rows, loading, error } = useDerivRows();
  const [tab, setTab] = useState("presets");
  return (
    <div className="stack deriv-page">
      <PageHead title="Derivatives & confluence screener" sub="Scan every F&O underlying on positioning, volatility, futures and options data, alone or together with the technical signals." />
      <DerivGate status={status} loading={loading} error={error}>
        <DataNote status={status} />
        <Tabs value={tab} onChange={setTab} tabs={[{ value: "presets", label: "Preset scans" }, { value: "strike", label: "Scans by strike" }, { value: "custom", label: "Build a scan" }, { value: "saved", label: "Saved scans & alerts" }, { value: "conf", label: "Confluence & conflicts" }]} />
        {tab === "presets" && <Presets rows={rows} />}
        {tab === "strike" && <Strikes />}
        {tab === "custom" && <Custom rows={rows} />}
        {tab === "saved" && <Saved rows={rows} date={status?.latest} />}
        {tab === "conf" && <Confluence rows={rows} />}
      </DerivGate>
    </div>
  );
}

function Results({ rows, conds, rank, asc, name }) {
  const out = useMemo(() => {
    const m = (rows || []).filter((r) => matches(r, conds));
    const f = DERIV_FIELD[rank];
    return f ? m.sort((a, b) => ((f.value(b) ?? -Infinity) - (f.value(a) ?? -Infinity)) * (asc ? -1 : 1)) : m;
  }, [rows, conds, rank, asc]);
  const extra = [...new Set([rank, ...conds.map((c) => c.field)])].filter((k) => DERIV_FIELD[k] && !["buildup", "kind"].includes(k)).slice(0, 5);
  return (
    <DataTable rows={out} exportName={name || "deriv-scan"} pageSize={40} columns={[
      { key: "u", label: "Underlying", value: (r) => r.und, render: (r) => <a href={href("dchain", { und: r.und })}>{r.und}</a> },
      { key: "sec", label: "Sector", value: (r) => r.sec?.sector || (r.kind === "index" ? "Index" : "—") },
      { key: "b", label: "Price and OI", value: (r) => r.s.buildup, render: (r) => <Badge kind={BUILD_BADGE[r.s.buildup]}>{BUILDUP[r.s.buildup]?.label}</Badge> },
      ...extra.map((k) => ({ key: k, label: DERIV_FIELD[k].label, num: DERIV_FIELD[k].type !== "cat", value: (r) => DERIV_FIELD[k].value(r), render: (r) => show(DERIV_FIELD[k], DERIV_FIELD[k].value(r)) })),
      { key: "cf", label: "Confluence", num: true, value: (r) => r.conf?.score, render: (r) => r.conf?.score ?? "—" },
    ]} />
  );
}

function Presets({ rows }) {
  const groups = [...new Set(DERIV_PRESETS.map((p) => p.group))];
  const [g, setG] = useState(groups[0]);
  const [name, setName] = useState(DERIV_PRESETS[0].name);
  const p = DERIV_PRESETS.find((x) => x.name === name && x.group === g) || DERIV_PRESETS.find((x) => x.group === g);
  return (
    <div className="card">
      <Seg value={g} onChange={(x) => { setG(x); setName(DERIV_PRESETS.find((q) => q.group === x).name); }} options={groups} />
      <div style={{ marginTop: 8 }}><Seg value={p.name} onChange={setName} options={DERIV_PRESETS.filter((x) => x.group === g).map((x) => x.name)} /></div>
      <p className="small muted">Conditions: {p.conds.map((c) => `${DERIV_FIELD[c.field].label} ${c.op === "true" ? "is yes" : `${c.op} ${typeof c.value === "number" && DERIV_FIELD[c.field].type === "pct" ? fp(c.value, 0) : c.value}`}`).join(" and ")} · ranked by {DERIV_FIELD[p.rank].label}</p>
      <Results rows={rows} conds={p.conds} rank={p.rank} asc={p.asc} name={p.name} />
    </div>
  );
}

const OPS = [">", ">=", "<", "<=", "=", "!=", "true", "false"];
function Custom({ rows }) {
  const [conds, setConds] = useState([{ field: "buildup", op: "=", value: "long_buildup" }]);
  const [rank, setRank] = useState("futOiChgPct");
  const [q, setQ] = useState("");
  const [read, setRead] = useState(null);
  const [, setSaved] = usePersistent("deriv.screens", []);
  const runText = () => { const p = parseDerivQuery(q); setRead(p.read); if (p.conds.length) setConds(p.conds); };
  const set = (i, patch) => setConds(conds.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="card">
      <div className="row wrap" style={{ gap: 8 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && runText()} placeholder='e.g. "stocks with price up, OI up and IV rank below 30"' style={{ flex: 1, minWidth: 320 }} />
        <button className="btn sm" onClick={runText}>Read</button>
      </div>
      {read && <p className="small muted">Read as: {read.length ? read.join(" · ") : "nothing recognised; edit the conditions below"}</p>}
      {conds.map((c, i) => {
        const f = DERIV_FIELD[c.field];
        return (
          <div key={i} className="row" style={{ gap: 6, marginTop: 6 }}>
            <select value={c.field} onChange={(e) => set(i, { field: e.target.value, value: DERIV_FIELD[e.target.value].type === "cat" ? DERIV_FIELD[e.target.value].values?.[0] ?? "" : 0, op: DERIV_FIELD[e.target.value].type === "bool" ? "true" : DERIV_FIELD[e.target.value].type === "cat" ? "=" : ">=" })}>
              {DERIV_GROUPS.map((g) => <optgroup key={g} label={g}>{DERIV_FIELDS.filter((x) => x.group === g).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>)}
            </select>
            <select value={c.op} onChange={(e) => set(i, { op: e.target.value })}>{OPS.filter((o) => (f.type === "bool" ? ["true", "false"].includes(o) : f.type === "cat" ? ["=", "!="].includes(o) : !["true", "false"].includes(o))).map((o) => <option key={o}>{o}</option>)}</select>
            {f.type === "cat" ? <select value={c.value} onChange={(e) => set(i, { value: e.target.value })}>{(f.values || []).map((v) => <option key={v} value={v}>{f.labels?.[v] || v}</option>)}</select>
              : f.type !== "bool" && <input type="number" step="any" value={f.type === "pct" ? +(c.value * 100).toFixed(4) : c.value} onChange={(e) => set(i, { value: f.type === "pct" ? (+e.target.value || 0) / 100 : +e.target.value })} style={{ width: 90 }} />}
            {f.type === "pct" && <span className="small muted">%</span>}
            <a style={{ cursor: "pointer" }} onClick={() => setConds(conds.filter((_, j) => j !== i))}>remove</a>
          </div>
        );
      })}
      <div className="row" style={{ gap: 8, margin: "8px 0" }}>
        <button className="btn sm" onClick={() => setConds([...conds, { field: "ivRank", op: ">=", value: 0.5 }])}>+ Condition</button>
        <label className="lbl-ctl">Rank by<select value={rank} onChange={(e) => setRank(e.target.value)}>{DERIV_FIELDS.filter((f) => f.type !== "cat" && f.type !== "bool").map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label>
        <button className="btn sm primary" onClick={() => { const n = prompt("Name this scan"); if (n) setSaved((s) => [...s, { id: uid(), name: n, conds, rank, seen: [] }]); }}>Save scan</button>
      </div>
      <Results rows={rows} conds={conds} rank={rank} name="custom-deriv-scan" />
    </div>
  );
}

function Saved({ rows, date }) {
  const [saved, setSaved] = usePersistent("deriv.screens", []);
  if (!saved.length) return <div className="empty">No saved scans yet: build one and press “Save scan”.</div>;
  return (
    <div className="stack">
      {saved.map((s) => {
        const hits = (rows || []).filter((r) => matches(r, s.conds));
        const fresh = hits.filter((r) => !(s.seen || []).includes(r.und));
        return (
          <div key={s.id} className="card">
            <div className="row between">
              <div><b>{s.name}</b> <span className="muted small">{hits.length} match{hits.length === 1 ? "" : "es"} on {date}</span> {s.alert && fresh.length > 0 && <Badge kind="g">{fresh.length} new since you last looked</Badge>}</div>
              <div className="row" style={{ gap: 6 }}>
                <label className="chk"><input type="checkbox" checked={!!s.alert} onChange={(e) => setSaved(saved.map((x) => (x.id === s.id ? { ...x, alert: e.target.checked } : x)))} />Alert on new matches</label>
                <button className="btn sm" onClick={() => setSaved(saved.map((x) => (x.id === s.id ? { ...x, seen: hits.map((r) => r.und) } : x)))}>Mark seen</button>
                <button className="btn sm ghost" onClick={() => setSaved(saved.filter((x) => x.id !== s.id))}>Delete</button>
              </div>
            </div>
            {s.alert && fresh.length > 0 && <div className="small">New: {fresh.map((r) => r.und).join(", ")}</div>}
            <Results rows={rows} conds={s.conds} rank={s.rank} name={s.name} />
          </div>
        );
      })}
    </div>
  );
}

function Confluence({ rows }) {
  const [min, setMin] = useState(0);
  const list = (rows || []).filter((r) => r.conf?.n && (r.conf.score ?? 0) >= min && r.s.buildup !== "neutral");
  return (
    <div className="card">
      <Seg value={min} onChange={setMin} options={[{ value: 0, label: "All" }, { value: 60, label: "Score ≥ 60" }, { value: 80, label: "Score ≥ 80" }]} />
      <DataTable rows={list} exportName="confluence" initialSort={{ key: "s", dir: "desc" }} columns={[
        { key: "u", label: "Underlying", value: (r) => r.und, render: (r) => <a href={href("dchain", { und: r.und })}>{r.und}</a> },
        { key: "b", label: "Price and OI", value: (r) => r.s.buildup, render: (r) => <Badge kind={BUILD_BADGE[r.s.buildup]}>{BUILDUP[r.s.buildup]?.label}</Badge> },
        { key: "s", label: "Confluence", num: true, value: (r) => r.conf.score },
        { key: "a", label: "Agree / checks", value: (r) => `${r.conf.agree} / ${r.conf.n}` },
        { key: "e", label: "Agreements", value: (r) => r.conf.items.filter((x) => x.agree).map((x) => `${x.area}: ${x.text}`).join("; ") },
        { key: "c", label: "Conflicts", value: (r) => r.conf.conflicts.join("; "), render: (r) => <span className="neg small">{r.conf.conflicts.join("; ")}</span> },
      ]} />
      <p className="legend-note">Each technical signal (MMA, RSI, RSI of RSI, RSC, Weight Watcher, price patterns) is checked against what futures and options positioning implies. A rising index weight is a relative market-cap change, not evidence of buying.</p>
    </div>
  );
}

/** One row per option contract: which strikes saw the money, the new positions and the big price moves. */
function Strikes() {
  const { data, loading, error } = useAsync(async () => {
    const days = await getDerivApi().allChains(), out = [];
    for (let i = 0; i < days.length; i++) { try { out.push(...strikeRows(enrichChain(days[i]))); } catch { /* a chain without a usable price is left out */ } if (i % 12 === 11) await new Promise((r) => setTimeout(r, 0)); }
    return { rows: out, date: days[0]?.date, n: days.length };
  }, []);
  const [k, setK] = useState("oiadd"), [type, setType] = useState(""), [kind, setKind] = useState("stock"), [und, setUnd] = useState("");
  const hits = useMemo(() => (data ? runStrikeScan(data.rows, k, { type, kind, und }) : []), [data, k, type, kind, und]);
  const unds = useMemo(() => [...new Set((data?.rows || []).map((r) => r.und))].sort(), [data]);
  const adj = useMemo(() => [...new Set((data?.rows || []).filter((r) => r.adjusted).map((r) => r.und))], [data]);
  if (error) return <Empty>The option chains could not be loaded. Please try again.</Empty>;
  if (loading || !data) return <Loading what="option chains" />;
  const s = STRIKE_SCANS.find((x) => x.key === k);
  return (
    <div className="card stack">
      <div className="row wrap" style={{ gap: 6 }}>{STRIKE_SCANS.map((x) => <button key={x.key} className={`btn sm ${x.key === k ? "primary" : ""}`} onClick={() => setK(x.key)}>{x.name}</button>)}</div>
      <div className="row wrap" style={{ gap: 12 }}><Seg value={kind} onChange={setKind} options={[{ value: "stock", label: "Stocks" }, { value: "index", label: "Indices" }, { value: "", label: "Both" }]} /><Seg value={type} onChange={setType} options={[{ value: "", label: "Calls and puts" }, { value: "Call", label: "Calls" }, { value: "Put", label: "Puts" }]} /><Select label="Underlying" value={und} allowEmpty="All" options={unds} onChange={(v) => setUnd(v || "")} /></div>
      <p className="small muted" style={{ margin: 0 }}>{s.why} {adj.length > 0 && `${adj.join(", ")}: all contracts were new that day, as happens after a split or bonus, so no change figures. `}{hits.length.toLocaleString("en-IN")} contracts, session of {data.date}, the two nearest expiries of {data.n} underlyings.</p>
      <DataTable key={k} title={s.name} tableId="strike-scan" exportName={`strike_scan_${k}`} rows={hits.slice(0, 1000)} pageSize={50} columns={[
        { key: "und", label: "Underlying", value: (r) => r.und, render: (r) => <a href={href("dchain", { und: r.und })}>{r.und}</a> }, { key: "x", label: "Expiry", value: (r) => r.expiry }, { key: "k", label: "Strike", num: true, value: (r) => r.strike }, { key: "t", label: "Type", value: (r) => r.type, render: (r) => <Badge>{r.type}</Badge> },
        { key: "d", label: "Away from price", num: true, value: (r) => r.dist, render: (r) => fp(r.dist) }, { key: "p", label: "Premium", num: true, value: (r) => r.px, render: (r) => (r.px == null ? "—" : r.px.toFixed(2)) }, { key: "pc", label: "Premium change", num: true, value: (r) => r.pxChg, render: (r) => (r.pxChg == null ? "—" : fp(r.pxChg)) },
        { key: "oi", label: "Open interest", num: true, value: (r) => r.oi, render: (r) => r.oi.toLocaleString("en-IN") }, { key: "co", label: "OI change", num: true, value: (r) => r.chgOi, render: (r) => (r.chgOi == null ? "—" : r.chgOi.toLocaleString("en-IN")) }, { key: "cp", label: "OI change %", num: true, value: (r) => r.oiChgPct, render: (r) => (r.oiChgPct == null ? "—" : fp(r.oiChgPct)) },
        { key: "v", label: "Contracts traded", num: true, value: (r) => r.vol, render: (r) => r.vol.toLocaleString("en-IN") }, { key: "val", label: "Premium traded (₹ Cr)", num: true, value: (r) => r.value / 1e7, render: (r) => (r.value / 1e7).toFixed(2) }, { key: "iv", label: "Implied volatility", num: true, value: (r) => r.iv, render: (r) => (r.iv == null ? "—" : pc(r.iv, 1)) }]} />
      <div className="small muted">Prices, open interest and volume are the exchange&apos;s end-of-day figures. Implied volatility is a model value. Every open contract has a buyer and a seller, so these lists say where activity was, not who is right.</div>
    </div>
  );
}
