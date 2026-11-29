// Live price, market badge and intraday chart (India: Zerodha Kite via india-live; US: Massive via us-live).
import { useEffect, useMemo, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useLiveQuotes, fmtClock, MARKET_TZ } from "../lib/live.js";
import { marketOf, INTRADAY_TFS } from "../../engine/intraday.js";
import { usePersistent } from "../lib/storage.js";
import { TvChart, ChartSync } from "./TvChart.jsx";
import { Seg } from "./ui.jsx";
import { signClass } from "../lib/format.js";
import { useIndSettings } from "../lib/indSettings.js";

const n2 = (v) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`);

/** "● LIVE" while the stock's market is open and its feed is fresh; else when the last price is from. */
export function MarketBadge({ market, state, asOf }) {
  if (!market) return null;
  if (state?.live) return <span className="live-badge on" title={`Live: ${state.feed}`}>● LIVE</span>;
  if (state?.open) return <span className="live-badge stale" title="The market is open but the feed has not updated for 3 minutes">● DELAYED</span>;
  return <span className="live-badge off" title={state?.feed || ""}>Closed{asOf ? ` · ${fmtClock(asOf, MARKET_TZ[market])}` : ""}</span>;
}

/** Last price, change and volume for one security (nothing for markets without a live feed). */
export function LiveQuote({ sec, compact = false }) {
  const market = marketOf(sec);
  const { quotes, markets } = useLiveQuotes(market && SERVER_ON ? [sec.id] : []);
  const q = quotes[sec?.id];
  if (!market || !q) return null;
  const st = markets?.[market];
  if (compact) return <span className="live-q"><b className="mono">{n2(q.price)}</b> <span className={signClass(q.changePct)}>{pct(q.changePct)}</span></span>;
  return (
    <div className="live-strip">
      <span className="lp mono">{q.currency === "INR" ? "₹" : q.currency === "USD" ? "$" : ""}{n2(q.price)}</span>
      <span className={`mono ${signClass(q.change)}`}>{q.change != null ? `${q.change > 0 ? "+" : ""}${n2(q.change)}` : ""} ({pct(q.changePct)})</span>
      {q.volume != null && <span className="small muted">Vol {Math.round(q.volume).toLocaleString("en-IN")}{market === "IN" ? " (NSE + BSE)" : ""}</span>}
      {q.prevClose != null && <span className="small muted">Prev close {n2(q.prevClose)}</span>}
      <MarketBadge market={market} state={st} asOf={q.asOf} />
    </div>
  );
}

const TF_LABEL = { 1: "1m", 3: "3m", 5: "5m", 15: "15m", 30: "30m", 60: "1h" };

/** Intraday candles + volume for the current and recent sessions, refreshed every 15 s while the market is live. */
export function IntradayChart({ sec, height = 280 }) {
  const market = marketOf(sec);
  const [tf, setTf] = usePersistent("intraday.tf", 5);
  const [days, setDays] = usePersistent("intraday.days", 1);
  const [res, setRes] = useState({ id: null, data: null, err: null });
  const [sync] = useState(() => new ChartSync());
  const id = sec?.id;
  useEffect(() => {
    if (!market || !SERVER_ON || !id) return undefined;
    let on = true;
    const load = () => api("GET", `/api/live/bars?id=${id}&tf=${tf}&days=${days}`)
      .then((d) => { if (on) setRes({ id, data: d, err: null }); })
      .catch((e) => { if (on) setRes((r) => ({ id, data: r.id === id ? r.data : null, err: e.message })); });
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 15_000);
    return () => { on = false; clearInterval(t); };
  }, [id, tf, days, market]);
  const data = res.id === id ? res.data : null;
  const [ind] = useIndSettings();
  const colors = ind.colors;
  const series = useMemo(() => {
    const b = data?.bars || [];
    return {
      price: [{ type: "candles", data: b.map((x) => ({ time: x.time, open: x.open, high: x.high, low: x.low, close: x.close })), options: { upColor: colors.up, downColor: colors.down, borderVisible: false, wickUpColor: colors.up, wickDownColor: colors.down } }],
      vol: [{ type: "histogram", data: b.map((x, i) => ({ time: x.time, value: x.volume, color: (i && x.close >= b[i - 1].close ? colors.up : colors.down) + "99" })), options: { priceFormat: { type: "volume" } } }],
    };
  }, [data, colors.up, colors.down]);
  if (!market) return null;
  if (!SERVER_ON) return <div className="small muted">Intraday bars need the TA server.</div>;
  const timeOpts = (c) => { try { c.applyOptions({ timeScale: { timeVisible: true, secondsVisible: false } }); } catch { /* removed */ } };
  const bars = data?.bars || [];
  return (
    <div className="card tight">
      <div className="row between" style={{ padding: "0 4px 4px" }}>
        <span className="small muted">Intraday · {market === "IN" ? "NSE / BSE · Zerodha Kite feed · IST" : "US · Massive feed · New York time"}{data?.sessions?.length ? ` · ${data.sessions.join(", ")}` : ""}</span>
        <span className="row" style={{ gap: 6 }}>
          <Seg value={Number(tf)} options={INTRADAY_TFS.map((t) => ({ value: t, label: TF_LABEL[t] }))} onChange={setTf} />
          <Seg value={Number(days)} options={[{ value: 1, label: "Today" }, { value: 2, label: "2 days" }, { value: 3, label: "3 days" }]} onChange={setDays} />
        </span>
      </div>
      {res.err && !bars.length ? <div className="note warn">{res.err}</div>
        : !bars.length ? <div className="empty" style={{ minHeight: 120 }}>No intraday bars yet. They build from the live feed during market hours ({market === "IN" ? "09:15-15:30 IST" : "09:30-16:00 New York"}) and the last three sessions are kept.</div>
          : <>
            <TvChart height={height} series={series.price} sync={sync} onReady={timeOpts} rangeKey={`${id}:${tf}:${days}`} />
            <TvChart height={80} series={series.vol} sync={sync} onReady={timeOpts} rangeKey={`${id}:${tf}:${days}:v`} />
          </>}
      <div className="small muted" style={{ padding: "4px 4px 0" }}>Bars are built from the feed's once-a-second prices, so a spike shorter than that can be missed; volume is the change in the exchange's cumulative day volume{market === "IN" ? " (NSE + BSE)" : ""}.</div>
    </div>
  );
}
