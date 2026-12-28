import { Comments } from "../components/Comments.jsx";
import { IndustryTags } from "../components/PeerTags.jsx";
import { SixPillars, MomentumRead } from "../components/ScoreReads.jsx";
import { CompanyCalls } from "../components/CallHub.jsx";
import { Concalls } from "../components/Interviews.jsx";
import { CompanyCard, OfficialLink } from "../components/CompanyCard.jsx";
import { CompanyReports } from "./AiReports.jsx";
import { StatementsCard } from "../components/HoldingPanel.jsx";
import { FundPerformancePanel } from "../components/FundPerformance.jsx";
import { indiaAum, aumText } from "../lib/etfAum.js";
import { glocomHidden } from "../lib/audience.js";
import { isHidden } from "../lib/features.js";
import { TechnicalRatingPanel } from "../components/TechnicalRating.jsx";
import { CHART_TFS } from "../../engine/calendar.js";
// Security page: bottom-up entry point. Every parent (sector, cap segment,
// country, region, global) is one click away, with the stock's full technical,
// relative, Weight Watcher, fundamental and score picture.
import { useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { href, navigate } from "../lib/router.js";
import { InWords } from "../components/PlainIntro.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { stockReading } from "../../engine/plainReading.js";
import { PageHead, Badge, Pct, Loading, Seg, Select, STAGE_BADGE, TREND_BADGE, Kpi, Tabs } from "../components/ui.jsx";
import { CompanyNews } from "../components/CompanyNews.jsx";
import { TvChart, ChartSync } from "../components/TvChart.jsx";
import { WeinsteinPanel } from "../components/WeinsteinPanel.jsx";
import { LiveQuote, IntradayChart } from "../components/Live.jsx";
import { loadInstrument, alignCurrency, stockBenchmark } from "../lib/series.js";
import { aggregate, rsc, rsi as rsiCalc } from "../../engine/indicators.js";
import { movingAverage } from "../../engine/studies.js";
import { useStockDraw, StockDrawBar } from "../components/StockDraw.jsx";
import { DrawShapes } from "../components/DrawShapes.jsx";
import { ChartLayoutToggle } from "../components/ChartLayoutToggle.jsx";
import { isInhouse } from "../lib/audience.js";
import { useIndSettings } from "../lib/indSettings.js";
import { studyOverlays, drawingOverlays, lineDrawings } from "../lib/chartOverlays.js";
import { StudiesPanel } from "../components/ChartLabPanels.jsx";
import { StudyPane } from "../components/AnalystPane.jsx";
import { usePaneOrder } from "../lib/paneOrder.js";
import { useOverlayAll, overlaySpecs, splitOverlay, mergePanes, usePanelMode } from "../lib/overlayPanes.js";
import { useLiveLine } from "../lib/livePrice.js";
import { useExchange } from "../lib/exchangePref.js";
import { ExchangePicker } from "../components/ExchangePicker.jsx";
import { StudySets } from "../components/StudySets.jsx";
import { StockOverview } from "../components/StockOverview.jsx";
import { HeroFundamentals } from "../components/HeroFundamentals.jsx";
import { CompanyFinancials } from "../components/CompanyFinancials.jsx";
import { FundCharts } from "../components/FundCharts.jsx";
import { StockChecks } from "../components/StockChecks.jsx";
import { StockResults } from "../components/ResultCards.jsx";
import { PeerComparison } from "../components/HoldingPanel.jsx";
import { EVENT_LABEL } from "../../engine/signals.js";
import { WW_TREND_LABEL } from "../../engine/weightWatcher.js";
import { Explain } from "./Scores.jsx";
import { NoteBox } from "./Notes.jsx";
import { usePersistent } from "../lib/storage.js";
import { setAgentContext } from "../components/AgentPanel.jsx";
import { fmtInr, fmtInrUnit, fmtMoney, fmtNum } from "../lib/format.js";
import { GBadge, Jump } from "../components/glocomUi.jsx";
import { ETI_CHARACTERISTICS, groupEti } from "../../engine/eti.js";
import { Ic } from "../components/Ic.jsx";

const VIEWS = [["tf", "Techno-Fundamental", "Chart and company figures side by side"], ["fa", "Fundamental Analysis", "Company, financial statements, valuation and peers"], ["ta", "Technical Analysis", "Charts, indicators, rating and relative strength"]];


// The chart opens on the last year of daily candles (3 years weekly, 10 years monthly, 20 years quarterly; longer periods
// show everything). The whole history is still loaded: scroll or zoom out to see it.
const OPEN_YEARS = { D: 1, W: 3, M: 10, Q: 20 };
function openRange(bars, tf) {
  const yrs = OPEN_YEARS[tf]; const t = bars?.time; if (!yrs || !t?.length) return undefined;
  const end = t[t.length - 1], from = `${+end.slice(0, 4) - yrs}${end.slice(4)}`;
  return from <= t[0] ? undefined : { from, to: end };
}

export default function Stock({ route }) {
  const d = useData();
  const id = route.args[0];
  const sec = d.secById.get(id);
  const exch = useExchange(sec);
  useEffect(() => { if (sec) setAgentContext({ page: "stock", instrumentId: id, symbol: sec.symbol, name: sec.name }); return () => setAgentContext(null); }, [id, sec]);
  const [tf, setTf] = useState("D");
  const [ind] = useIndSettings();
  const [ovl] = useOverlayAll();
  const [panelMode] = usePanelMode();
  const [wls, setWls] = usePersistent("watchlists", {});
  const [sync] = useState(() => new ChartSync());
  // the price chart starts bare; indicators are added from the dropdown and saved for this person (synced to the account)
  const [studies, setStudies] = usePersistent("stock.studies", {});
  const [tab, setTab] = usePersistent("stock.tab", "fin");
  const [view, setView] = usePersistent("stock.view", "tf");
  // a link may ask for a view (?view=tf from the home price chart, owner 2026-12-11)
  const askedView = ["tf", "fa", "ta"].includes(route?.query?.view) ? route.query.view : null;
  useEffect(() => { if (askedView && askedView !== view) setView(askedView); }, [askedView]); // eslint-disable-line react-hooks/exhaustive-deps
  // and a tab (?tab=weinstein from the Weinstein screen)
  const askedTab = route?.query?.tab || null;
  useEffect(() => { if (askedTab && askedTab !== tab) setTab(askedTab); }, [askedTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const [layout, setLayout] = usePersistent("stock.layout", "split");
  const [showInd, setShowInd] = useState(false);
  const [mode, setMode] = useState("price");
  const { data, loading } = useAsync(async () => {
    const [snap, inst, events] = await Promise.all([d.api.snapshot(id), loadInstrument(d.api, { kind: "sec", id }, d), d.api.events(id)]);
    const ww = snap?.ww?.parentKey ? await d.api.ww(snap.ww.parentKey, "stock") : null;
    // the stock's benchmark (BSE 500 / S&P 500 / country index), so indicators can take RSC as their input
    const bRef = stockBenchmark(d.secById.get(id), d.secs);
    const bench = inst && bRef ? await loadInstrument(d.api, bRef, d).catch(() => null) : null;
    const aligned = inst && bench ? await alignCurrency(d.api, inst, bench).catch(() => null) : null;
    return { snap, inst, events, ww, bench, aligned };
  }, [id, exch.key]);

  const draw = useStockDraw(id);
  const charts = useMemo(() => {
    if (!data?.inst) return null;
    const b0 = aggregate({ ...data.inst, volume: data.inst.volume || data.inst.close.map(() => 0) }, tf);
    let b = b0;
    if (data.bench && data.aligned) { const r = rsc(data.inst.time, data.aligned.a, data.bench.time, data.aligned.b, tf, ind.rscBase); const m = new Map(r.time.map((x, i) => [x, r.value[i]])); b = { ...b0, rsc: b0.time.map((x) => m.get(x) ?? null) }; }
    const markers = [];
    const so = studyOverlays(b, studies, tf);
    markers.push(...(so.markers || []));
    // the drawings saved for this stock (Chart lab and here are one list)
    const dw = drawingOverlays(b, draw.list), ln = lineDrawings(b, draw.list, ind.colors.drawing);
    markers.push(...dw.markers, ...ln.markers);
    const levels = [...so.levels, ...dw.levels, ...ln.levels];
    // averages of RSI / RSC (Alok Sir, Dec 2026): the Stock page has no RSI pane of its own, so each source gets one, with its averages on it
    const mk = (t, base, ma) => ({ key: `avg-${t}`, title: `${t === "rsi" ? "RSI (14)" : "RSC"} with averages`, specs: [
      { type: "line", data: b.time.map((x, i) => ({ time: x, value: base[i] })).filter((x) => Number.isFinite(x.value)), options: { color: "#64748b", lineWidth: 1, lastValueVisible: false, priceLineVisible: false, title: t.toUpperCase() } },
      ...ma.map((m) => ({ type: "line", data: movingAverage(m.kind, base, m.n).map((v, i) => ({ time: b.time[i], value: v })).filter((x) => Number.isFinite(x.value)), options: { color: m.color, lineWidth: m.width || 2, lastValueVisible: false, priceLineVisible: false, title: `${m.kind} ${m.n}` } })) ] });
    const avgPanes = [];
    const pm = so.paneMas || [];
    if (pm.some((m) => m.src === "rsi")) avgPanes.push(mk("rsi", rsiCalc(b.close, 14), pm.filter((m) => m.src === "rsi")));
    if (pm.some((m) => m.src === "rsc") && Array.isArray(b.rsc)) avgPanes.push(mk("rsc", b.rsc, pm.filter((m) => m.src === "rsc")));
    markers.sort((x, y) => (x.time < y.time ? -1 : 1));
    return {
      bars: b,
      price: [
        { type: "candles", data: b.time.map((t, i) => ({ time: t, open: b.open[i], high: b.high[i], low: b.low[i], close: b.close[i] })), options: { upColor: ind.colors.up, downColor: ind.colors.down, borderVisible: false, wickUpColor: ind.colors.up, wickDownColor: ind.colors.down }, markers, ...(levels.length ? { priceLines: levels.map((l) => ({ price: l.price, color: l.color, title: l.title || "" })) } : {}) },
        ...so.price, ...dw.price, ...ln.price,
        ...overlaySpecs(splitOverlay([...so.panes, ...avgPanes], ovl).over),
      ],
      panes: mergePanes(splitOverlay([...so.panes, ...avgPanes], ovl).rest, panelMode), notes: [...so.notes, ...dw.notes],
      vol: [{ type: "histogram", data: b.time.map((t, i) => ({ time: t, value: b.volume[i], color: (i && b.close[i] >= b.close[i - 1] ? ind.colors.up : ind.colors.down) + "99" })), options: { priceFormat: { type: "volume" } } }],
    };
  }, [data, tf, ind, studies, ovl, panelMode, draw.list]);
  const paneOrd = usePaneOrder("stock");
  const liveLine = useLiveLine(sec);
  const paneList = charts ? paneOrd.apply(charts.panes) : [];
  const wwChild = data?.ww?.children.find((c) => c.key === id);

  if (!sec) return <div className="card stack"><h2 style={{ margin: 0 }}>Which company?</h2><p className="muted" style={{ margin: 0 }}>{id ? "We do not have this one, or its link is old. " : ""}Type a name or symbol, for example Reliance or TCS.</p><InstrumentPicker value={null} secOnly width={320} placeholder="Search a company, ETF or index" onChange={(v) => { const x = v?.id || v; if (x) navigate(`stock/${String(x).replace(/^s:/, "")}`); }} /></div>;
  // sections below Overview, one at a time; a stock has them all, other instruments only the ones that apply
  const isStock = sec.assetClass === "Stock";
  // Three ways to read a security (Shankar Sir, Dec 2026): Fundamental, Technical, or both together (Techno-Fundamental:
  // chart and company figures side by side). Each has its own tabs; planned tabs show "Coming soon".
  const curView = view === "fa" && !isStock ? "ta" : view;
  const TABS = {
    fa: [["fin", "Financial analysis"], ["card", "Company card"], ["results", "Results & events"], ["calls", "Concall summary"], ["aireads", "AI reports"], ["desc", "Overview"], ["peers", "Relative valuation (peers)"], ["fcharts", "Fundamentals charts"], ["checks", "Checks: red flags, scores, pledge, delivery"], ["news", "Real-time news"], ["score", "Scores & fundamentals"], ["consensus", "Earnings consensus estimates", true], ["notes", "Notes"]],
    ta: [["tech", "Technical rating & states"], ["weinstein", "Weinstein Stage & Mansfield RS"], ["inflect", "Inflections"], ["score", "Scores & fundamentals"], ["news", "Real-time news"], ["notes", "Notes"]],
    tf: [...(isStock ? [["fin", "Financial analysis"], ["card", "Company card"], ["results", "Results & events"], ["calls", "Concall summary"], ["aireads", "AI reports"], ["peers", "Relative valuation (peers)"], ["fcharts", "Fundamentals charts"], ["checks", "Checks: red flags, scores, pledge, delivery"]] : []), ["tech", "Technical rating & states"], ["weinstein", "Weinstein Stage & Mansfield RS"], ["news", "Real-time news"], ["score", "Scores & fundamentals"], ["inflect", "Inflections"], ["consensus", "Earnings consensus estimates", true], ["notes", "Notes"]],
  };
  const tabs = TABS[curView].filter(([k]) => (!["results", "calls", "aireads"].includes(k) || sec.country === "India") && (isStock || !["desc", "fin", "card", "peers", "fcharts", "checks", "consensus", "calls", "results", "aireads"].includes(k)));
  const curTab = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];
  const sn = data?.snap?.snap;
  const inList = (k) => wls[k]?.ids.includes(id);
  return (
    <div className="stack">
      <div className="stock-hero card">
        <div className="sh-main">
          <h1 className="sh-title"><span className="sh-sym">{sec.symbol}</span> {sec.name}</h1>
          <div className="sh-tags">
            {(exch.chosen || sec.exchange) && <span className="sh-tag" title="Exchange the charts use">{exch.chosen || sec.exchange}</span>}
            <span className="sh-tag" title="Asset class">{sec.assetClass || "Stock"}</span>
            {sec.isin && <span className="sh-tag mono" title="ISIN (international security number)">ISIN {sec.isin}</span>}
            <span className="sh-tag" title="Country · currency">{sec.country}{sec.currency ? ` · ${sec.currency}` : ""}</span>
          </div>
          <div className="sh-class small">
            <span><span className="muted">Sector</span> <b>{sec.sector || "—"}</b></span>
            <span><span className="muted">Industry</span> <b>{sec.industryGroup || "—"}</b></span>
            {sec.subIndustry && <span><span className="muted">Sub-industry</span> <b>{sec.subIndustry}</b></span>}
            <span><CapLine sec={sec} /></span>
          </div>
          <div className="small"><span className="crumbs">
        <a href={href("explorer")}>Global</a><span className="sep">›</span><a href={href("explorer", { region: sec.region })}>{sec.region}</a><span className="sep">›</span>
        <a href={href("explorer", { region: sec.region, country: sec.country })}>{sec.country}</a>{sec.capSegment && <><span className="sep">›</span><a href={href("explorer", { region: sec.region, country: sec.country, cap: sec.capSegment })}>{sec.capSegment} Cap</a></>}
        <span className="sep">›</span><a href={href("explorer", { region: sec.region, country: sec.country, sector: sec.sector })}>{sec.sector}</a><span className="sep">›</span>
        <a href={href("explorer", { region: sec.region, country: sec.country, sector: sec.sector, ig: sec.industryGroup })}>{sec.industryGroup}</a></span></div>
        </div>
        {isStock && data?.inst ? <StockOverview variant="hero" sec={sec} inst={data.inst} snap={sn} /> : <HeroFundamentals sec={sec} />}
        <div className="sh-actions">
          <a className="btn primary" href={href(`chart/${id}`)} title="Open the chart lab for this stock"><Ic n="chart" /> Chart</a>
          <a className="btn" href={href(`tiles?inst=${encodeURIComponent(`s:${id}`)}`)} title="This stock on several tiles: change the stock or the period of each tile on its own"><Ic n="grid" /> Multi-Chart</a>
          {isInhouse() && <Select value="" options={[["RSIMMA", "RSIMMA"], ["RSIACC", "RSIACC"], ["RSCMMA", "RSCMMA (vs benchmark)"], ["RSCACC", "RSCACC (vs benchmark)"]].map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => v && navigate(`screens/${v}/${id}`)} allowEmpty="Analyst screens…" />}
          <Select value="" options={Object.entries(wls).map(([k, v]) => ({ value: k, label: `${inList(k) ? "✓ " : ""}${v.name}` }))} onChange={(k) => k && setWls({ ...wls, [k]: { ...wls[k], ids: inList(k) ? wls[k].ids.filter((x) => x !== id) : [...wls[k].ids, id] } })} allowEmpty="+ Watchlist" />
          <a className="btn" href={href("alerts", { q: sec.symbol })} title="Set an alert on this stock"><Ic n="bell" /> Alert</a>
          <button className="btn" onClick={() => setTab("notes")} title="Your research notes on this stock"><Ic n="pen" /> Notes</button>
        </div>
      </div>
      <LiveQuote sec={sec} />
      {sec.dormant && <div className="note warn">No trade in the last 5 sessions (exchange data). Figures are as of the last trade; this stock is not counted in house indices, breadth or back-tests until it trades again.</div>}
      {loading ? <Loading /> : !sn ? <div className="note">No stored analysis for this security (too little history, or not in the latest run).</div> : (
        <>
          <InWords asOf={d.info.asOf} reading={stockReading(d.rowById.get(id)?.flat, sec.country)} />
          {sec.assetClass === "ETF" && <EtfDetails sec={sec} />}
          {sec.assetClass === "ETF" && <FundPerformancePanel sec={sec} />}
          <ExchangePicker sec={sec} ex={exch} inst={data?.inst} />
          <div className="sv-bar" role="tablist" aria-label="Analysis view">
            {VIEWS.filter(([k]) => isStock || k !== "fa").map(([k, l, tip]) => <button key={k} role="tab" aria-selected={curView === k} className={`sv-btn ${curView === k ? "on" : ""}`} onClick={() => setView(k)} title={tip}>{l}</button>)}
            <span className="grow" />
            {curView === "tf" && <span className="seg" title="Chart and fundamentals side by side, or one above the other">{[["split", "Side by side"], ["stack", "Stacked"]].map(([k, l]) => <button key={k} className={layout === k ? "on" : ""} onClick={() => setLayout(k)}>{l}</button>)}</span>}
          </div>
          {curView === "tf" && (
            <div className={`tf-split ${layout === "split" ? "on" : ""}`}>
              <div className="tf-left">
                {!charts ? <div className="note">No price history is stored for this security.</div> : mode === "intraday" ? <><div className="row" style={{ gap: 6 }}><Seg value={mode} options={[{ value: "price", label: "Price chart" }, { value: "intraday", label: "Intraday" }]} onChange={setMode} /></div><IntradayChart sec={sec} /></> : (
          <div className="card tight">
            <div className="row between wrap" style={{ padding: "0 4px 6px", gap: 6 }}>
              <span className="row" style={{ gap: 6 }}><Seg value={mode} options={[{ value: "price", label: "Price chart" }, { value: "intraday", label: "Intraday" }]} onChange={setMode} />
                <button className={`btn sm ${showInd ? "primary" : ""}`} onClick={() => setShowInd((v) => !v)}><Ic n="chart" /> Indicators{Object.values(studies).filter((x) => x?.on).length ? ` (${Object.values(studies).filter((x) => x?.on).length})` : ""}</button>
                <ChartLayoutToggle value={1} onChange={(n) => n > 1 && navigate("tiles", { inst: `s:${id}`, cols: n, tf })} /></span>
              <Seg value={tf} options={CHART_TFS} onChange={setTf} />
            </div>
            <div className="row wrap" style={{ gap: 6, padding: "0 4px 6px" }}><StockDrawBar draw={draw} /></div>
            {showInd && <div className="stack" style={{ gap: 6, padding: "0 4px 8px" }}><div className="row"><StudySets kind="studies" value={studies} onLoad={setStudies} /></div><StudiesPanel studies={studies} onChange={setStudies} /></div>}
            <div style={{ position: "relative", overflow: "hidden", cursor: draw.tool !== "none" ? "crosshair" : undefined }}>
              <TvChart height={380} onReady={draw.onReady} live={liveLine} title={exch.india && exch.chosen ? `${sec.symbol} · ${exch.chosen}` : sec.symbol} series={charts.price} sync={sync} ohlcv={{ name: sec?.symbol || "", tf, bars: charts.bars }} legend visibleRange={openRange(charts.bars, tf)} rangeKey={`${id}:${tf}`} />
              <DrawShapes getChart={draw.getChart} getSeries={draw.getSeries} drawings={draw.list} time={charts.bars.time} dep={`${tf}|${draw.ready}|${curView}|${layout}|${charts.price.length}`} />
            </div>
            <TvChart height={90} series={charts.vol} sync={sync} ohlcv={{ name: sec?.symbol || "", tf, bars: charts.bars }} visibleRange={openRange(charts.bars, tf)} rangeKey={`${id}:${tf}:v`} />
            {paneList.map((pn, pi) => <StudyPane key={pn.key} onMove={paneOrd.mover(paneList, pi)} pane={pn} time={charts.bars.time} last={false} tf={tf} from="" height={pn.shared ? 220 : 120} sync={sync} rangeKey={`${id}:${tf}:${pn.key}`} />)}
            <div className="small muted" style={{ padding: "4px 4px 0" }}>Purple dots = results filed (revenue YoY){data.inst.adjustments?.length ? " · split-adjusted" : ""}{charts.notes.length ? ` · ${charts.notes.join(" ")}` : ""}. Indicators you add here are saved to your account and come back on every stock page.</div>
          </div>)}
                <ReturnsStrip sn={sn} sec={sec} ww={data.snap.ww} />
              </div>
              {isStock && <div className="tf-right"><StockOverview variant="results" sec={sec} inst={data.inst} snap={sn} /></div>}
            </div>)}
          {curView === "ta" && (!charts ? <div className="note">No price history is stored for this security.</div> : mode === "intraday" ? <><div className="row" style={{ gap: 6 }}><Seg value={mode} options={[{ value: "price", label: "Price chart" }, { value: "intraday", label: "Intraday" }]} onChange={setMode} /></div><IntradayChart sec={sec} /></> : (
          <div className="card tight">
            <div className="row between wrap" style={{ padding: "0 4px 6px", gap: 6 }}>
              <span className="row" style={{ gap: 6 }}><Seg value={mode} options={[{ value: "price", label: "Price chart" }, { value: "intraday", label: "Intraday" }]} onChange={setMode} />
                <button className={`btn sm ${showInd ? "primary" : ""}`} onClick={() => setShowInd((v) => !v)}><Ic n="chart" /> Indicators{Object.values(studies).filter((x) => x?.on).length ? ` (${Object.values(studies).filter((x) => x?.on).length})` : ""}</button>
                <ChartLayoutToggle value={1} onChange={(n) => n > 1 && navigate("tiles", { inst: `s:${id}`, cols: n, tf })} /></span>
              <Seg value={tf} options={CHART_TFS} onChange={setTf} />
            </div>
            <div className="row wrap" style={{ gap: 6, padding: "0 4px 6px" }}><StockDrawBar draw={draw} /></div>
            {showInd && <div className="stack" style={{ gap: 6, padding: "0 4px 8px" }}><div className="row"><StudySets kind="studies" value={studies} onLoad={setStudies} /></div><StudiesPanel studies={studies} onChange={setStudies} /></div>}
            <div style={{ position: "relative", overflow: "hidden", cursor: draw.tool !== "none" ? "crosshair" : undefined }}>
              <TvChart height={380} onReady={draw.onReady} live={liveLine} title={exch.india && exch.chosen ? `${sec.symbol} · ${exch.chosen}` : sec.symbol} series={charts.price} sync={sync} ohlcv={{ name: sec?.symbol || "", tf, bars: charts.bars }} legend visibleRange={openRange(charts.bars, tf)} rangeKey={`${id}:${tf}`} />
              <DrawShapes getChart={draw.getChart} getSeries={draw.getSeries} drawings={draw.list} time={charts.bars.time} dep={`${tf}|${draw.ready}|${curView}|${layout}|${charts.price.length}`} />
            </div>
            <TvChart height={90} series={charts.vol} sync={sync} ohlcv={{ name: sec?.symbol || "", tf, bars: charts.bars }} visibleRange={openRange(charts.bars, tf)} rangeKey={`${id}:${tf}:v`} />
            {paneList.map((pn, pi) => <StudyPane key={pn.key} onMove={paneOrd.mover(paneList, pi)} pane={pn} time={charts.bars.time} last={false} tf={tf} from="" height={pn.shared ? 220 : 120} sync={sync} rangeKey={`${id}:${tf}:${pn.key}`} />)}
            <div className="small muted" style={{ padding: "4px 4px 0" }}>Purple dots = results filed (revenue YoY){data.inst.adjustments?.length ? " · split-adjusted" : ""}{charts.notes.length ? ` · ${charts.notes.join(" ")}` : ""}. Indicators you add here are saved to your account and come back on every stock page.</div>
          </div>))}
          {curView === "ta" && <ReturnsStrip sn={sn} sec={sec} ww={data.snap.ww} />}
          {curView === "fa" && isStock && <StockOverview variant="blurb" sec={sec} inst={data?.inst} snap={sn} />}
          <Tabs value={curTab} onChange={setTab} tabs={tabs.map(([k, l, soon]) => ({ value: k, label: l, soon }))} />
          {curView === "fa" && curTab === "desc" && <StockOverview sec={sec} inst={data.inst} snap={sn} />}
          {curTab === "fin" && (sec.country === "India" ? <CompanyFinancials sec={sec} /> : <div className="card"><h3>Fundamentals</h3>{data.snap.f ? <FundamentalsBody f={data.snap.f} /> : <div className="small muted">No fundamental data.</div>}<StatementsCard sec={sec} /></div>)}
          {curTab === "card" && <CompanyCard sec={sec} />}
          {isStock && ["fin", "desc", "fcharts", "checks", "peers", "score"].includes(curTab) && <OfficialLink sec={sec} />}
          {curTab === "fcharts" && <FundCharts sec={sec} />}
          {curTab === "checks" && <StockChecks sec={sec} />}
          {curTab === "results" && <StockResults sec={sec} />}
          {curTab === "peers" && <div className="card"><h3>Peer Comparison</h3><PeerComparison sec={sec} /></div>}
          {curTab === "weinstein" && <WeinsteinPanel sec={sec} daily={data?.inst} />}
          {curTab === "tech" && data?.inst && <TechnicalRatingPanel daily={data.inst} />}
          {curTab === "tech" && <div className="grid g2">
            <div className="card"><h3>Timeframe States</h3>
              <table className="tbl"><thead><tr><th></th><th>Daily</th><th>Weekly</th><th>Monthly</th></tr></thead><tbody>
                {[["MMA", (t) => t?.mma], ["Bull bars", (t) => t?.bullBars], ["RSI / RSI² / RSI³", (t) => (t ? `${t.rsi} / ${t.rsi2} / ${t.rsi3}` : "—")], ["Short MMA spread %", (t) => t?.shortSpread], ["Compression", (t) => String(t?.compression)], ["MACD", (t) => t?.macd], ["Consolidation", (t) => String(t?.consolidation)], ["Breakout (5 bars)", (t) => String(t?.breakoutRecent)], ["Reversal up/down", (t) => `${t?.reversalUp ? "up" : ""}${t?.reversalDown ? "down" : ""}` || "—"]].map(([l, f]) => (
                  <tr key={l}><td className="muted">{l}</td>{["D", "W", "M"].map((k) => <td key={k}>{f(sn.tf[k]) ?? "—"}</td>)}</tr>))}
              </tbody></table>
              {sn.tfShift && <div className="note" style={{ marginTop: 6 }}>{sn.tfShift}</div>}
              <div className="small" style={{ marginTop: 6 }}>Agreement: <Badge kind={sn.agreement.includes("bull") ? "g" : sn.agreement.includes("bear") ? "r" : "a"}>{sn.agreement.replace("_", " ")}</Badge> {sn.bullSignals.length} bullish · {sn.bearSignals.length} bearish</div>
            </div>
            <div className="card"><h3>Relative Strength (RSC)</h3>
              <table className="tbl"><thead><tr><th>vs</th><th className="num">1M</th><th className="num">3M</th><th className="num">12M</th><th>Weekly</th></tr></thead><tbody>
                {[["country", `${sec.country} CW`], ["countrySector", `${sec.sector} (${sec.country})`], ["region", `${sec.region} CW`], ["global", "Global CW"]].map(([k, l]) => {
                  const r = sn.rsc[k];
                  return <tr key={k}><td>{l}</td>{["1M", "3M", "12M"].map((h) => <td key={h} className="num"><Pct v={r?.D?.chg?.[h]} /></td>)}
                    <td>{r?.W ? <>{r.W.rising ? <Badge kind="g">rising</Badge> : r.W.falling ? <Badge kind="r">falling</Badge> : <Badge>flat</Badge>}{r.W.turnUp && <Badge kind="g">inflection</Badge>}{r.W.atHigh && <Badge kind="g">high</Badge>}</> : "—"}</td></tr>;
                })}
              </tbody></table>
              <h3 style={{ marginTop: 10 }}>Levels & volume</h3>
              <div className="small">52W high {fmtNum(sn.day.high52)} (<Pct v={sn.day.pctFromHigh52} />) · low {fmtNum(sn.day.low52)} · ATH {fmtNum(sn.day.ath)} (<Pct v={sn.day.pctFromAth} />)</div>
              <div className="small">Volume {sn.day.volRatio}x 50-day · up/down volume {sn.day.udRatio} {sn.day.accumulation && <Badge kind="g">accumulation</Badge>}{sn.day.distribution && <Badge kind="r">distribution</Badge>}{sn.day.pvDivergence && <Badge kind="a">{sn.day.pvDivergence.replace(/_/g, " ")}</Badge>}</div>
              <div className="small">Avg traded value (20d): {fmtMoney(sn.day.tradedValue20Usd)}</div>
            </div>
          </div>}
          {curTab === "score" && isStock && <IndustryTags sec={sec} />}
          {curTab === "score" && isStock && <SixPillars sec={sec} />}
          {curTab === "score" && curView !== "fa" && <MomentumRead flat={d.rowById.get(id)?.flat} />}
          {curTab === "aireads" && <CompanyReports sec={sec} />}
          {curTab === "calls" && <><Concalls sec={sec} /><CompanyCalls sec={sec} /></>}
          {curTab === "score" && <div className="grid g2">
            <div className="card">{data.snap.score ? <Explain snap={data.snap} sec={sec} weights={d.settings.scoreWeights} fundamentalOnly={curView === "fa"} /> : "No score"}</div>
            <div className="stack">
              {wwChild && curView !== "fa" && <div className="card tight"><div className="small muted" style={{ padding: "0 4px 4px" }}>Weight in {sec.country} {sec.sector} CW index (%), quarterly</div>
                <TvChart height={180} series={[{ type: "line", data: data.ww.dates.map((t, i) => ({ time: t, value: wwChild.weights[i] })).filter((x) => x.value != null), options: { color: "var(--ink)", lineWidth: 2, pointMarkersVisible: true } }]} /></div>}
              <div className="card"><h3>Fundamentals</h3>
                {data.snap.f ? <FundamentalsBody f={data.snap.f} /> : <div className="small muted">No fundamental data.</div>}
                {data.snap.glocom && curView !== "fa" && !glocomHidden() && <GlocomLine g={data.snap.glocom} />}
                {!isHidden("imbeti") && <EtiLine id={id} />}
              </div>
            </div>
          </div>}
          {curTab === "inflect" && <div className="card"><h3>Recent Inflections</h3>
            {data.events.slice(-8).reverse().map((e, i) => <div key={i} className="row between small"><span>{e.date} · {EVENT_LABEL[e.type] || e.type}</span><span>{e.fwd?.["1M"] != null ? <>1M after <Pct v={e.fwd["1M"]} /></> : <span className="muted">open</span>}</span></div>)}
            <a className="small" href={href("backtest", { tab: "log", id })}>Full inflection history →</a>
          </div>}
          {curTab === "notes" && <div className="card"><h3>Research Notes</h3><NoteBox target={`sec:${id}`} label={sec.symbol} /></div>}
          {curTab === "notes" && <Comments topic={`stock:${id}`} title={`Comments on ${sec.symbol}`} />}
          {curTab === "news" && <CompanyNews sec={sec} />}
          {curTab === "consensus" && <div className="card"><h3>Earnings Consensus Estimates</h3><div className="note">Coming soon. Analysts' consensus forecasts (revenue, EPS, target price, number of estimates and revisions) need a licensed estimates feed; this tab will fill once one is connected. Nothing is estimated in-house here.</div></div>}
        </>
      )}
    </div>
  );
}

/** Returns, stage and Weight Watcher, under the chart (Shankar Sir, Dec 2026: the numbers come below the chart, not in a ribbon above it). */
function ReturnsStrip({ sn, sec, ww }) {
  return (
    <div className="card returns-strip">
      <div className="kpi"><span className="l">Returns (local)</span>
        <div className="retgrid">{[["1W", "1W"], ["1M", "1M"], ["3M", "3M"], ["6M", "6M"], ["1Y", "12M"], ["YTD", "YTD"]].map(([lab, k]) => <div key={lab} className="retcell"><span className="retlab">{lab}</span><b className="retval"><Pct v={sn.ret[k]} /></b></div>)}</div></div>
      {isInhouse() && <div className="row wrap small" style={{ gap: 16, marginTop: 8 }}>
        <span><span className="muted">Stage</span> <Badge kind={STAGE_BADGE[sn.stage.id]}>{sn.stage.label}</Badge></span>
        <span><span className="muted">Weight Watcher</span> {ww ? <Badge kind={TREND_BADGE[ww.trend]}>{WW_TREND_LABEL[ww.trend]}</Badge> : "—"}{ww?.last != null ? <span className="muted"> {ww.last.toFixed(3)}% of {sec.country} {sec.sector}</span> : null}</span>
      </div>}
    </div>
  );
}

/** Market cap in the local currency and in USD (owner, Nov 2026); India in rupees only (owner, 2026-11-28). Both are estimates: latest share count x close. */
function CapLine({ sec }) {
  if (sec.assetClass !== "Stock") return <span className="muted">{sec.assetClass === "ETF" ? "fund size: see AUM below" : ""}</span>;
  if (sec.capUsdNow == null && sec.capLocal == null) return <span className="muted">market cap not available</span>;
  if (sec.country === "India") return sec.capLocal != null ? <span title={`In full: ${fmtInr(sec.capLocal)}`}>Market cap {fmtInrUnit(sec.capLocal)} <span className="muted">(shares × last close, est.)</span></span> : <span className="muted">market cap not available</span>;
  const local = sec.capLocal != null && sec.capCurrency && sec.capCurrency !== "USD" ? `${sec.capCurrency} ${fmtBig(sec.capLocal)}` : null;
  return <span>Market cap {local ? <>{local} · </> : null}USD {fmtBig(sec.capUsdNow ?? sec.capUsd)} <span className="muted">(est.)</span></span>;
}
const fmtBig = (v) => { if (v == null || !Number.isFinite(+v)) return "—"; const a = Math.abs(v); return a >= 1e12 ? `${(v / 1e12).toFixed(2)}T` : a >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : fmtNum(v); };

/** ETF details (owner, Nov 2026): type, issuer, AUM, cost, top 10 holdings, sector and country exposure. */
function EtfDetails({ sec }) {
  const d = useData();
  const { data: e, loading } = useAsync(() => d.api.etfInfo ? d.api.etfInfo(sec.symbol) : null, [sec.symbol]);
  const info = e?.info || {};
  const typ = info.type || sec.industryGroup;
  const top = (e?.holdings || []).slice(0, 10), sectors = (e?.sectors || []).slice(0, 8), countries = (e?.countries || []).slice(0, 8);
  const w = (v) => (v == null ? "—" : `${(+v).toFixed(2)}%`);
  const rows = [
    ["ETF type", <><b>{typ}</b>{info.typeSource === "name" || !e ? <span className="muted small"> (read from the fund name)</span> : e?.asset_class ? <span className="muted small"> (provider: {e.asset_class})</span> : null}</>],
    ["Issuer", info.issuer], ["AUM", sec.country === "India" ? (indiaAum(sec) ? <>{aumText(sec)} <span className="muted small">(average, {indiaAum(sec).period}, AMFI)</span></> : null) : info.aum != null ? `USD ${fmtBig(info.aum)}` : null], ["Expense ratio", info.expenseRatio != null ? `${info.expenseRatio}%` : null],
    ["Inception", info.inception], ["Holdings", info.holdingsCount], ["NAV", info.nav != null ? `${info.nav} ${info.navCurrency || ""}` : null], ["Domicile", info.domicile],
    ["Sector (largest)", sectors[0] ? `${sectors[0].sector} ${w(sectors[0].weight)}` : null], ["Country (largest)", countries[0] ? `${countries[0].country} ${w(countries[0].weight)}` : null],
    ["Listed in", sec.country],
  ].filter(([, v]) => v != null && v !== "");
  return (
    <div className="card"><h3>ETF Details</h3>
      {loading ? <Loading /> : (
        <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
          <div><table className="tbl"><tbody>{rows.map(([k, v]) => <tr key={k}><td className="muted">{k}</td><td>{v}</td></tr>)}</tbody></table>
            {!e && <div className="small muted" style={{ marginTop: 6 }}>Fund details (AUM, holdings, sector and country weights) are loaded from FMP by the server; this ETF has not been loaded yet.</div>}
            {e?.status === "no_data" && <div className="small muted" style={{ marginTop: 6 }}>The data provider has no details for this fund.</div>}
            {info.description && <div className="small muted" style={{ marginTop: 6, maxHeight: 110, overflow: "auto" }}>{info.description}</div>}</div>
          <div><b className="small">Top 10 holdings</b>
            {top.length ? <table className="tbl"><tbody>{top.map((h, i) => { const s = h.symbol ? d.secs.find((x) => x.symbol === h.symbol && x.assetClass === "Stock") : null; return <tr key={i}><td>{s ? <a href={href(`stock/${s.id}`)}>{h.symbol}</a> : h.symbol || "—"}</td><td className="small">{h.name || s?.name || ""}</td><td className="num">{w(h.weight)}</td></tr>; })}</tbody></table> : <div className="small muted">Not available.</div>}</div>
          <div><b className="small">Sector exposure</b>
            {sectors.length ? <table className="tbl"><tbody>{sectors.map((x) => <tr key={x.sector}><td>{x.sector}</td><td className="num">{w(x.weight)}</td></tr>)}</tbody></table> : <div className="small muted">Not available.</div>}
            <b className="small" style={{ display: "block", marginTop: 8 }}>Country exposure</b>
            {countries.length ? <table className="tbl"><tbody>{countries.map((x) => <tr key={x.country}><td>{x.country}</td><td className="num">{w(x.weight)}</td></tr>)}</tbody></table> : <div className="small muted">Not available.</div>}</div>
        </div>
      )}
      {e?.source && <div className="small muted" style={{ marginTop: 6 }}>Source: {e.source}, updated {String(e.updated_at || "").slice(0, 10)}.</div>}
    </div>
  );
}

function FundamentalsBody({ f }) {
  return (
    <div className="small">
      <div>{f.basis} to {f.asOf} ({f.currency})</div>
      <div>Revenue growth <Pct v={f.revenueGrowthYoY} /> (accel {f.revenueGrowthAccel ?? "—"} pts) · EPS growth <Pct v={f.epsGrowthYoY} /></div>
      <div>Gross {f.grossMargin ?? "—"}% · operating {f.operatingMargin ?? "—"}% · net {f.netMargin ?? "—"}% · FCF {f.fcfMargin ?? "—"}%</div>
      <div>ROE {f.roe ?? "—"}% · D/E {f.debtToEquity ?? "—"} · P/E {f.pe ?? "—"}</div>
      {f.improving && <Badge kind="g">improving</Badge>}{f.deteriorating && <Badge kind="r">deteriorating</Badge>}
    </div>
  );
}

function GlocomLine({ g }) {
  return (
    <div className="small" style={{ marginTop: 6, display: "grid", gap: 3 }}>
      {g.label && <div>GLOCOM <GBadge small code={g.code} label={g.label} /> <span className="muted">{g.source === "heatmap" ? "heatmap" : "vs market"}</span></div>}
      {g.locom && <div>GLOCOM within industry <GBadge small code={g.locom.code} label={g.locom.label} /> <span className="muted">vs its industry peers</span></div>}
      {g.industry && <div>Industry <a href={href("glocom", { lv: "industry", g: g.industry.name })}>{g.industry.name}</a> <GBadge small code={g.industry.code} label={g.industry.label} /> #{g.industry.rank} of {g.industry.of} <Jump v={g.industry.jump1D} /> <span className="muted">1D</span> <Jump v={g.industry.jump1W} /> <span className="muted">1W</span></div>}
    </div>
  );
}

function EtiLine({ id }) {
  const d = useData();
  const { data } = useAsync(() => d.api.etiFor(id), [id]);
  const c = data?.length ? [...groupEti(data).values()][0] : null;
  if (!c) return null;
  const mark = { yes: ["✓", "#16a34a"], no: ["✗", "#dc2626"], unknown: ["?", "#9ca3af"] };
  return (
    <div className="small" style={{ marginTop: 8 }}>
      <div>IMB / ETI characteristics <span className="muted">(ETI project{c.asOf ? `, as of ${c.asOf}` : ""}; yes / no / unknown, not a score)</span></div>
      <div className="row" style={{ flexWrap: "wrap", gap: 8, marginTop: 3 }}>
        {ETI_CHARACTERISTICS.map((x) => { const [t, col] = mark[c.flags[x.key]]; return <span key={x.key} title={`${x.label}: ${c.detail[x.key]?.note || x.rule}`}><b style={{ color: col }}>{t}</b> {x.short}</span>; })}
      </div>
      <a href={href("imbeti")}>All companies →</a>
    </div>
  );
}
