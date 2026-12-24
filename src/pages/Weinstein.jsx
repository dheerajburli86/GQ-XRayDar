// Weinstein Stage Analysis & Mansfield Relative Strength (owner's guide, Dec 2026).
// Screen: the guide's ranking protocol (section 8) over a whole market, from the nightly snapshot
// (or, before the first nightly run that carries it, a live scan of the largest stocks in the browser).
// One instrument: the same analysis as the stock page tab. Method: the guide's rules, as implemented.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent } from "../lib/storage.js";
import { navigate, href } from "../lib/router.js";
import { PageHead, Seg, Select, Tabs, Badge, Kpi } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { InstrumentPicker, sizeColumn, watchColumn, symbolColumn, nameColumn, useFieldAdder } from "../components/pickers.jsx";
import { WeinAlerts } from "../components/WeinAlerts.jsx";
import { WeinsteinPanel, StageBadge, RegimeBadge, sectorIndexRef, STAGE_COLOR } from "../components/WeinsteinPanel.jsx";
import { useAsync } from "../lib/useAsync.js";
import { loadInstrument, defaultBenchmark } from "../lib/series.js";
import { FIELD } from "../../engine/fields.js";
import { rowRankCmp } from "../../engine/turnover.js";
import { weinstein, packWeinstein, topDown, WEINSTEIN_DEFAULTS, STAGE_INFO, REGIMES } from "../../engine/weinstein.js";
import { Ic } from "../components/Ic.jsx";

const num = (v) => typeof v === "number" && Number.isFinite(v);
const sgn = (v, d = 2) => (num(v) ? `${v > 0 ? "+" : ""}${v.toFixed(d)}` : "—");
const REG_BY_LABEL = Object.fromEntries(Object.entries(REGIMES).map(([k, v]) => [v.label, k]));
const F = (r, k) => FIELD[k].get(r);

/** The stored nightly reading of a row, in the same shape as packWeinstein. */
function storedWein(r) {
  const st = F(r, "weinStage");
  if (st == null) return null;
  const up = (k) => { const v = F(r, k); return v == null ? null : v ? 1 : -1; };
  return {
    st, reg: REG_BY_LABEL[F(r, "weinRegime")] || null, since: F(r, "weinSince"),
    mrsM: F(r, "weinMrsMarket"), dM: up("weinMrsMarketRising"), mrsS: F(r, "weinMrsSector"),
    mkt: F(r, "weinMarketStage"), sec: F(r, "weinSectorStage"), secM: F(r, "weinSectorMrs"), secD: up("weinSectorMrsRising"),
    s2a: F(r, "weinBreakout2A"), s2b: F(r, "weinPullback2B"), w2a: F(r, "weinWeeksSince2A"), w2b: F(r, "weinWeeksSince2B"),
    slp: F(r, "weinSmaSlope"), fromSma: F(r, "weinPctFromSma"), xUp: F(r, "weinMrsCrossUp"),
  };
}

/** Re-apply the top-down gate with the market condition the person chose. */
function withGate(w, gate) {
  if (!w) return w;
  const t = topDown({ mktStage: w.mkt, secStage: w.sec, secMrs: w.secM, secMrsSlope: w.secD, stage: w.st, mrsM: w.mrsM, mrsMSlope: w.dM, mrsS: w.mrsS, hasSector: w.sec != null }, { ...WEINSTEIN_DEFAULTS, marketGate: gate });
  return { ...w, mOk: t.marketOk, sOk: t.sectorOk, kOk: t.stockOk, ok: t.aligned, score: t.score };
}

const MARKETS = [{ value: "India", label: "India" }, { value: "United States", label: "US" }, { value: "Global", label: "Global (other countries)" }];
const inMarket = (sec, m) => (m === "Global" ? sec.country !== "India" && sec.country !== "United States" : sec.country === m);

export default function Weinstein({ route }) {
  const [tab, setTab] = useState(route.query.tab || "screen");
  return (
    <div className="stack">
      <PageHead title="Weinstein Stage & Mansfield RS" sub="Stan Weinstein's stage analysis on weekly candles (30-week average) with Mansfield relative strength, top-down from the market to the sector to the stock. Read off stored prices: a description of the chart, not a forecast." />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: "screen", label: "Ranking Screen" }, { value: "one", label: "One Instrument" }, { value: "method", label: "Method" }]} />
      {tab === "screen" && <Screen />}
      {tab === "one" && <One initial={route.query.id} />}
      {tab === "method" && <Method />}
    </div>
  );
}

function Screen() {
  const adder = useFieldAdder((r) => r.id);
  const d = useData();
  const [market, setMarket] = usePersistent("wein.screen.market", "India");
  const [gate, setGate] = usePersistent("wein.gate", WEINSTEIN_DEFAULTS.marketGate);
  const [view, setView] = usePersistent("wein.screen.view", "ranked");
  const [within, setWithin] = usePersistent("wein.screen.within", 2);
  const [sector, setSector] = useState(null);
  const [live, setLive] = useState(null);
  const [busy, setBusy] = useState(null);
  const [topN, setTopN] = useState(300);

  const stocks = useMemo(() => d.rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && !r.sec.dormant && inMarket(r.sec, market)), [d.rows, market]);
  const stored = useMemo(() => stocks.map((r) => ({ id: r.id, sec: r.sec, w: storedWein(r) })).filter((x) => x.w), [stocks]);
  const usingLive = !stored.length && live?.market === market;
  const base = usingLive ? live.rows : stored;
  const all = useMemo(() => base.map((x) => ({ ...x, w: withGate(x.w, gate) })), [base, gate]);
  const sectors = useMemo(() => [...new Set(all.map((x) => x.sec.sector).filter(Boolean))].sort(), [all]);

  const trig = (w) => (w.w2a != null && w.w2a <= within) || (w.w2b != null && w.w2b <= within);
  const rows = useMemo(() => {
    let r = all.filter((x) => !sector || x.sec.sector === sector);
    if (view === "ranked") r = r.filter((x) => x.w.ok);
    else if (view === "triggers") r = r.filter((x) => x.w.ok && trig(x.w));
    else if (view !== "all") r = r.filter((x) => x.w.reg === view);
    return r.sort((a, b) => (trig(b.w) - trig(a.w)) || ((b.w.score ?? -1e9) - (a.w.score ?? -1e9)));
  }, [all, sector, view, within]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => { const c = { 1: 0, 2: 0, 3: 0, 4: 0 }; for (const x of all) if (c[x.w.st] != null) c[x.w.st]++; return c; }, [all]);
  const mktStage = all.find((x) => x.w.mkt != null)?.w.mkt ?? null;
  const sectorRows = useMemo(() => {
    const g = new Map();
    for (const x of all) {
      const k = x.sec.sector || "—";
      if (!g.has(k)) g.set(k, { id: k, sector: k, stage: x.w.sec, mrs: x.w.secM, up: x.w.secD, n: 0, s2: 0, lead: 0, aligned: 0 });
      const o = g.get(k); o.n++; if (x.w.st === 2) o.s2++; if (x.w.reg === "leader") o.lead++; if (x.w.ok) o.aligned++;
    }
    return [...g.values()];
  }, [all]);

  const scan = async () => {
    const uni = stocks.slice().sort(rowRankCmp).slice(0, topN);
    const out = [];
    let done = 0;
    const queue = [...uni];
    const worker = async () => {
      while (queue.length) {
        const r = queue.shift();
        try {
          const b = await d.api.bars(r.id);
          const mRef = defaultBenchmark(r.sec), sRef = sectorIndexRef(r.sec, d);
          const [m, s] = await Promise.all([loadInstrument(d.api, mRef, d).catch(() => null), sRef ? loadInstrument(d.api, sRef, d).catch(() => null) : null]);
          const p = b?.time?.length ? packWeinstein(weinstein(b, m ? { time: m.time, close: m.close } : null, s ? { time: s.time, close: s.close } : null)) : null;
          if (p) out.push({ id: r.id, sec: r.sec, w: p });
        } catch { /* one stock missing does not stop the scan */ }
        setBusy(`Reading weekly charts ${++done} / ${uni.length}…`);
      }
    };
    setBusy("Starting…");
    await Promise.all(Array.from({ length: 6 }, worker));
    setLive({ market, rows: out, n: uni.length });
    setBusy(null);
  };

  const trigCell = (w) => {
    const parts = [];
    if (w.s2a) parts.push(<Badge key="a" kind="g">2A now</Badge>); else if (w.w2a != null) parts.push(<span key="a" className="small">2A {w.w2a}w ago </span>);
    if (w.s2b) parts.push(<Badge key="b" kind="b">2B now</Badge>); else if (w.w2b != null) parts.push(<span key="b" className="small">2B {w.w2b}w ago</span>);
    return parts.length ? parts : <span className="muted">—</span>;
  };
  const columns = [
    watchColumn, symbolColumn, nameColumn,
    { key: "sector", label: "Sector", value: (r) => r.sec.sector || "" },
    sizeColumn(),
    { key: "st", label: "Stage", value: (r) => r.w.st, render: (r) => <StageBadge stage={r.w.st} short /> },
    { key: "reg", label: "Regime", value: (r) => REGIMES[r.w.reg]?.label || "", render: (r) => <RegimeBadge reg={r.w.reg} /> },
    { key: "mrsM", label: "Mansfield RS vs market", num: true, value: (r) => r.w.mrsM, render: (r) => <span style={{ color: num(r.w.mrsM) ? (r.w.mrsM >= 0 ? "#16a34a" : "#dc2626") : undefined }}>{sgn(r.w.mrsM)} {r.w.dM > 0 ? "↑" : r.w.dM < 0 ? "↓" : ""}</span> },
    { key: "mrsS", label: "Mansfield RS vs sector", num: true, value: (r) => r.w.mrsS, render: (r) => sgn(r.w.mrsS) },
    { key: "sec", label: "Sector stage", value: (r) => r.w.sec, render: (r) => <StageBadge stage={r.w.sec} short /> },
    { key: "secM", label: "Sector RS vs market", num: true, value: (r) => r.w.secM, render: (r) => <>{sgn(r.w.secM)} {r.w.secD > 0 ? "↑" : r.w.secD < 0 ? "↓" : ""}</> },
    { key: "trig", label: "Entry trigger", value: (r) => Math.min(r.w.w2a ?? 99, r.w.w2b ?? 99), render: (r) => trigCell(r.w) },
    { key: "score", label: "Leadership score", num: true, value: (r) => r.w.score, render: (r) => sgn(r.w.score) },
    { key: "ok", label: "Top-down aligned", value: (r) => (r.w.ok ? 1 : 0), render: (r) => (r.w.ok ? <b style={{ color: "#16a34a" }}>✓</b> : <span className="muted">✗</span>) },
  ];

  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 8 }}>
        <div className="row wrap" style={{ gap: 8 }}>
          <Seg value={market} options={MARKETS} onChange={(m) => { setMarket(m); setSector(null); }} />
          <Seg value={view} onChange={setView} options={[{ value: "triggers", label: "Aligned with a trigger" }, { value: "ranked", label: "Aligned (protocol)" }, { value: "leader", label: "Stage 2 Leaders" }, { value: "s1div", label: "Stage 1 RS Divergence" }, { value: "lagging", label: "Stage 2 Lagging" }, { value: "s3dist", label: "Stage 3 Distribution" }, { value: "s4lag", label: "Stage 4 Laggards" }, { value: "all", label: "All" }]} />
          <Select label="Trigger within" value={within} options={[{ value: 0, label: "this week" }, { value: 2, label: "2 weeks" }, { value: 4, label: "4 weeks" }, { value: 8, label: "8 weeks" }]} onChange={(v) => setWithin(+v)} />
          <Select label="Market condition" value={gate} options={[{ value: "s12", label: "Stage 1 or 2" }, { value: "not4", label: "Not Stage 4" }]} onChange={setGate} />
          <Select label="Sector" value={sector} options={sectors} onChange={setSector} allowEmpty="All sectors" />
        </div>
        <div className="small muted">
          Ranking protocol: (1) the market passes its condition and the stock's sector index is in Stage 2 with Mansfield RS against the market above zero and rising;
          (2) the stock is in Stage 2 with Mansfield RS above zero against the market (and rising) and against its sector;
          (3) active Stage 2A breakouts and Stage 2B pullbacks first, then by leadership score = 0.6 × stock RS vs market + 0.4 × sector RS vs market.
          Market = the GQ country index; sector = the GQ country-sector index (both cap-weighted, local currency).
        </div>
        {usingLive && <div className="note">Live scan of the largest {live.n} stocks ({live.rows.length} with enough weekly history). The nightly run fills this screen for every stock.</div>}
        {!stored.length && !usingLive && <div className="note">
          The nightly run has not stored Weinstein stages yet (they arrive with the next engine run). Until then you can read the largest stocks now, in your browser:{" "}
          <Seg value={topN} options={[100, 300, 600].map((n) => ({ value: n, label: `Largest ${n}` }))} onChange={setTopN} />{" "}
          <button className="btn primary sm" disabled={!!busy || !stocks.length} onClick={scan}>{busy || "Scan now"}</button>
        </div>}
      </div>

      {all.length > 0 && <>
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 8 }}>
          <Kpi label="Market stage" value={<StageBadge stage={mktStage} short />} sub={mktStage ? STAGE_INFO[mktStage].name : "—"} />
          {[1, 2, 3, 4].map((s) => <Kpi key={s} label={`${STAGE_INFO[s].label} stocks`} value={<b style={{ color: STAGE_COLOR[s] }}>{counts[s]}</b>} sub={`${all.length ? Math.round((counts[s] / all.length) * 100) : 0}% · ${STAGE_INFO[s].name}`} />)}
          <Kpi label="Top-down aligned" value={all.filter((x) => x.w.ok).length} sub={`${all.filter((x) => x.w.ok && trig(x.w)).length} with a trigger`} />
        </div>
        <DataTable {...adder} title="Stocks" exportName={`weinstein_${market}`} rows={rows} columns={columns} onRowClick={(r) => navigate(`stock/${r.id}`, { view: "ta", tab: "weinstein" })} />
        <DataTable title="Sector Tier" exportName={`weinstein_sectors_${market}`} rows={sectorRows} initialSort={{ key: "mrs", dir: "desc" }} onRowClick={(r) => { setSector(r.sector === "—" ? null : r.sector); setView("all"); }}
          columns={[{ key: "sector", label: "Sector", value: (r) => r.sector }, { key: "stage", label: "Sector index stage", value: (r) => r.stage, render: (r) => <StageBadge stage={r.stage} short /> },
            { key: "mrs", label: "Sector RS vs market", num: true, value: (r) => r.mrs, render: (r) => <>{sgn(r.mrs)} {r.up > 0 ? "↑" : r.up < 0 ? "↓" : ""}</> },
            { key: "ok", label: "Sector passes", value: (r) => (r.stage === 2 && r.mrs > 0 && r.up > 0 ? 1 : 0), render: (r) => (r.stage === 2 && r.mrs > 0 && r.up > 0 ? <b style={{ color: "#16a34a" }}>✓</b> : <span className="muted">✗</span>) },
            { key: "n", label: "Stocks", num: true, value: (r) => r.n }, { key: "s2", label: "In Stage 2", num: true, value: (r) => r.s2 }, { key: "lead", label: "Stage 2 Leaders", num: true, value: (r) => r.lead }, { key: "aligned", label: "Aligned", num: true, value: (r) => r.aligned }]} />
      </>}
      <WeinAlerts defaultCountry={market === "Global" ? null : market} />
    </div>
  );
}

function One({ initial }) {
  const d = useData();
  const [ref, setRef] = useState(() => (initial && d.secById.get(initial) ? { kind: "sec", id: initial, label: d.secById.get(initial).symbol } : null));
  const sec = ref?.kind === "sec" ? d.secById.get(ref.id) : null;
  const { data: inst, loading } = useAsync(() => (sec ? loadInstrument(d.api, { kind: "sec", id: sec.id }, d) : null), [sec?.id]);
  return (
    <div className="stack">
      <div className="card row wrap" style={{ gap: 8 }}>
        <InstrumentPicker value={ref} onChange={(r) => setRef(r)} secOnly placeholder="Search a stock, ETF or index…" />
        {sec && <a className="small" href={href(`stock/${sec.id}`, { view: "ta", tab: "weinstein" })}>Open on the stock page →</a>}
      </div>
      {!sec && <div className="note">Pick a stock, ETF or index. The market it is compared with is its exchange index (BSE 500 for India, S&P 500 for the US, else its country index); the sector is its GQ country-sector index.</div>}
      {sec && (loading ? <div className="empty">Loading…</div> : <WeinsteinPanel sec={sec} daily={inst} />)}
    </div>
  );
}

function Method() {
  return (
    <div className="stack">
      <div className="card"><h3>The Four Stages (Weekly)</h3>
        <div className="small muted" style={{ marginBottom: 6 }}>Every index, sector and stock is placed in one of four stages with the 30-week simple moving average (SMA) of weekly closes and weekly volume.</div>
        <table className="tbl"><thead><tr><th>Stage</th><th>Price vs 30-week SMA</th><th>30-week SMA slope</th><th>Volume and action</th></tr></thead><tbody>
          <tr><td><StageBadge stage={1} /></td><td>Moves above and below the SMA inside a sideways range.</td><td>Flattening after a Stage 4 decline.</td><td>Light, drying volume. Watchlist only; wait for the breakout.</td></tr>
          <tr><td><StageBadge stage={2} /></td><td>Breaks above base resistance and holds above the SMA.</td><td>Turning up and rising.</td><td>Breakout volume at least 1.5x-2x the recent weekly average. Buy the breakout or a Stage 2B pullback.</td></tr>
          <tr><td><StageBadge stage={3} /></td><td>Whipsaws around the SMA; higher highs fail.</td><td>Losing its upward angle, flattening.</td><td>Heavy, erratic volume both ways. Tighten stops; take partial profits.</td></tr>
          <tr><td><StageBadge stage={4} /></td><td>Breaks below Stage 3 support and stays below the SMA.</td><td>Rolling over and falling.</td><td>Exit longs; rallies into the falling SMA fail.</td></tr>
        </tbody></table>
        <div className="small" style={{ marginTop: 6 }}><b>How the dashboard decides:</b> slope = change of the SMA over 4 weeks; "flat" = within ±0.5%. Stage 2 = close above a rising SMA; Stage 4 = close below a falling SMA; Stage 1 = flat SMA and the close 30 weeks earlier was below the SMA then (a decline before the base); everything else is Stage 3.</div>
      </div>
      <div className="card"><h3>Mansfield Relative Strength</h3>
        <div className="small">Relative performance RP = (asset close ÷ benchmark close) × 100, on weekly closes. Mansfield RS = (RP ÷ its 52-week average − 1) × 100, so zero means "performing exactly in line with its own last year against the benchmark".</div>
        <ul className="small">
          <li><b>Above zero and rising:</b> beating the benchmark over the last 52 weeks, and accelerating.</li>
          <li><b>Below zero and falling:</b> lagging the benchmark; the guide avoids long positions whatever the price does.</li>
          <li><b>Crossing above zero</b> in the same weeks as a Stage 1 → Stage 2 breakout is the guide's strongest confirmation.</li>
        </ul>
        <div className="small muted">Not Wilder's 14-period RSI: that compares a price with its own past; Mansfield RS compares it with a benchmark.</div>
      </div>
      <div className="card"><h3>Stage + RS Regime Matrix</h3>
        <table className="tbl"><thead><tr><th>Regime</th><th>Stage</th><th>Mansfield RS</th><th>Reading</th></tr></thead><tbody>
          {[["leader", "Stage 2", "above zero and rising"], ["lagging", "Stage 2", "zero or below, or falling"], ["s1div", "Stage 1", "rising toward / above zero"], ["s3dist", "Stage 3", "rolling over"], ["s4lag", "Stage 4", "below zero and falling"]].map(([k, s, m]) => (
            <tr key={k}><td><RegimeBadge reg={k} /></td><td>{s}</td><td>{m}</td><td className="small">{REGIMES[k].text}</td></tr>))}
        </tbody></table>
        <div className="small muted" style={{ marginTop: 6 }}>A stage that fits none of these rows is shown as Stage 1 Base, Stage 3 Topping or Stage 4 Decline.</div>
      </div>
      <div className="card"><h3>Entry Signals</h3>
        <ul className="small">
          <li><b>Stage 2A breakout:</b> the stock is in Stage 2, the weekly close moves above base resistance (the highest high of the previous 12 weeks, never including the current week), Mansfield RS against the market is above zero and rising, and weekly volume is at least 1.5x the average of the previous 10 weeks.</li>
          <li><b>Stage 2B pullback:</b> an established Stage 2 stock (Stage 2 for the last 3 weeks and now) with a rising SMA dips so that the week's low is within 3% of the SMA while the close stays above it; the pullback week traded below its 10-week average volume; the week closes up (close above open and above last week's close); Mansfield RS against the market is above zero.</li>
        </ul>
      </div>
      <div className="card"><h3>Top-Down Hierarchy and Ranking</h3>
        <ol className="small">
          <li><b>Market:</b> the broad market is in Stage 1 or 2 (ranking protocol). The guide's signal rule only asks that it is not in Stage 4; both are offered.</li>
          <li><b>Sector:</b> the stock's sector index is in Stage 2 with Mansfield RS against the market above zero and rising.</li>
          <li><b>Stock:</b> Stage 2, Mansfield RS against the market above zero and rising, and above zero against its sector.</li>
          <li><b>Ranking:</b> active 2A / 2B triggers first, then leadership score = 0.6 × stock RS vs market + 0.4 × sector RS vs market.</li>
        </ol>
      </div>
      <div className="card"><h3>Engineering Rules Followed</h3>
        <ul className="small">
          <li>Daily prices are turned into weekly candles by calendar week, each stamped with its last session (the Friday close in a normal week; a holiday week ends on its last trading day). The last candle is the week so far until the week closes.</li>
          <li>The stock and its benchmark are joined on the calendar week before the ratio is taken; a week the benchmark lacks is skipped, never filled.</li>
          <li>Base resistance, base support and the volume average all end the week before, so the current week never sets its own breakout level.</li>
          <li>Market = BSE 500 for India and the S&P 500 for the US on the One Instrument view (switchable to the GQ country index); the nightly screen uses the GQ country index and the GQ country-sector index. A benchmark in another currency is compared in USD.</li>
          <li>Settings (SMA length, RS base, base look-back, slope look-back, flat band, pullback zone, breakout volume) can be changed on the One Instrument view; the stored screen uses the guide's defaults.</li>
        </ul>
      </div>
      <div className="card"><h3>Use It Outside the Dashboard</h3>
        <div className="small muted" style={{ marginBottom: 6 }}>The same rules as this page, as files (the guide's tweak 3 and its Python engine). Checked against the dashboard's own engine on the same prices: identical stages, Mansfield RS and signals.</div>
        <div className="row wrap" style={{ gap: 8 }}>
          <a className="btn sm" href="/weinstein/weinstein_stage_mrs_v5.pine" download><Ic n="down" /> TradingView Pine Script v5 (weinstein_stage_mrs_v5.pine)</a>
          <a className="btn sm" href="/weinstein/weinstein_stage_rs.py" download><Ic n="down" /> Python module (weinstein_stage_rs.py)</a>
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>Pine Script: open a weekly chart in TradingView, Pine Editor, paste, Add to chart; set the benchmark (BSE:BSE500, NSE:NIFTY, AMEX:SPY ...). Python: needs pandas and numpy; <code>analyze(stock_df, market_df, sector_df)</code> for one stock, <code>rank_universe(...)</code> for the ranking protocol.</div>
      </div>
    </div>
  );
}
