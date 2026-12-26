// GLOCOM / LOCOM: industry and sector bands from the heatmap's rule sheet, the
// rank of every group, and every move up or down (how many places, which band).
import { useEffect, useMemo, useState } from "react";
import { api, downloadFromServer, SERVER_ON } from "../lib/server.js";
import { TvChart } from "../components/TvChart.jsx";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate, href } from "../lib/router.js";
import { PageHead, Select, Seg, Loading, Empty, Pct, StockLink } from "../components/ui.jsx";
import { fieldColumn, watchColumn } from "../components/pickers.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { glocomBand, groupMoves, allGroupRows, groupTimeline, smallGroups, GLOCOM_RULES, NEUTRAL } from "../../engine/glocom.js";
import { METHODOLOGY } from "../../engine/methodology.js";

const BACK = [{ value: "1", label: "vs 1 session" }, { value: "5", label: "vs 1 week" }, { value: "21", label: "vs 1 month" }, { value: "63", label: "vs 3 months" }];
import { wbName, flatName } from "../../engine/indexEngine.js";
import { wbPlacementsOf } from "../../engine/wbClass.js";
import { CategoryLines } from "../components/CategoryLines.jsx";
import { GBadge, Jump, UP, DOWN, comName, BandChange } from "../components/glocomUi.jsx";
import { Ic } from "../components/Ic.jsx";

const pct01 = (v) => (v == null ? "—" : Math.round(v * 100));

export default function Glocom({ route }) {
  const d = useData();
  const q = route.query;
  const { data: scopes } = useAsync(() => d.api.glocomScopes(), []);
  const [dl, setDl] = useState(null);
  const download = async (all, weekly = false) => {
    setDl("Preparing the file...");
    const mk = market === "G" ? "Global" : dataMarket.slice(2), slug = market === "G" ? "global" : dataMarket.slice(2).replace(/\W+/g, "_");
    try {
      await downloadFromServer(`/api/glocom-history${all ? "" : `?market=${encodeURIComponent(mk)}${weekly ? "&weekly=1" : ""}`}`,
        weekly ? `glocom_locom_weekly_since_2010_${slug}.csv` : all ? "glocom_locom_band_history_all.csv" : `glocom_locom_band_history_${slug}.csv`);
      setDl(null);
    } catch (e) { setDl(`Download failed: ${e.message}`); }
  };
  const downloadDaily = async () => {
    setDl("Preparing the file...");
    try { await downloadFromServer("/api/glocom-daily", `GLOCOM_LOCOM_${(asOf || "").replace(/-/g, "")}_EOD.xlsx`); setDl(null); }
    catch (e) { setDl(`Download failed: ${e.message}`); }
  };
  const markets = useMemo(() => [...new Set((scopes || []).map((k) => k.split("|")[0]).filter((k) => k !== "C:India GQ"))].sort((a, b) => (a === "G" ? -1 : b === "G" ? 1 : a.localeCompare(b))), [scopes]);
  const market = q.m || (markets.includes("G") ? "G" : markets[0] || "G");
  const level = q.lv === "country" && market !== "G" ? "industry" : q.lv || (market === "G" ? "country" : "industry");
  const back = +(q.back || 1);
  const sel = q.g || null;
  const set = (p) => navigate("glocom", { ...q, ...p });
  // owner (Alok Sir, 23 Dec 2026): India is rated on HIS classification file, stored as "C:India GQ"; the old India groups stay stored
  const dataMarket = market === "C:India" && (scopes || []).includes(`C:India GQ|${level}`) ? "C:India GQ" : market;
  const { data: hist, loading } = useAsync(() => d.api.glocomGroups(`${dataMarket}|${level}`), [dataMarket, level]);

  const moves = useMemo(() => (hist ? groupMoves(hist, back) : []), [hist, back]);
  const small = useMemo(() => smallGroups(hist), [hist]);
  // the table and its CSV hold EVERY group, the ranked ones first, then the ones with too few stocks to rank ("Not ranked")
  const tableRows = useMemo(() => (hist ? allGroupRows(hist, back) : []), [hist, back]);
  // owner (Nov 2026): category (band) changes are what matter. Band upgrades first, then band downgrades,
  // each in rank order; groups that only changed rank inside the same band follow, plainly.
  const movers = useMemo(() => {
    const cls = (x) => ((x.bandMove || 0) > 0 ? 0 : (x.bandMove || 0) < 0 ? 1 : 2);
    return moves.filter((x) => x.jump || x.bandMove).sort((a, b) => cls(a) - cls(b) || a.rank - b.rank);
  }, [moves]);
  const nBand = movers.filter((x) => x.bandMove).length;
  const nm = comName(market);
  const tooShort = hist && hist.dates.length - 1 - back < 0;
  const asOf = hist?.dates?.at(-1), prevDate = hist?.dates?.[hist.dates.length - 1 - back];
  const label = (k) => (k === "G" ? "Global (all markets, USD)" : k.slice(2));
  const noun = level === "industry" ? "Industry" : level === "country" ? "Country" : "Sector";
  const nouns = level === "industry" ? "industries" : level === "country" ? "countries" : "sectors";

  return (
    <div className="stack">
      <PageHead title={`${nm} · ${label(market)}`} sub={`Each ${noun.toLowerCase()} is rated against the other ${nouns} of the market on its average 1-week, 6-month and 1-year return percentiles (heatmap rule sheet). Rank 1 = best: band first, then score. GLOCOM and LOCOM are the same rule sheet: it is called LOCOM for Indian industries and sectors, GLOCOM everywhere else.`}>
        <Select label="Market" value={market} options={markets.map((k) => ({ value: k, label: label(k) }))} onChange={(v) => set({ m: v, g: undefined })} />
        <Seg value={level} options={[{ value: "industry", label: "Industries" }, { value: "sector", label: "Sectors" }, ...(market === "G" ? [{ value: "country", label: "Countries" }] : [])]} onChange={(v) => set({ lv: v, g: undefined })} />
        <Seg value={String(back)} options={BACK} onChange={(v) => set({ back: v })} />
        {SERVER_ON && <button className="btn primary" title="The end-of-day workbook: global sectors, industries and countries, US sectors, India sectors and industries, with ranks, moves and category changes" onClick={downloadDaily}><Ic n="down" /> Daily Excel</button>}
        {SERVER_ON && <button className="btn" title="Every stored session, one row per date and group: band, rank, score, 1W / 6M / 1Y returns and percentiles, stock count" onClick={() => download(false)}><Ic n="down" /> History (this market)</button>}
        {SERVER_ON && <button className="btn" title="The same for every market and level" onClick={() => download(true)}><Ic n="down" /> History (all)</button>}
        {SERVER_ON && <button className="btn" title="One row per week since 2010 for this market: bands, ranks, returns, percentiles and each group's market-cap weighted return level. Each week uses only prices up to that week; industries are today's." onClick={() => download(false, true)}><Ic n="down" /> Weekly since 2010 (this market)</button>}
      </PageHead>
      {dl && <div className="note small">{dl}</div>}
      {loading ? <Loading /> : !hist ? <Empty>No GLOCOM history yet for this market. It is written by the nightly engine run.</Empty> : (
        <>
          <div className="card">
            <h3>Moves {prevDate ? `${prevDate} → ${asOf}` : `to ${asOf}`} <span className="small muted">({nBand} {nBand === 1 ? "category change" : "category changes"} · {movers.length - nBand} rank-only moves · upgrades first, then downgrades, then rank-only)</span></h3>
            {tooShort && <div className="note warn small">Not enough stored history for this comparison yet: the engine keeps {hist.dates.length} sessions; the 3-month view fills in after the next engine run.</div>}
            {!movers.length ? <div className="small muted">No {noun.toLowerCase()} changed rank or band.</div> : (
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                {movers.map((x) => {
                  const bm = x.bandMove || 0;
                  const col = bm > 0 ? UP : bm < 0 ? DOWN : "var(--line)";
                  return (
                    <button key={x.name} onClick={() => set({ g: x.name })} title="Show history and stocks"
                      style={{ textAlign: "left", border: `${bm ? 2 : 1}px solid ${col}`, background: bm > 0 ? "rgba(22,163,74,.12)" : bm < 0 ? "rgba(220,38,38,.12)" : "transparent", borderRadius: 8, padding: "6px 10px", cursor: "pointer", color: "inherit", opacity: bm ? 1 : 0.85 }}>
                      <div style={{ fontWeight: bm ? 700 : 500 }}>{x.name}</div>
                      <div className="small muted">#{x.prevRank} → #{x.rank}</div>
                      <div className="small" style={{ marginTop: 3 }}><BandChange small prevCode={x.prevCode} prevLabel={x.prevLabel} code={x.code} label={x.label} /></div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {small.length > 0 && (
            <div className="small muted" style={{ opacity: 0.75 }}>
              Not ranked, fewer than {hist.minN || METHODOLOGY.glocom.minGroupStocks} stocks: {small.map((x) => `${x.name} (${x.n})`).join(" · ")}
            </div>
          )}
          {level !== "country" && <CategoryLines market={dataMarket} level={level} names={Object.keys(hist.groups).sort()} />}
          <div className="grid" style={{ gridTemplateColumns: "minmax(0, 2.4fr) minmax(320px, 1fr)" }}>
            <DataTable exportName={`glocom_${market}_${level}`} rows={tableRows} rowKey={(x) => x.name} pageSize={50} initialSort={{ key: "rank", dir: "asc" }}
              onRowClick={(x) => set({ g: x.name })} selectedId={sel}
              columns={[
                { key: "rank", label: "Rank", num: true, value: (x) => x.rank },
                { key: "jump", label: "Move", num: true, value: (x) => x.jump, render: (x) => (x.unranked ? <span className="muted">—</span> : <Jump v={x.jump} />) },
                { key: "name", label: noun, value: (x) => x.name, render: (x) => <span style={{ borderLeft: `4px solid ${x.bandMove > 0 ? UP : x.bandMove < 0 ? DOWN : "transparent"}`, paddingLeft: 6, fontWeight: x.bandMove ? 700 : 400 }}>{x.name}</span> },
                { key: "label", label: nm, value: (x) => x.code, exportValue: (x) => x.label || "", exportAlso: [{ label: `${nm} code`, value: (x) => x.code ?? "" }], render: (x) => (x.unranked ? <span className="muted">Not ranked</span> : <GBadge code={x.code} label={x.label} />) },
                { key: "prev", label: "Category change", value: (x) => x.bandMove || 0, exportValue: (x) => (x.unranked ? "" : x.bandMove ? `${x.prevLabel || ""} → ${x.label || ""}` : "same"), exportAlso: [{ label: "Category move (+ up, - down, bands)", value: (x) => x.bandMove || 0 }], render: (x) => (x.unranked ? <span className="muted">—</span> : x.bandMove ? <BandChange small prevCode={x.prevCode} prevLabel={x.prevLabel} code={x.code} label={x.label} /> : <span className="muted">same</span>) },
                { key: "w", label: "1W avg", num: true, value: (x) => x.w, render: (x) => <Pct v={x.w == null ? null : x.w * 100} d={2} /> },
                { key: "m6", label: "6M", num: true, value: (x) => x.m6, render: (x) => <Pct v={x.m6 == null ? null : x.m6 * 100} /> },
                { key: "y", label: "1Y", num: true, value: (x) => x.y, render: (x) => <Pct v={x.y == null ? null : x.y * 100} /> },
                { key: "pc", label: "%ile W/6M/1Y", value: (x) => x.score, render: (x) => <span className="mono small">{pct01(x.pW)} / {pct01(x.p6m)} / {pct01(x.p1y)}</span> },
                { key: "n", label: "Stocks", num: true, value: (x) => x.n },
              ]} />
            <div className="stack">
              {sel ? <GroupDetail hist={hist} name={sel} market={dataMarket} level={level} rows={d.rows} onClose={() => set({ g: undefined })} /> : <Sheet />}
            </div>
          </div>

          <div className="card"><h3>Band and rank over the last {hist.dates.length} sessions <span className="small muted">(hover a cell for the rank)</span></h3>
            {moves.map((x) => {
              const g = hist.groups[x.name];
              return (
                <div key={x.name} className="row small" style={{ gap: 1, marginBottom: 3, cursor: "pointer" }} onClick={() => set({ g: x.name })}>
                  <span style={{ width: 210, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: x.name === sel ? 700 : 400 }}>#{x.rank} {x.name}</span>
                  {hist.dates.map((dt, t) => <span key={dt} title={`${dt}: #${g.rank[t] ?? "—"} ${g.label[t] ?? ""}`}
                    style={{ width: 8, height: 13, display: "inline-block", borderRadius: 2, background: g.code[t] ? glocomBand(g.code[t]).bg : "transparent", outline: t > 0 && g.rank[t] != null && g.rank[t - 1] != null && g.rank[t] !== g.rank[t - 1] ? `1px solid ${g.rank[t] < g.rank[t - 1] ? UP : DOWN}` : "none" }} />)}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function GroupDetail({ hist, name, market, level, rows, onClose }) {
  const tl = useMemo(() => groupTimeline(hist, name), [hist, name]);
  const [wk, setWk] = useState(null), [wkErr, setWkErr] = useState(null);
  useEffect(() => {
    if (level === "country") { setWk(null); return; }
    let live = true; setWk(null); setWkErr(null);
    const scope = `${market === "G" ? "G" : market}|${level}`;
    api("GET", `/api/glocom-group-history?scope=${encodeURIComponent(scope)}&group=${encodeURIComponent(name)}`).then((r) => { if (live) setWk(r); }).catch((e) => { if (live) setWkErr(e.message); });
    return () => { live = false; };
  }, [market, level, name]);
  const wkSeries = useMemo(() => (wk ? [{ id: "lvl", name: `${name} (market-cap weighted, 100 = first week)`, type: "line", data: wk.dates.map((t, i) => (wk.level[i] == null ? null : { time: t, value: wk.level[i] })).filter(Boolean), options: { color: "var(--ink)", lineWidth: 2 } }] : []), [wk, name]);
  const stocks = useMemo(() => rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && (market === "C:India GQ" ? r.sec.country === "India" && wbPlacementsOf(r.sec).some(([s, i]) => (level === "industry" ? flatName(i) : wbName(s)) === name)
    : (market === "G" || r.sec.country === market.slice(2)) && (level === "industry" ? r.sec.industryGroup : level === "country" ? r.sec.country : r.sec.sector) === name)), [rows, market, level, name]);
  return (
    <>
      {level !== "country" && (
        <div className="card">
          <h3>{name}: level and band history since 2010 (weekly)</h3>
          {wkErr && <div className="small muted">{wkErr}</div>}
          {!wk && !wkErr && <div className="small muted">Loading the weekly history…</div>}
          {wk && <>
            <TvChart height={300} series={wkSeries} downloadName={`glocom_${name}`} />
            <div className="small muted" style={{ margin: "6px 0 2px" }}>Band by week (hover for the rank). Green = stronger bands, red = weaker.</div>
            <div style={{ display: "flex", flexWrap: "nowrap", overflow: "hidden", height: 16 }}>
              {wk.dates.map((dt, t) => <span key={dt} title={`${dt}: ${wk.rank[t] != null ? `#${wk.rank[t]} of ${wk.rated_groups?.[t] ?? "?"}` : "not ranked"} ${wk.label?.[t] ?? ""}`} style={{ flex: "1 1 0", minWidth: 0, background: wk.code?.[t] ? glocomBand(wk.code[t]).bg : "var(--line)" }} />)}
            </div>
            <div className="small muted" style={{ marginTop: 6 }}>{wk.note}</div>
          </>}
        </div>
      )}
      <div className="card">
        <div className="row between"><h3>{name}</h3><span className="row" style={{ gap: 6 }}>
          {market === "C:India GQ" && <a className="btn sm" href={href("idx", { t: "gq", k: level === "industry" ? "ind" : "sec", id: `h:CW|LCL|C:India|${level === "industry" ? "A" : "W"}:${name}` })}>Index</a>}
          {market === "C:India GQ" && <a className="btn sm" href={href("ww", { view: level === "industry" ? "WAI#stock" : "WBS#stock", parent: `C:India|${level === "industry" ? "A" : "W"}:${name}` })}>Weight Watcher</a>}
          <button className="btn sm" onClick={onClose}>Close</button></span></div>
        <div className="small muted" style={{ marginBottom: 6 }}>Every change of rank or band, newest first.</div>
        {!tl.length ? <div className="small muted">No change in the stored window.</div> : (
          <div style={{ maxHeight: 240, overflow: "auto" }}>
            {tl.map((e) => (
              <div key={e.date} className="row between small" style={{ padding: "2px 0", borderBottom: "1px solid var(--line)" }}>
                <span className="mono">{e.date}</span>
                <span>#{e.prevRank} → #{e.rank}</span>
                <span><BandChange small prevCode={e.prevCode} prevLabel={e.prevLabel} code={e.code} label={e.label} /></span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="card"><h3>Stocks ({stocks.length})</h3>
        <DataTable exportName={`glocom_${name}`} rows={stocks} pageSize={15} compact maxHeight={360} onRowClick={(r) => navigate(`stock/${r.id}`)} initialSort={{ key: "g", dir: "asc" }}
          columns={[
            watchColumn,
            { key: "s", label: "Stock", value: (r) => r.sec.symbol, render: (r) => <StockLink sec={r.sec} /> },
            fieldColumn("capUsd"),
            { key: "g", label: "GLOCOM", value: (r) => r.flat.glocomCode, exportValue: (r) => r.flat.glocom || "", exportAlso: [{ label: "GLOCOM code", value: (r) => r.flat.glocomCode ?? "" }], render: (r) => <GBadge small code={r.flat.glocomCode} label={r.flat.glocom} /> },
            { key: "l", label: "Within industry", value: (r) => r.flat.locomCode, exportValue: (r) => r.flat.locom || "", exportAlso: [{ label: "Within industry code", value: (r) => r.flat.locomCode ?? "" }], render: (r) => <GBadge small code={r.flat.locomCode} label={r.flat.locom} /> },
            { key: "w", label: "1W", num: true, value: (r) => r.flat.ret1W, render: (r) => <Pct v={r.flat.ret1W} /> },
          ]} />
      </div>
    </>
  );
}

function Sheet() {
  const rows = [...GLOCOM_RULES.map((r) => ({ label: r.label, code: r.code })), NEUTRAL];
  const text = { "US 80 80": "W > 0.8 · 6M > 0.4 · 1Y > 0.8", "LTS 80": "W ≤ 0.8 · 6M > 0.4 · 1Y > 0.8", "US 60 60": "W > 0.6 · 6M > 0.4 · 0.6 < 1Y ≤ 0.8", "LTS 60": "W ≤ 0.6 · 6M > 0.4 · 0.6 < 1Y ≤ 0.8",
    "UW 30 30": "W < 0.3 · 6M < 0.3", "LTW 30": "W ≤ 0.3 · 6M ≥ 0.3", "UW 40 40": "W < 0.4 · 6M < 0.4", "LTW 40": "W ≥ 0.4 · 6M < 0.4", "Neutral 40 60": "everything else" };
  return (
    <div className="card"><h3>Rule Sheet (Percentiles, First Match Wins)</h3>
      {rows.map((r) => <div key={r.label} className="row between small" style={{ padding: "3px 0" }}><GBadge code={r.code} label={r.label} /><span className="mono">{text[r.label]}</span></div>)}
      <div className="small muted" style={{ marginTop: 8 }}>Click a row or a mover to see its history and its stocks.</div>
    </div>
  );
}
