// Opening range and market sessions (Alok Sir's item 39). Maths: engine/openingRange.js (tests/openingRange.test.mjs).
// India and US stocks only: they are the markets with a live feed (engine/intraday.js). Facts read off the bars, not forecasts.
import { useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { usePersistent } from "../lib/storage.js";
import { PageHead, Seg, Tabs, Loading, Empty, StockLink } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { TvChart } from "../components/TvChart.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { marketOf, MARKETS, chartBars } from "../../engine/intraday.js";
import { OR_MINUTES, sessionsFromBars, orbSession, orbLevels, orbStats, marketSessions, fmtMinutes } from "../../engine/openingRange.js";
import { useIndSettings } from "../lib/indSettings.js";

const n2 = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pc = (v) => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(2)}%`);
const clock = (market, slot) => { const m = MARKETS[market].open + slot; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const STATUS = { above: ["Above the range", "pos"], below: ["Below the range", "neg"], inside: ["Inside the range", ""], forming: ["Range still forming", "muted"] };
const LEVEL_COLOR = { orh: "#16a34a", orl: "#dc2626", orm: "#94a3b8", up1: "#16a34a88", up2: "#16a34a55", dn1: "#dc262688", dn2: "#dc262655" };

function useBars(id, days, refresh = 15000) {
  const [st, setSt] = useState({ id: null, data: null, err: null });
  useEffect(() => {
    if (!SERVER_ON || !id) return undefined;
    let on = true;
    const load = () => api("GET", `/api/live/bars?id=${id}&tf=1&days=${days}`)
      .then((d) => on && setSt({ id, data: d, err: null }))
      .catch((e) => on && setSt((s) => ({ id, data: s.id === id ? s.data : null, err: e.message })));
    load();
    const t = refresh ? setInterval(() => { if (!document.hidden) load(); }, refresh) : null;
    return () => { on = false; if (t) clearInterval(t); };
  }, [id, days, refresh]);
  return st.id === id ? st : { id, data: null, err: null };
}

function Single({ n, days, mult }) {
  const d = useData();
  const [selId, setSelId] = usePersistent("orb.id", null);
  const sec = selId ? d.secById.get(selId) : null;
  const market = marketOf(sec);
  const { data, err } = useBars(market ? sec.id : null, days);
  const [ind] = useIndSettings();
  const sessions = useMemo(() => (market ? sessionsFromBars(market, data?.bars || []) : []), [market, data]);
  const results = useMemo(() => sessions.map((s) => ({ ...orbSession(s.rows, n, { targets: mult }), date: s.date })).filter((r) => r.high != null), [sessions, n, mult]);
  const cur = results[results.length - 1];
  const stats = useMemo(() => orbStats(results), [results]);
  const candles = useMemo(() => chartBars(market, sessions, n >= 15 ? 5 : 1), [market, sessions, n]);
  const series = useMemo(() => {
    if (!candles.length) return [];
    const lv = cur ? orbLevels(cur, mult) : [];
    return [{ type: "candles", data: candles.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })),
      options: { upColor: ind.colors.up, downColor: ind.colors.down, borderVisible: false, wickUpColor: ind.colors.up, wickDownColor: ind.colors.down },
      priceLines: lv.map((l) => ({ price: l.price, color: LEVEL_COLOR[l.key] || "#94a3b8", title: l.label })) }];
  }, [candles, cur, mult, ind.colors.up, ind.colors.down]);
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        <InstrumentPicker secOnly value={sec ? { label: `${sec.symbol} · ${sec.name}` } : null} onChange={(r) => r.kind === "sec" && setSelId(r.id)} placeholder="Search an Indian or US stock…" width={280} />
        {sec && !market && <span className="small muted">No live feed for {sec.country}: only India and US stocks have intraday bars.</span>}
      </div>
      {!SERVER_ON ? <div className="note warn">Intraday bars need the TA server.</div>
        : !sec ? <Empty>Pick a stock to see its opening range.</Empty>
          : !market ? null
            : err && !data ? <div className="note warn">{err}</div>
              : !data ? <Loading what="intraday bars" />
                : !results.length ? <Empty>No intraday bars yet. They build from the live feed during market hours ({market === "IN" ? "09:15-15:30 IST" : "09:30-16:00 New York"}); the last three sessions are kept.</Empty> : (
                  <>
                    <div className="card tight">
                      <div className="row wrap" style={{ gap: 18, padding: "4px 8px" }}>
                        <div><div className="small muted">Session</div><b>{cur.date}</b></div>
                        <div><div className="small muted">{n}-min range high</div><b className="pos">{n2(cur.high)}</b></div>
                        <div><div className="small muted">Range low</div><b className="neg">{n2(cur.low)}</b></div>
                        <div><div className="small muted">Range</div><b>{n2(cur.range)}</b> <span className="small muted">({pc(cur.rangePct)})</span></div>
                        <div><div className="small muted">Last</div><b>{n2(cur.last)}</b></div>
                        <div><div className="small muted">Now</div><b className={STATUS[cur.status][1]}>{STATUS[cur.status][0]}</b></div>
                        <div><div className="small muted">First close outside</div><b>{cur.breakout ? `${cur.breakout === "up" ? "Above" : "Below"} at ${clock(market, cur.breakoutSlot)}` : cur.status === "forming" ? "—" : "None yet"}</b></div>
                      </div>
                      <TvChart height={340} title={sec.symbol} series={series} rangeKey={`orb:${sec.id}:${n}:${days}`} onReady={(c) => { try { c.applyOptions({ timeScale: { timeVisible: true, secondsVisible: false } }); } catch { /* removed */ } }} />
                    </div>
                    <div className="card tight">
                      <div className="h3" style={{ padding: "4px 8px" }}>Each session</div>
                      <DataTable exportName={`opening_range_${sec.symbol}`} rows={[...results].reverse()} pageSize={10} columns={[
                        { key: "date", label: "Date", value: (r) => r.date },
                        { key: "high", label: "Range high", num: true, value: (r) => r.high, render: (r) => n2(r.high) },
                        { key: "low", label: "Range low", num: true, value: (r) => r.low, render: (r) => n2(r.low) },
                        { key: "rp", label: "Range % of price", num: true, value: (r) => r.rangePct, render: (r) => pc(r.rangePct) },
                        { key: "b", label: "First close outside", value: (r) => r.breakout || "", render: (r) => (r.status === "forming" ? "Range forming" : r.breakout ? `${r.breakout === "up" ? "Above" : "Below"} at ${clock(market, r.breakoutSlot)}${r.brokeBoth ? " (both sides later)" : ""}` : "None") },
                        { key: "x", label: "Furthest move beyond the edge", num: true, value: (r) => r.maxExt, render: (r) => (r.breakout ? `${r.maxExt.toFixed(2)}× range` : "—") },
                        { key: "t", label: `Reached +${mult.join("× / +")}×`, value: (r) => (r.breakout ? mult.filter((m) => r.targetsHit[m]).length : -1), render: (r) => (r.breakout ? mult.map((m) => (r.targetsHit[m] ? "✓" : "✗")).join(" ") : "—") },
                        { key: "f", label: "Day ended", value: (r) => r.status, render: (r) => (r.breakout && r.failed ? "Back inside / failed" : STATUS[r.status][0]) },
                        { key: "r", label: "Came back to the edge", value: (r) => (r.retest ? 1 : 0), render: (r) => (r.breakout ? (r.retest ? "Yes" : "No") : "—") },
                      ]} />
                      <div className="small muted" style={{ padding: "6px 8px" }}>
                        Over the {stats.sessions} finished session{stats.sessions === 1 ? "" : "s"} shown: {stats.up} closed above, {stats.down} below, {stats.none} stayed inside; of the {stats.up + stats.down} that left the range, {stats.failed} ended back inside or on the other side and {stats.held} held. Average range {pc(stats.avgRangePct)} of price.
                        {stats.sessions < 5 ? " This is a very small sample (only the last few sessions are stored): it describes what happened, it does not say what will happen." : ""}
                      </div>
                    </div>
                  </>
                )}
      <div className="small muted">A breakout here means a bar CLOSED beyond the range; a wick through the edge that closed back inside does not count. Bars are built from the feed's once-a-second prices, so a high or low shorter than that can be missed. These are facts about past bars, not a forecast or a trading signal.</div>
    </div>
  );
}

function Scan({ n }) {
  const d = useData();
  const [wls] = usePersistent("watchlists", {});
  const lists = Object.entries(wls || {}).map(([id, w]) => ({ id, ...w }));
  const [lid, setLid] = usePersistent("orb.list", "");
  const list = lists.find((l) => l.id === lid) || lists[0];
  const secs = useMemo(() => (list?.ids || []).map((i) => d.secById.get(i)).filter((s) => s && marketOf(s)).slice(0, 40), [list, d.secById]);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [stamp, setStamp] = useState("");
  const run = async () => {
    setBusy(true);
    const out = [];
    for (let i = 0; i < secs.length; i += 4) {
      await Promise.all(secs.slice(i, i + 4).map(async (sec) => {
        try {
          const r = await api("GET", `/api/live/bars?id=${sec.id}&tf=1&days=1`);
          const ss = sessionsFromBars(marketOf(sec), r.bars || []);
          const s = ss[ss.length - 1];
          out.push({ sec, market: marketOf(sec), res: s ? { ...orbSession(s.rows, n), date: s.date } : null });
        } catch (e) { out.push({ sec, market: marketOf(sec), res: null, err: e.message }); }
      }));
    }
    setRows(out); setStamp(new Date().toLocaleTimeString()); setBusy(false);
  };
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        {lists.length ? (
          <select className="input" value={list?.id || ""} onChange={(e) => setLid(e.target.value)}>{lists.map((l) => <option key={l.id} value={l.id}>{l.name} ({(l.ids || []).length})</option>)}</select>
        ) : <span className="small muted">You have no watchlists yet. Make one on the Watchlists page.</span>}
        <button className="btn" disabled={busy || !secs.length || !SERVER_ON} onClick={run}>{busy ? "Reading bars…" : "Scan this list"}</button>
        <span className="small muted">{secs.length} Indian / US stocks in the list{(list?.ids || []).length > 40 ? " (first 40 scanned)" : ""}{stamp ? ` · scanned ${stamp}` : ""}</span>
      </div>
      {rows.length > 0 && (
        <DataTable exportName="opening_range_scan" rows={rows} pageSize={50} initialSort={{ key: "st", dir: "asc" }} columns={[
          { key: "s", label: "Stock", value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> },
          { key: "hi", label: "Range high", num: true, value: (r) => r.res?.high, render: (r) => n2(r.res?.high) },
          { key: "lo", label: "Range low", num: true, value: (r) => r.res?.low, render: (r) => n2(r.res?.low) },
          { key: "last", label: "Last", num: true, value: (r) => r.res?.last, render: (r) => n2(r.res?.last) },
          { key: "st", label: "Now", value: (r) => r.res?.status || "z", render: (r) => (r.res ? <span className={STATUS[r.res.status][1]}>{STATUS[r.res.status][0]}</span> : <span className="muted">{r.err ? "No bars" : "No bars yet"}</span>) },
          { key: "b", label: "First close outside", value: (r) => r.res?.breakout || "", render: (r) => (r.res?.breakout ? `${r.res.breakout === "up" ? "Above" : "Below"} at ${clock(r.market, r.res.breakoutSlot)}` : r.res ? "None" : "—") },
        ]} />
      )}
    </div>
  );
}

function Sessions() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(t); }, []);
  const list = useMemo(() => marketSessions(now), [now]);
  const color = { open: "pos", pre: "", break: "", closed: "muted" };
  return (
    <div className="stack">
      <table className="tbl">
        <thead><tr><th>Market</th><th>Now</th><th>Local time there</th><th>Next change</th></tr></thead>
        <tbody>
          {list.map((x) => (
            <tr key={x.key}>
              <td>{x.name}</td>
              <td><b className={color[x.state]}>{x.state === "open" ? "● Open" : x.label}</b></td>
              <td className="mono">{x.local}</td>
              <td>{x.state === "open" ? (x.next === "lunch break" ? "Lunch break" : "Closes") : "Opens"} in {fmtMinutes(x.minutesToChange)} <span className="muted small">(at {x.until} local)</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="small muted">Regular trading hours only. Exchange holidays and short days are not applied, so a market can show "Open" on a holiday. Pre-open is shown for India (09:00-09:15) only.</div>
    </div>
  );
}

export default function OpeningRange() {
  const [tab, setTab] = usePersistent("orb.tab", "one");
  const [n, setN] = usePersistent("orb.n", 15);
  const [days, setDays] = usePersistent("orb.days", 3);
  const [custom, setCustom] = useState("");
  const mult = [1, 2];
  const setMin = (v) => { const x = Math.round(Number(v)); if (x >= 1 && x <= 120) setN(x); };
  return (
    <div className="page">
      <PageHead title="Opening range and market sessions" sub="The high and low of the first minutes after the open, whether price has closed outside it, and which markets are open right now." />
      <div className="row wrap" style={{ gap: 12 }}>
        <Tabs tabs={[{ value: "one", label: "One stock" }, { value: "scan", label: "Watchlist scan" }, { value: "sessions", label: "Market sessions" }]} value={tab} onChange={setTab} />
        {tab !== "sessions" && (
          <>
            <Seg value={Number(n)} options={OR_MINUTES.map((m) => ({ value: m, label: `${m} min` }))} onChange={setN} title="How many minutes after the open make up the range" />
            <input className="input sm" style={{ width: 70 }} placeholder="other" value={custom} onChange={(e) => setCustom(e.target.value)} onBlur={() => { setMin(custom); setCustom(""); }} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} title="Any number of minutes from 1 to 120" />
            {tab === "one" && <Seg value={Number(days)} options={[{ value: 1, label: "Today" }, { value: 2, label: "2 days" }, { value: 3, label: "3 days" }]} onChange={setDays} />}
          </>
        )}
      </div>
      {tab === "one" ? <Single n={Number(n)} days={Number(days)} mult={mult} /> : tab === "scan" ? <Scan n={Number(n)} /> : <Sessions />}
    </div>
  );
}
