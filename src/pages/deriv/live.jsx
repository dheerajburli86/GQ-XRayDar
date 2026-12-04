// Live derivatives panels (Zerodha Kite feed on the TA server): contract depth + tape + minute chart, the market
// tape (prints, blocks, sweeps), intraday PCR / OI / IV series, the live futures board of every exchange, live
// unusual activity and the feed status. Prices, quantities, OI and depth are exchange facts; trade side, blocks and
// sweeps are classifications made here.
import { useMemo, useState } from "react";
import { Kpi, Badge, Seg, Select, Empty, Loading } from "../../components/ui.jsx";
import { DataTable } from "../../components/DataTable.jsx";
import { TvChart, lineData } from "../../components/TvChart.jsx";
import { href } from "../../lib/router.js";
import { liveApi, usePoll, useLiveStatus, pollMs, istTime, chartTime, EXCH_NAME, liveReady, anyOpen } from "../../lib/derivLive.js";
import { FP, fn, fiv, pc, Tag } from "./common.jsx";

const SIDE = { 1: ["Buy", "g", "Buyer-initiated: traded at or above the previous best ask (or an uptick)"], "-1": ["Sell", "r", "Seller-initiated: traded at or below the previous best bid (or a downtick)"], 0: ["—", "", "Between the bid and the ask on an unchanged price"] };
const Side = ({ s }) => { const [l, k, t] = SIDE[s] || SIDE[0]; return <Badge kind={k} title={t}>{l}</Badge>; };
const ctLabel = (p) => (p.type === "FUT" ? `${p.und} FUT ${p.expiry}` : `${p.und} ${p.expiry} ${p.strike} ${p.cp > 0 ? "CE" : "PE"}`);

/** One line under the page head: is the live feed connected, what it covers, how fresh it is. */
export function LiveFeedLine() {
  const s = useLiveStatus();
  if (!s || !liveApi.on) return null;
  if (!s.enabled) return <p className="legend-note">Live derivatives feed: not configured on the server.</p>;
  if (!liveReady(s)) return <p className="legend-note"><Badge kind="a">Live feed starting</Badge> {s.sessionError || s.lastError || "connecting to Kite…"}</p>;
  const ex = Object.entries(s.exchanges || {});
  return (
    <p className="legend-note">
      <Badge kind={anyOpen(s) ? "g" : ""}>{anyOpen(s) ? "LIVE" : "Live feed (markets closed)"}</Badge>{" "}
      Kite · {ex.map(([x, e]) => `${EXCH_NAME[x]} ${e.contracts.toLocaleString("en-IN")}${e.open ? " (open)" : ""}`).join(" · ")} · streaming {s.stream.planned.toLocaleString("en-IN")} contracts with depth on {s.stream.connections.filter((c) => c.connected).length} connections · every other contract re-quoted every {s.sweep.lastRoundSec ? `${Math.round(s.sweep.lastRoundSec / 60) || 1} min` : "few minutes"}.
    </p>
  );
}

/** Feed status detail (Data sources tab, Data centre). */
export function LiveFeedStatus() {
  const s = useLiveStatus();
  if (!liveApi.on) return <Empty>The live feed runs on the TA server; this build has no server address.</Empty>;
  if (!s) return <Loading what="live feed status" />;
  return (
    <div className="card">
      <div className="h3">Live derivatives feed (Zerodha Kite)</div>
      <div className="kpis">
        <Kpi label="State" value={liveReady(s) ? (anyOpen(s) ? "Live" : "Connected, markets closed") : s.enabled ? "Starting" : "Not configured"} sub={s.session ? `session from ${s.session.source} · ${istTime(Date.parse(s.session.since))}` : s.sessionError || ""} />
        <Kpi label="Streaming" value={`${s.stream?.planned?.toLocaleString("en-IN") || 0} / ${s.stream?.budget?.toLocaleString("en-IN") || 0}`} sub={`${(s.stream?.connections || []).filter((c) => c.connected).length} of 3 connections · last tick ${s.stream?.lastTickAgoSec ?? "—"} s ago`} />
        <Kpi label="REST sweep" value={`${s.sweep?.rounds || 0} rounds`} sub={`last round ${s.sweep?.lastRoundSec ?? "—"} s · ${s.sweep?.quotes?.toLocaleString("en-IN") || 0} quotes`} />
        <Kpi label="Tape" value={(s.tape?.prints || 0).toLocaleString("en-IN")} sub={`${s.tape?.contractsWithTrades || 0} contracts traded`} />
        <Kpi label="Previous OI base" value={(s.prevOiContracts || 0).toLocaleString("en-IN")} sub={`${s.snapshotsStored || 0} sessions stored`} />
      </div>
      <DataTable compact rows={Object.entries(s.exchanges || {}).map(([x, e]) => ({ id: x, x, ...e }))} exportName="live-feed" columns={[
        { key: "x", label: "Exchange", value: (r) => EXCH_NAME[r.x] || r.x },
        { key: "o", label: "Session", value: (r) => (r.open ? "open" : r.pre ? "pre-open" : "closed"), render: (r) => <Badge kind={r.open ? "g" : ""}>{r.open ? "open" : r.pre ? "pre-open" : "closed"}</Badge> },
        { key: "u", label: "Underlyings", num: true, value: (r) => r.underlyings }, { key: "f", label: "Futures", num: true, value: (r) => r.futures }, { key: "op", label: "Options", num: true, value: (r) => r.options },
        { key: "s", label: "Streamed (depth, tape)", num: true, value: (r) => r.streamed }, { key: "q", label: "Quoted", num: true, value: (r) => r.quoted },
      ]} />
      {s.lastError && <p className="legend-note">Last message: {s.lastError}</p>}
      <p className="legend-note">The feed uses a dedicated Kite Connect app whose daily session is opened from the heatmap service's own morning login, so the heatmap's live ticker is never logged out. Three WebSocket connections carry up to 9,000 contracts with five-level depth and trades (spots, every future, options nearest the money, re-chosen every 10 minutes); every other listed contract is refreshed through Kite's quote API in rounds.</p>
    </div>
  );
}

/** Depth, tape, footprint and minute chart of one live contract. */
export function ContractPanel({ token, onClose, exch = "NFO" }) {
  const st = useLiveStatus();
  const c = usePoll(() => liveApi.contract(token), [token], pollMs(st) / 2);
  const [iv, setIv] = useState("minute");
  const k = usePoll(() => liveApi.candles(token, iv, iv === "day" ? 365 : iv === "minute" ? 2 : 10), [token, iv], 60000);
  const [tab, setTab] = useState("depth");
  if (c.error && !c.data) return <div className="card note warn">Could not load the contract: {String(c.error.message || c.error)}</div>;
  if (!c.data) return <div className="card"><Loading what="contract" /></div>;
  const { contract: ct, quote: q = {}, trades = [], footprint = [], cvd, prevOi, streamed } = c.data;
  const chg = q.ltp > 0 && q.close > 0 ? q.ltp / q.close - 1 : null;
  const depth = [0, 1, 2, 3, 4].map((i) => ({ id: i, b: q.depth?.b?.[i], s: q.depth?.s?.[i] }));
  const tb = (q.bq || 0) + (q.sq || 0);
  const cs = k.data?.candles || [];
  return (
    <div className="card stack">
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <div className="h3" style={{ margin: 0 }}>{ct ? ctLabel({ ...ct, und: ct.name }) : token}</div>
        <span className="small muted">{ct?.sym} · {EXCH_NAME[ct?.exch || exch]} · lot {ct?.lot}</span>
        <Badge kind={streamed ? "g" : ""} title={streamed ? "On the WebSocket stream: depth and every trade" : "Refreshed by the quote sweep (a few minutes); no trade tape"}>{streamed ? "streaming" : "quote sweep"}</Badge>
        <span className="small muted">updated {istTime(q.at)}</span>
        <div className="grow" />{onClose && <button className="btn sm" onClick={onClose}>Close</button>}
      </div>
      <div className="kpis" style={{ border: 0, padding: 0 }}>
        <Kpi label="Last" value={fn(q.ltp)} sub={<span><FP v={chg} d={2} /> · prev {fn(q.close)}</span>} />
        <Kpi label="Last trade" value={istTime(q.ltt)} sub={`qty ${fn(q.lq, 0)}`} />
        <Kpi label="Open / high / low" value={`${fn(q.open)} / ${fn(q.high)} / ${fn(q.low)}`} sub={`avg ${fn(q.atp)}`} />
        <Kpi label="Volume" value={fn(q.vol, 0)} sub={ct?.lot ? `${fn((q.vol || 0) / ct.lot, 0)} lots` : ""} />
        <Kpi label="Open interest" value={fn(q.oi, 0)} sub={prevOi != null && q.oi != null ? <span>chg {fn(q.oi - prevOi, 0)} · day {fn(q.oiL, 0)}–{fn(q.oiH, 0)}</span> : `day ${fn(q.oiL, 0)}–${fn(q.oiH, 0)}`} />
        <Kpi label="Total bid / ask qty" value={`${fn(q.bq, 0)} / ${fn(q.sq, 0)}`} sub={tb > 0 ? `bid share ${pc(q.bq / tb)}` : ""} />
        <Kpi label="Circuit" value={q.lc != null ? `${fn(q.lc)} – ${fn(q.uc)}` : "—"} sub="exchange price band" />
        <Kpi label="Net aggressor volume" value={cvd != null ? fn(cvd, 0) : "—"} sub="buyer − seller initiated today" />
      </div>
      <Seg value={tab} onChange={setTab} options={[{ value: "depth", label: "Depth" }, { value: "tape", label: `Trades (${trades.length})` }, { value: "fp", label: "Footprint" }, { value: "chart", label: "Chart + OI" }]} />
      {tab === "depth" && (
        <table className="tbl" style={{ maxWidth: 620 }}>
          <thead><tr><th>Orders</th><th className="num">Bid qty</th><th className="num">Bid</th><th className="num">Ask</th><th className="num">Ask qty</th><th>Orders</th></tr></thead>
          <tbody>{depth.map((d) => (
            <tr key={d.id}><td className="muted">{d.b?.[2] ?? ""}</td><td className="num pos">{d.b?.[1] ? fn(d.b[1], 0) : ""}</td><td className="num">{d.b?.[1] ? fn(d.b[0]) : "—"}</td><td className="num">{d.s?.[1] ? fn(d.s[0]) : "—"}</td><td className="num neg">{d.s?.[1] ? fn(d.s[1], 0) : ""}</td><td className="muted">{d.s?.[2] ?? ""}</td></tr>
          ))}</tbody>
        </table>
      )}
      {tab === "tape" && (trades.length ? (
        <DataTable compact pageSize={50} rows={trades.map((t, i) => ({ ...t, id: i }))} exportName={`tape-${token}`} columns={[
          { key: "t", label: "Time", value: (t) => t.t, render: (t) => istTime(t.t) }, { key: "px", label: "Price", num: true, value: (t) => t.px, render: (t) => fn(t.px) },
          { key: "q", label: "Qty", num: true, value: (t) => t.qty, render: (t) => fn(t.qty, 0) }, { key: "s", label: "Side", value: (t) => t.side, render: (t) => <Side s={t.side} /> },
          { key: "h", label: "Classified by", value: (t) => (t.how === "quote" ? "bid / ask" : "tick rule") },
        ]} />) : <Empty>{streamed ? "No trades since the server started streaming this contract." : "Trades are recorded for streamed contracts only (nearest strikes and futures)."}</Empty>)}
      {tab === "fp" && (footprint.length ? (
        <DataTable compact pageSize={60} rows={footprint.map((f) => ({ ...f, id: f.px }))} exportName={`footprint-${token}`} columns={[
          { key: "px", label: "Price", num: true, value: (f) => f.px, render: (f) => fn(f.px) }, { key: "b", label: "Buyer-initiated", num: true, value: (f) => f.buy, render: (f) => <span className="pos">{fn(f.buy, 0)}</span> },
          { key: "s", label: "Seller-initiated", num: true, value: (f) => f.sell, render: (f) => <span className="neg">{fn(f.sell, 0)}</span> }, { key: "d", label: "Delta", num: true, value: (f) => f.buy - f.sell, render: (f) => <span className={f.buy - f.sell >= 0 ? "pos" : "neg"}>{fn(f.buy - f.sell, 0)}</span> },
        ]} />) : <Empty>Footprint builds from streamed trades during the session.</Empty>)}
      {tab === "chart" && (
        <div className="stack">
          <Seg value={iv} onChange={setIv} options={[{ value: "minute", label: "1 min" }, { value: "5minute", label: "5 min" }, { value: "15minute", label: "15 min" }, { value: "60minute", label: "1 hour" }, { value: "day", label: "Daily" }]} />
          {k.error && !cs.length ? <div className="note warn">Kite candles: {String(k.error.message || k.error)}</div> : !cs.length ? <Loading what="candles" /> : (
            <>
              <TvChart height={240} title="Price" series={[{ id: "c", type: "candlestick", data: cs.map((x) => ({ time: iv === "day" ? new Date(x.t + 19800_000).toISOString().slice(0, 10) : chartTime(x.t), open: x.o, high: x.h, low: x.l, close: x.c })) }]} />
              <TvChart height={140} title="Open interest" series={[{ id: "oi", type: "line", data: lineData(cs.map((x) => (iv === "day" ? new Date(x.t + 19800_000).toISOString().slice(0, 10) : chartTime(x.t))), cs.map((x) => x.oi)), options: { color: "#7c3aed" } }, { id: "v", type: "histogram", data: lineData(cs.map((x) => (iv === "day" ? new Date(x.t + 19800_000).toISOString().slice(0, 10) : chartTime(x.t))), cs.map((x) => x.v)), options: { color: "rgba(100,116,139,0.45)", priceScaleId: "vol" } }]} />
            </>
          )}
          <p className="legend-note">Kite historical candles with open interest (times in IST).</p>
        </div>
      )}
    </div>
  );
}

/** Market tape: large prints, blocks and sweeps, for one underlying or the whole market. */
export function LiveTape({ und = "", onPick }) {
  const st = useLiveStatus();
  const [mode, setMode] = useState("all");
  const [cp, setCp] = useState("");
  const t = usePoll(() => liveApi.tape({ und, limit: 500, blocks: mode === "blocks", cp }), [und, mode, cp], pollMs(st));
  if (t.error && !t.data) return <div className="note warn">{String(t.error.message || t.error)}</div>;
  if (!t.data) return <Loading what="tape" />;
  const { prints, sweeps } = t.data;
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        <Seg value={mode} onChange={setMode} options={[{ value: "all", label: "Large prints" }, { value: "blocks", label: "Blocks" }, { value: "sweeps", label: `Sweeps (${sweeps.length})` }]} />
        {mode !== "sweeps" && <Seg value={cp} onChange={setCp} options={[{ value: "", label: "All" }, { value: "1", label: "Calls" }, { value: "-1", label: "Puts" }]} />}
        <Tag k="est" />
      </div>
      {mode === "sweeps" ? (sweeps.length ? (
        <DataTable compact rows={sweeps.map((s, i) => ({ ...s, id: i }))} exportName="sweeps" columns={[
          { key: "t", label: "Time", value: (s) => s.t1, render: (s) => `${istTime(s.t0)}–${istTime(s.t1)}` }, { key: "u", label: "Underlying", value: (s) => s.und },
          { key: "e", label: "Expiry", value: (s) => s.expiry }, { key: "cp", label: "Type", value: (s) => (s.cp > 0 ? "CE" : "PE") }, { key: "sd", label: "Side", value: (s) => s.side, render: (s) => <Side s={s.side} /> },
          { key: "k", label: "Strikes", value: (s) => s.strikes.join(", ") }, { key: "q", label: "Qty", num: true, value: (s) => s.qty, render: (s) => fn(s.qty, 0) }, { key: "p", label: "Premium", num: true, value: (s) => s.premium, render: (s) => fn(s.premium, 0) },
        ]} />) : <Empty>No sweeps in the last 30 minutes (aggressive prints on 3 or more strikes of one expiry and side within 2 seconds).</Empty>) : prints.length ? (
        <DataTable compact pageSize={60} rows={prints.map((p, i) => ({ ...p, id: `${p.token}-${p.t}-${i}` }))} exportName="tape" onRowClick={onPick ? (p) => onPick(p) : undefined} columns={[
          { key: "t", label: "Time", value: (p) => p.t, render: (p) => istTime(p.t) }, { key: "c", label: "Contract", value: (p) => ctLabel(p) }, { key: "x", label: "Exch", value: (p) => p.exch },
          { key: "px", label: "Price", num: true, value: (p) => p.px, render: (p) => fn(p.px) }, { key: "q", label: "Qty", num: true, value: (p) => p.qty, render: (p) => fn(p.qty, 0) },
          { key: "l", label: "Lots", num: true, value: (p) => p.lots, render: (p) => fn(p.lots, 1) }, { key: "m", label: "Value", num: true, value: (p) => p.money, render: (p) => fn(p.money, 0) },
          { key: "s", label: "Side", value: (p) => p.side, render: (p) => <Side s={p.side} /> }, { key: "b", label: "Block", value: (p) => (p.block ? 1 : 0), render: (p) => (p.block ? <Badge kind="a">block</Badge> : "") },
        ]} />) : <Empty>No large prints yet{anyOpen(st) ? "" : " (markets closed)"}. Prints are recorded on streamed contracts: options of ₹2 lakh premium or more, futures of ₹50 lakh or more, and blocks (50+ lots).</Empty>}
      <p className="legend-note">{t.data.note} Blocks: 50 lots or more, ₹25 lakh of premium (options) or ₹5 crore notional (futures). Value = quantity × price (premium for options, notional for futures).</p>
    </div>
  );
}

/** Today's (or a stored day's) minute series of one underlying: spot / future, PCR, call and put OI, ATM IV. */
export function IntradaySeries({ und }) {
  const st = useLiveStatus();
  const s = usePoll(() => liveApi.series(und), [und], 60000);
  if (!st || !liveReady(st)) return <Empty>The intraday series comes from the live feed, which is not connected yet.</Empty>;
  const pts = s.data?.pts || [];
  if (!pts.length) return <Empty>No intraday points yet for {und}. A point is recorded every minute while its exchange is open.</Empty>;
  const T = pts.map((p) => chartTime(p.t));
  return (
    <div className="stack">
      <div className="card"><div className="h3">Spot and nearest future</div><TvChart height={200} series={[{ id: "s", type: "line", data: lineData(T, pts.map((p) => p.spot)), options: { color: "#2563eb" } }, { id: "f", type: "line", data: lineData(T, pts.map((p) => p.fut)), options: { color: "#d97706" } }]} hoverNames /></div>
      <div className="card"><div className="h3">PCR (OI and volume)</div><TvChart height={180} series={[{ id: "po", type: "line", data: lineData(T, pts.map((p) => p.pcrOi)), options: { color: "#16a34a" } }, { id: "pv", type: "line", data: lineData(T, pts.map((p) => p.pcrVol)), options: { color: "#94a3b8" } }]} hoverNames /></div>
      <div className="card"><div className="h3">Call vs put open interest</div><TvChart height={180} series={[{ id: "c", type: "line", data: lineData(T, pts.map((p) => p.ceOi)), options: { color: "#dc2626" } }, { id: "p", type: "line", data: lineData(T, pts.map((p) => p.peOi)), options: { color: "#16a34a" } }]} hoverNames /></div>
      <div className="card"><div className="h3">ATM implied volatility (nearest expiry, %)</div><TvChart height={160} series={[{ id: "iv", type: "line", data: lineData(T, pts.map((p) => (p.atmIv != null ? p.atmIv * 100 : null))), options: { color: "#7c3aed" } }]} /></div>
      <p className="legend-note">One point a minute from the live feed (IST). OI totals cover every listed strike and expiry; PCR = put / call. ATM IV: Black-76 on the forward, average of the call and put nearest the spot. <Tag k="calc" /></p>
    </div>
  );
}

/** Every future on every exchange Kite carries, live. */
export function LiveFuturesBoard() {
  const st = useLiveStatus();
  const f = usePoll(() => liveApi.futures(), [], pollMs(st));
  const [ex, setEx] = useState("");
  const [near, setNear] = useState(true);
  const [sel, setSel] = useState(null);
  const rows = useMemo(() => {
    let r = f.data || [];
    if (ex) r = r.filter((x) => x.exch === ex);
    if (near) { const seen = new Set(); r = r.slice().sort((a, b) => (a.expiry < b.expiry ? -1 : 1)).filter((x) => (seen.has(x.und) ? false : (seen.add(x.und), true))); }
    return r.map((x) => ({ ...x, id: x.token, build: buildUp(x) }));
  }, [f.data, ex, near]);
  if (f.error && !f.data) return <div className="note warn">{String(f.error.message || f.error)}</div>;
  if (!f.data) return <Loading what="live futures" />;
  return (
    <div className="stack">
      <div className="row wrap" style={{ gap: 10 }}>
        <Select value={ex} onChange={setEx} label="Exchange" options={[{ value: "", label: "All exchanges" }, ...Object.entries(EXCH_NAME).map(([value, label]) => ({ value, label }))]} />
        <Seg value={near ? 1 : 0} onChange={(v) => setNear(!!v)} options={[{ value: 1, label: "Nearest expiry" }, { value: 0, label: "Every expiry" }]} />
        <span className="small muted">{rows.length.toLocaleString("en-IN")} contracts</span>
      </div>
      {sel && <ContractPanel token={sel} onClose={() => setSel(null)} />}
      <DataTable compact pageSize={100} rows={rows} exportName="live-futures" onRowClick={(r) => setSel(r.token)} selectedId={sel} initialSort={{ key: "vv", dir: "desc" }} columns={[
        { key: "u", label: "Underlying", value: (r) => r.und, render: (r) => (r.exch === "NFO" ? <a href={href("dfut", { und: r.und })} onClick={(e) => e.stopPropagation()}>{r.und}</a> : r.und) },
        { key: "x", label: "Exch", value: (r) => r.exch }, { key: "e", label: "Expiry", value: (r) => r.expiry },
        { key: "p", label: "Last", num: true, value: (r) => r.ltp, render: (r) => fn(r.ltp) }, { key: "c", label: "Chg", num: true, value: (r) => r.chg, render: (r) => <FP v={r.chg} d={2} /> },
        { key: "bid", label: "Bid", num: true, value: (r) => r.bid, render: (r) => fn(r.bid) }, { key: "ask", label: "Ask", num: true, value: (r) => r.ask, render: (r) => fn(r.ask) },
        { key: "sp", label: "Spot", num: true, value: (r) => r.spot, render: (r) => fn(r.spot) }, { key: "b", label: "Basis", num: true, value: (r) => r.basis, render: (r) => <FP v={r.basis} d={2} /> },
        { key: "v", label: "Volume", num: true, value: (r) => r.vol, render: (r) => fn(r.vol, 0) }, { key: "vv", label: "Value traded", num: true, value: (r) => (r.vol || 0) * (r.atp || r.ltp || 0), render: (r) => fn((r.vol || 0) * (r.atp || r.ltp || 0), 0) },
        { key: "oi", label: "OI", num: true, value: (r) => r.oi, render: (r) => fn(r.oi, 0) }, { key: "co", label: "OI chg", num: true, value: (r) => r.chgOi, render: (r) => <span className={r.chgOi > 0 ? "pos" : r.chgOi < 0 ? "neg" : ""}>{fn(r.chgOi, 0)}</span> },
        { key: "bu", label: "Build-up", value: (r) => r.build, render: (r) => (r.build ? <Badge kind={/long build|short cover/i.test(r.build) ? "g" : "r"}>{r.build}</Badge> : "") },
        { key: "hl", label: "Day range", value: (r) => r.high, render: (r) => `${fn(r.low)}–${fn(r.high)}` }, { key: "lt", label: "Last trade", value: (r) => r.ltt, render: (r) => istTime(r.ltt) },
        { key: "st", label: "Feed", value: (r) => (r.streamed ? 1 : 0), render: (r) => <span className="small muted">{r.streamed ? "stream" : "sweep"}</span> },
      ]} />
      <p className="legend-note">Every listed future on NSE F&O, BSE F&O, MCX and currency, live from Kite. Basis = future / spot − 1 (MCX and currency have no cash market here, so no basis). Build-up compares today's price change with today's OI change against the previous close's OI: an interpretation. Click a row for depth, trades and the minute chart.</p>
    </div>
  );
}
function buildUp(r) {
  if (r.chg == null || r.chgOi == null || !r.chgOi) return "";
  return r.chg >= 0 ? (r.chgOi > 0 ? "Long build-up" : "Short covering") : r.chgOi > 0 ? "Short build-up" : "Long unwinding";
}

/** Contracts with unusual live activity: volume against OI, premium traded, OI jumps. */
export function LiveUnusual({ onPick }) {
  const st = useLiveStatus();
  const [ex, setEx] = useState("");
  const u = usePoll(() => liveApi.unusual(ex), [ex], anyOpen(st) ? 15000 : 120000);
  if (u.error && !u.data) return <div className="note warn">{String(u.error.message || u.error)}</div>;
  if (!u.data) return <Loading what="live unusual activity" />;
  return (
    <div className="stack">
      <Select value={ex} onChange={setEx} label="Exchange" options={[{ value: "", label: "All exchanges" }, ...Object.entries(EXCH_NAME).map(([value, label]) => ({ value, label }))]} />
      <DataTable compact pageSize={60} rows={u.data.map((x) => ({ ...x, id: x.token }))} exportName="live-unusual" onRowClick={onPick ? (x) => onPick(x) : undefined} columns={[
        { key: "u", label: "Underlying", value: (x) => x.und, render: (x) => <a href={href("dchain", { und: x.und })} onClick={(e) => e.stopPropagation()}>{x.und}</a> },
        { key: "c", label: "Contract", value: (x) => `${x.expiry} ${x.strike} ${x.cp > 0 ? "CE" : "PE"}` }, { key: "m", label: "Strike vs spot", num: true, value: (x) => x.moneyness, render: (x) => <FP v={x.moneyness} d={1} /> },
        { key: "px", label: "Last", num: true, value: (x) => x.px, render: (x) => fn(x.px) }, { key: "v", label: "Volume", num: true, value: (x) => x.vol, render: (x) => fn(x.vol, 0) },
        { key: "oi", label: "OI", num: true, value: (x) => x.oi, render: (x) => fn(x.oi, 0) }, { key: "co", label: "OI chg", num: true, value: (x) => x.chgOi, render: (x) => fn(x.chgOi, 0) },
        { key: "vo", label: "Vol / OI", num: true, value: (x) => x.volOi, render: (x) => (x.volOi != null ? x.volOi.toFixed(2) : "—") }, { key: "p", label: "Premium traded", num: true, value: (x) => x.premium, render: (x) => fn(x.premium, 0) },
        { key: "w", label: "Why listed", value: (x) => x.why.join("; ") },
      ]} />
      <p className="legend-note">Live: options with volume at least equal to their open interest, ₹10 lakh or more of premium traded, or open interest up or down by half since the previous close. A ranking of activity, not a signal. <Tag k="calc" /></p>
    </div>
  );
}

/** Live headline numbers of the index underlyings on every exchange. */
export function LiveIndexStrip() {
  const st = useLiveStatus();
  const u = usePoll(() => (liveReady(st) ? liveApi.underlyings() : Promise.resolve(null)), [liveReady(st)], pollMs(st));
  const list = (u.data || []).filter((x) => x.kind === "index" || ["MCX:CRUDEOIL", "MCX:GOLD", "MCX:SILVER", "MCX:NATURALGAS", "CDS:USDINR"].includes(x.und));
  if (!list.length) return null;
  const order = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "NIFTYNXT50", "BFO:SENSEX", "BFO:BANKEX", "BFO:SENSEX50", "MCX:CRUDEOIL", "MCX:NATURALGAS", "MCX:GOLD", "MCX:SILVER", "CDS:USDINR"];
  const at = (u) => { const i = order.indexOf(u); return i < 0 ? 99 : i; };
  list.sort((a, b) => at(a.und) - at(b.und));
  return (
    <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
      {list.map((x) => (
        <a key={x.und} className="card" href={href("dchain", { und: x.und })} style={{ textDecoration: "none", color: "inherit" }}>
          <div className="row" style={{ justifyContent: "space-between" }}><b>{x.und.replace(/^[A-Z]+:/, "")}</b><span className="small muted">{EXCH_NAME[x.exch]}</span></div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{fn(x.spot)} <span style={{ fontSize: 13 }}><FP v={x.spotChg} d={2} /></span></div>
          <div className="small muted">Fut {fn(x.fut)} (<FP v={x.futChg} d={2} />){x.basis != null ? <> · basis <FP v={x.basis} d={2} /></> : null}</div>
          <div className="small">PCR {x.pcrOi?.toFixed(2) ?? "—"} · ATM IV {fiv(x.atmIv)} · ATM {x.atmStrike ?? "—"}</div>
          <div className="small muted">Call OI chg {fn(x.ceChgOi, 0)} · Put OI chg {fn(x.peChgOi, 0)}</div>
        </a>
      ))}
    </div>
  );
}

/** Every live underlying, all exchanges (for the option chain picker and the dashboard). */
export function LiveUnderlyingsTable() {
  const st = useLiveStatus();
  const u = usePoll(() => (liveReady(st) ? liveApi.underlyings() : Promise.resolve([])), [liveReady(st)], pollMs(st) * 2);
  const [ex, setEx] = useState("");
  if (!u.data?.length) return <Empty>Live underlyings appear once the feed is connected.</Empty>;
  const rows = u.data.filter((x) => !ex || x.exch === ex).map((x) => ({ ...x, id: x.und }));
  return (
    <div className="stack">
      <Select value={ex} onChange={setEx} label="Exchange" options={[{ value: "", label: "All exchanges" }, ...Object.entries(EXCH_NAME).map(([value, label]) => ({ value, label }))]} />
      <DataTable compact pageSize={100} rows={rows} exportName="live-underlyings" initialSort={{ key: "ov", dir: "desc" }} columns={[
        { key: "u", label: "Underlying", value: (x) => x.und, render: (x) => <a href={href("dchain", { und: x.und })}>{x.und}</a> }, { key: "x", label: "Exch", value: (x) => x.exch }, { key: "k", label: "Kind", value: (x) => x.kind },
        { key: "s", label: "Spot", num: true, value: (x) => x.spot, render: (x) => fn(x.spot) }, { key: "sc", label: "Chg", num: true, value: (x) => x.spotChg, render: (x) => <FP v={x.spotChg} d={2} /> },
        { key: "f", label: "Future", num: true, value: (x) => x.fut, render: (x) => fn(x.fut) }, { key: "b", label: "Basis", num: true, value: (x) => x.basis, render: (x) => <FP v={x.basis} d={2} /> },
        { key: "fo", label: "Fut OI chg", num: true, value: (x) => x.futChgOi, render: (x) => fn(x.futChgOi, 0) },
        { key: "p", label: "PCR OI", num: true, value: (x) => x.pcrOi, render: (x) => x.pcrOi?.toFixed(2) ?? "—" }, { key: "pv", label: "PCR vol", num: true, value: (x) => x.pcrVol, render: (x) => x.pcrVol?.toFixed(2) ?? "—" },
        { key: "iv", label: "ATM IV", num: true, value: (x) => x.atmIv, render: (x) => fiv(x.atmIv) }, { key: "ov", label: "Option volume", num: true, value: (x) => (x.ceVol || 0) + (x.peVol || 0), render: (x) => fn((x.ceVol || 0) + (x.peVol || 0), 0) },
        { key: "cc", label: "Call OI chg", num: true, value: (x) => x.ceChgOi, render: (x) => fn(x.ceChgOi, 0) }, { key: "pc", label: "Put OI chg", num: true, value: (x) => x.peChgOi, render: (x) => fn(x.peChgOi, 0) },
        { key: "n", label: "Contracts", num: true, value: (x) => x.contracts },
      ]} />
    </div>
  );
}
