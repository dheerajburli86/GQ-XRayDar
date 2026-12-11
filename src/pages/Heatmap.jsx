// Heatmaps (plural, Shankar Sir Dec 2026): a bar of heatmaps in each person's own order (drag to reorder), then the
// one chosen. India / US / Global / Sector are the multi-level drill heatmap below; watchlist, portfolio, ETFs, indices,
// crypto, currency and commodities are flat tile maps (AssetHeatmaps.jsx); Cross Asset Comparison is CrossAsset.jsx.
//
// Multi-level heatmap. Group tiles (region / country / sector / cap segment) are
// coloured from their CW or EW INDEX, not from an average of tiles; stock tiles
// from each stock's own stored metrics. Size by market cap, index weight or equal.
import { useDeferredValue, useMemo } from "react";
import { glocomHidden } from "../lib/audience.js";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate } from "../lib/router.js";
import { PageHead, Seg, Select, Loading, Tabs } from "../components/ui.jsx";
import { HeatmapBar } from "../components/HeatmapBar.jsx";
import { useHeatmapCats, catOfRoute, CAT_BY_KEY } from "../lib/heatmapCats.js";
import { AssetHeatmap, ASSET_CATS } from "../components/AssetHeatmaps.jsx";
import CrossAsset from "./CrossAsset.jsx";
import { useLiveQuotes } from "../lib/live.js";
import { Treemap, divergingColor, categoricalColor } from "../components/Treemap.jsx";
import { applyScope } from "../components/pickers.jsx";
import { changeOver, HBARS } from "../lib/indexMath.js";
import { fmtPct, fmtMoney, fmtNum, fmtCapOf } from "../lib/format.js";
import { CAPS } from "../../engine/indexEngine.js";
import { glocomBand } from "../../engine/glocom.js";
import { rowRankCmp, capOf } from "../../engine/turnover.js";

const COLOR_BY = [
  { value: "ret", label: "Absolute return" }, { value: "rsc", label: "RSC vs country" }, { value: "rsi", label: "RSI (weekly)" },
  { value: "mma", label: "MMA state (weekly)" }, { value: "ww", label: "WW weight change" }, { value: "ewcw", label: "EW vs CW" },
  { value: "fund", label: "Revenue growth" }, { value: "glocom", label: "GLOCOM" }, { value: "score", label: "AI score" },
];
const MMA_COL = { bull: "#15803d", above: "#4d7c0f", mixed: "#4b5563", below: "#b45309", bear: "#b91c1c" };
const GLOCOM_COL = (code) => glocomBand(code).bg;
const GLOCOM_FG = (bg) => [1, 2, 3, 4, 5].map(glocomBand).find((b) => b.bg === bg)?.fg;

/** Country-named titles once you drill in (owner, 2026-12-11): "India Sector Heatmap · Bank", "US Industry Heatmap · …". */
const COUNTRY_SHORT = { "United States": "US", "United Kingdom": "UK" };
function drillTitle(q, level) {
  const c = q.country ? COUNTRY_SHORT[q.country] || q.country : q.region || "Global";
  if (q.ig) return `${c} Industry Heatmap · ${q.ig}`;
  if (q.sector) return `${c} Sector Heatmap · ${q.sector}`;
  if (level === "sectors") return `${c} Sector Heatmap`;
  return null;
}

export default function Heatmaps({ route }) {
  const { visible } = useHeatmapCats();
  // "Heatmaps" with nothing chosen opens the person's first heatmap (Shankar Sir: one click to what they want)
  const q = Object.keys(route.query).length ? route.query : CAT_BY_KEY.get(visible[0].key).route[1];
  const cat = catOfRoute("heatmap", q) || visible[0].key;
  return (
    <div className="stack">
      <HeatmapBar active={cat} extra={<a className="btn sm" href="https://heatmap-dashboard-rho.vercel.app" target="_blank" rel="noopener noreferrer" title="The Global Equity Heatmap Dashboard (live tiles for India, US, global, ETFs, commodities)">Heatmap dashboard ↗</a>} />
      {cat === "xasset" ? <CrossAsset embedded /> : ASSET_CATS.has(cat) ? <AssetHeatmap cat={cat} q={q} /> : <DrillHeatmap q={q} cat={cat} />}
    </div>
  );
}

function DrillHeatmap({ q, cat }) {
  const d = useData();
  const s = d.settings;
  const level = q.level || (q.sector || q.ig ? "stocks" : q.country ? "sectors" : q.region ? "countries" : "regions");
  const colorBy = q.color === "glocom" && glocomHidden() ? "ret" : q.color || "ret"; // GLOCOM colouring is in-house only
  const sizeBy = q.size || "cap";
  const h = q.h || (s.horizon === "YTD" ? "3M" : s.horizon);
  const ccy = q.country && s.ccy === "LCL" ? "LCL" : "USD";
  const set = (p) => navigate("heatmap", { cat, ...q, ...p });

  const groups = useMemo(() => {
    if (level === "stocks") return [];
    if (level === "regions") return d.regions.map((r) => ({ name: r, scope: `R:${r}`, drill: { region: r, level: "countries" } }));
    if (level === "classes") return d.classifications.map((c) => ({ name: c, scope: `M:${c}`, drill: null }));
    if (level === "caps") return CAPS.map((c) => ({ name: `${c} Cap`, scope: q.country ? `C:${q.country}|K:${c}` : `G|K:${c}`, drill: { cap: c, level: "stocks" } }));
    if (level === "countries") return d.countries.filter((c) => !q.region || d.secs.some((x) => x.country === c && x.region === q.region)).map((c) => ({ name: c, scope: `C:${c}`, drill: { country: c, level: "sectors" } }));
    // sectors: a country shows its own published sectors (FinXray names for India / US), a region or the world the
    // GICS sectors its cross-market indices are built on. Listing every name for every scope put India's sector
    // names on the US view and blank tiles on the global one.
    const base = q.country ? `C:${q.country}` : q.region ? `R:${q.region}` : "G";
    const pool = d.secs.filter((x) => (x.assetClass || "Stock") === "Stock" && (!q.country || x.country === q.country) && (!q.region || x.region === q.region));
    const names = [...new Set(pool.map((x) => (q.country ? x.sector : x.gicsSector || x.sector)).filter((v) => v && v !== "Others"))].sort();
    const has = (k) => !d.indexByKey || d.indexByKey.has(k);
    return names.filter((x) => has(`CW|USD|${base}|S:${x}`) || has(`${s.family}|${ccy}|${base}|S:${x}`)).map((x) => ({ name: x, scope: `${base}|S:${x}`, drill: { sector: x, level: "stocks" } }));
  }, [level, d, q.region, q.country, s.family, ccy]);
  const parentScope = level === "stocks" ? (q.country ? `C:${q.country}` : q.region ? `R:${q.region}` : "G") : level === "countries" && q.region ? `R:${q.region}` : level === "sectors" && q.country ? `C:${q.country}` : level === "sectors" && q.region ? `R:${q.region}` : "G";

  const { data, loading } = useAsync(async () => {
    const fam = s.family;
    const ser = await Promise.all(groups.map((g) => d.api.indexSeries(`${fam}|${level === "countries" ? "USD" : ccy}|${g.scope}`)));
    const other = colorBy === "ewcw" ? await Promise.all(groups.map((g) => d.api.indexSeries(`${fam === "CW" ? "EW" : "CW"}|${level === "countries" ? "USD" : ccy}|${g.scope}`))) : [];
    const parent = await d.api.indexSeries(`${fam}|${level === "countries" ? "USD" : ccy}|${parentScope}`);
    const cap = await Promise.all(groups.map((g) => d.api.indexSeries(`CW|USD|${g.scope}`)));
    return { ser, other, parent, cap };
  }, [groups.map((g) => g.scope).join(), s.family, ccy, colorBy, parentScope]);

  const stockRows = useMemo(() => {
    if (level !== "stocks") return [];
    let rows = applyScope(d.rows.filter((r) => (r.sec.assetClass || "Stock") === "Stock" && (!q.sector || (q.country ? r.sec.sector === q.sector : (r.sec.gicsSector || r.sec.sector) === q.sector))), { region: q.region, country: q.country, cap: q.cap || (s.capFilter !== "All" ? s.capFilter : null), industryGroup: q.ig });
    if (!q.country && !q.region && !q.sector) rows = [...rows].sort(rowRankCmp).slice(0, 600);
    return rows;
  }, [level, d.rows, q.region, q.country, q.sector, q.cap, q.ig, s.capFilter]);

  // 1D on stock tiles uses the live price while India / US is trading (Kite / Massive via the TA server)
  const liveIds = level === "stocks" && h === "1D" && (q.country === "India" || q.country === "United States") ? stockRows.map((r) => r.id) : [];
  const live = useLiveQuotes(liveIds).quotes;
  const items = useMemo(() => {
    if (level === "stocks") {
      // no cap anywhere in the view (India): tile size = traded value, and the tooltip says so
      const byTurn = stockRows.length > 0 && stockRows.every((r) => !(capOf(r.sec) > 0));
      const sizeOf = (r) => (byTurn ? r.sec.turnoverUsd || 0 : capOf(r.sec));
      const tot = stockRows.reduce((a, r) => a + sizeOf(r), 0);
      const parentRet = data?.parent ? changeOver(data.parent, HBARS[h]) : null;
      return stockRows.map((r) => {
        const f = r.flat, cap = sizeOf(r);
        const lq = h === "1D" ? live[r.id] : null;
        const ret = lq?.changePct != null && ccy !== "USD" ? lq.changePct : (ccy === "USD" ? f[`retUsd${h}`] : f[`ret${h}`]);
        const val = s.relative && ret != null && parentRet != null ? ret - parentRet : ret;
        let color, sub;
        switch (colorBy) {
          case "rsc": color = divergingColor(f[`rscChg_country_${h === "1W" ? "1M" : h}`], 10); sub = fmtPct(f[`rscChg_country_${h === "1W" ? "1M" : h}`]); break;
          case "rsi": color = divergingColor(f.rsiW != null ? f.rsiW - 50 : null, 25); sub = `RSI ${fmtNum(f.rsiW, 0)}`; break;
          case "mma": color = categoricalColor(f.mmaW, MMA_COL); sub = f.mmaW; break;
          case "ww": color = divergingColor(f.wwChange4, 20); sub = f.wwChange4 != null ? fmtPct(f.wwChange4) : "—"; break;
          case "fund": color = divergingColor(f.revenueGrowthYoY, 25); sub = fmtPct(f.revenueGrowthYoY); break;
          case "glocom": color = GLOCOM_COL(f.glocomCode); sub = f.glocom || "—"; break;
          case "score": color = divergingColor(f.score != null ? f.score - 50 : null, 30); sub = `score ${f.score ?? "—"}`; break;
          case "ewcw": color = divergingColor(val, h === "1W" ? 4 : 12); sub = fmtPct(val); break;
          default: color = divergingColor(val, h === "1D" ? 3 : h === "1W" ? 4 : h === "1M" ? 8 : 15); sub = fmtPct(val);
        }
        return {
          key: r.id, label: r.sec.symbol, title: `${r.sec.symbol} · ${r.sec.name}`, size: sizeBy === "equal" ? 1 : Math.max(cap, 1), color, sub, fg: colorBy === "glocom" ? GLOCOM_FG(color) : undefined,
          onClick: () => navigate(`stock/${r.id}`),
          tip: [["Price", `${fmtNum(f.close)} ${r.sec.currency}`], byTurn ? ["Traded value / day (60-session median) · sized by turnover, not market cap", cap ? fmtMoney(cap) : "—"] : ["Market cap", cap ? fmtCapOf(r.sec) : "not published"], [byTurn ? "Share of traded value in view" : "Weight in view", tot ? `${((cap / tot) * 100).toFixed(2)}%` : "—"],
            [`Return ${h} (${ccy === "USD" ? "USD" : "local"})`, fmtPct(ret)], [`RSC vs country ${h === "1W" ? "1M" : h}`, fmtPct(f[`rscChg_country_${h === "1W" ? "1M" : h}`])],
            ["RSI (W)", fmtNum(f.rsiW, 1)], ["MMA (W)", f.mmaW || "—"], ["Sector", r.sec.sector], ["Cap segment", r.sec.capSegment || "—"]],
        };
      });
    }
    if (!data) return [];
    // constituents of each group, found in ONE pass over the rows (it was one full pass per group per render)
    const needRows = ["mma", "rsi", "rsc", "score", "fund", "ww", "glocom"].includes(colorBy);
    const byScope = new Map(groups.map((g) => [g.scope, []]));
    if (needRows) {
      const parsed = groups.map((g) => [g.scope, parseScope(g.scope)]);
      for (const r of d.rows) for (const [sc, ps] of parsed) if (matchParsed(r, ps)) byScope.get(sc).push(r);
    }
    const rowsOf = (sc) => byScope.get(sc) || [];
    const parentRet = changeOver(data.parent, HBARS[h]);
    const capTot = data.cap.reduce((a, c) => a + (c?.cap?.at(-1) || 0), 0);
    return groups.map((g, i) => {
      const se = data.ser[i];
      if (!se) return null;
      const ret = changeOver(se, HBARS[h]);
      const val = s.relative && ret != null && parentRet != null ? ret - parentRet : ret;
      const capNow = data.cap[i]?.cap?.at(-1) || 0;
      let color = divergingColor(val, h === "1W" ? 4 : h === "1M" ? 8 : 15), sub = fmtPct(val);
      if (colorBy === "ewcw" && data.other[i]) { const o = changeOver(data.other[i], HBARS[h]); const x = s.family === "CW" ? o - ret : ret - o; color = divergingColor(x, 6); sub = `EW-CW ${fmtPct(x)}`; }
      if (colorBy === "mma" || colorBy === "rsi" || colorBy === "rsc" || colorBy === "score" || colorBy === "fund" || colorBy === "ww" || colorBy === "glocom") {
        // aggregate the stock metric cap-weighted over the group's constituents
        const rs = rowsOf(g.scope);
        const key = { rsc: `rscChg_country_${h === "1W" ? "1M" : h}`, rsi: "rsiW", score: "score", fund: "revenueGrowthYoY", ww: "wwChange4", glocom: "glocomCode" }[colorBy];
        if (colorBy === "mma") { const b = rs.filter((r) => r.flat.mmaW === "bull").length; const pct = rs.length ? (b / rs.length) * 100 : null; color = divergingColor(pct != null ? pct - 30 : null, 30); sub = `${pct?.toFixed(0) ?? "—"}% bullish MMA`; }
        else if (colorBy === "glocom" && g.scope.startsWith("C:") && g.scope.includes("|S:")) { const v = rs.find((r) => r.flat.sectorGlocomCode != null)?.flat; color = GLOCOM_COL(v?.sectorGlocomCode); sub = v?.sectorGlocom || "—"; }
        else { let a = 0, w = 0; for (const r of rs) { const v = r.flat[key]; const c = capOf(r.sec); if (v != null && c) { a += v * c; w += c; } } const v = w ? a / w : null; color = colorBy === "glocom" ? GLOCOM_COL(v != null ? Math.round(v) : null) : divergingColor(colorBy === "rsi" || colorBy === "score" ? (v != null ? v - 50 : null) : v, colorBy === "rsi" ? 20 : 15); sub = v != null ? `${fmtNum(v, 1)}` : "—"; }
      }
      return {
        key: g.scope, label: g.name, size: sizeBy === "equal" ? 1 : Math.max(capNow, 1), color, sub, fg: colorBy === "glocom" ? GLOCOM_FG(color) : undefined,
        onClick: g.drill ? () => navigate("heatmap", { ...q, ...g.drill }) : undefined,
        tip: [[`${s.family} return ${h}`, fmtPct(ret)], ["vs parent", fmtPct(ret != null && parentRet != null ? ret - parentRet : null)], ["Market cap (USD)", fmtMoney(capNow)],
          ["Index weight", capTot ? `${((capNow / capTot) * 100).toFixed(2)}%` : "—"], ["Constituents", se.n?.at(-1) ?? "—"]],
      };
    }).filter(Boolean);
  }, [level, stockRows, data, groups, colorBy, sizeBy, h, ccy, s.relative, s.family, d.rows, q.country, q.region, q.sector, q.cap, q.ig, q.level, q.color, q.size, live]); // eslint-disable-line react-hooks/exhaustive-deps
  // the controls repaint at once; the (possibly thousands of) tiles follow when the browser has time
  const shown = useDeferredValue(items);
  const stale = shown !== items;
  // the section tabs (Shankar Sir, Dec 2026): live market, sectoral, macro / country, regions, and the heatmap dashboard
  const view = level === "stocks" && q.country && !q.sector ? "live" : level === "sectors" ? "sectoral" : level === "countries" || level === "classes" ? "macro" : level === "regions" ? "regions" : "drill";
  const goView = (v) => {
    const c = q.country || (cat === "us" ? "United States" : cat === "india" ? "India" : null);
    if (v === "live") return navigate("heatmap", { cat: c === "United States" ? "us" : "india", level: "stocks", country: c || (d.settings.market === "US" ? "United States" : "India"), h: "1D", color: "ret" });
    if (v === "sectoral") return navigate("heatmap", { cat: c ? cat : "global", level: "sectors", ...(c ? { country: c } : {}) });
    if (v === "macro") return navigate("heatmap", { cat: "global", level: "countries" });
    return navigate("heatmap", { cat: "global", level: "regions" });
  };

  return (
    <div className="stack">
      <Tabs value={view} onChange={goView} tabs={[{ value: "live", label: "Live Market" }, { value: "sectoral", label: "Sectoral" }, { value: "macro", label: "Macro / Countries" }, { value: "regions", label: "Regions" }, ...(view === "drill" ? [{ value: "drill", label: "Drill-Down" }] : [])]} />
      <PageHead title={drillTitle(q, level) || (CAT_BY_KEY.get(cat)?.label ? (/heatmap$/i.test(CAT_BY_KEY.get(cat).label) ? CAT_BY_KEY.get(cat).label : `${CAT_BY_KEY.get(cat).label} Heatmap`) : "Heatmap")} sub={`Tile size = ${sizeBy === "cap" ? "market cap" : sizeBy === "weight" ? "index weight" : "equal"}; colour = ${COLOR_BY.find((c) => c.value === colorBy)?.label}. Click a tile to drill down.`}>
        <Seg value={level} options={[{ value: "regions", label: "Regions" }, { value: "classes", label: "DM/EM" }, { value: "countries", label: "Countries" }, { value: "sectors", label: "Sectors" }, { value: "caps", label: "Caps" }, { value: "stocks", label: "Stocks" }]} onChange={(v) => set({ level: v })} />
      </PageHead>
      <div className="row">
        <Seg value={s.family} options={["CW", "EW"]} onChange={(v) => d.setSetting("family", v)} />
        <Seg value={s.ccy} options={[{ value: "LCL", label: "Local" }, { value: "USD", label: "USD" }]} onChange={(v) => d.setSetting("ccy", v)} />
        <Seg value={s.relative ? "rel" : "abs"} options={[{ value: "abs", label: "Absolute" }, { value: "rel", label: "Relative" }]} onChange={(v) => d.setSetting("relative", v === "rel")} />
        <Seg value={h} options={level === "stocks" ? ["1D", "1W", "1M", "3M", "6M", "12M"] : ["1W", "1M", "3M", "6M", "12M"]} onChange={(v) => (v === "1D" ? set({ h: "1D" }) : (d.setSetting("horizon", v), set({ h: undefined })))} />
        <Seg value={s.capFilter} options={["All", ...CAPS]} onChange={(v) => d.setSetting("capFilter", v)} title="Cap segment (stock level)" />
        <Select label="Colour" value={colorBy} options={COLOR_BY.filter((c) => c.value !== "glocom" || !glocomHidden())} onChange={(v) => set({ color: v })} />
        <Select label="Size" value={sizeBy} options={[{ value: "cap", label: "Market cap" }, { value: "weight", label: "Index weight" }, { value: "equal", label: "Equal" }]} onChange={(v) => set({ size: v })} />
        {(q.region || q.country || q.sector) && <button className="btn sm" onClick={() => navigate("heatmap", { cat: "global", level: "regions", color: q.color, size: q.size })}>↑ Back to global</button>}
        <span className="small muted">{[q.region, q.country, q.sector, q.cap].filter(Boolean).join(" › ")}</span>
      </div>
      {loading && level !== "stocks" ? <Loading /> : <div style={{ opacity: stale ? 0.6 : 1, transition: "opacity .15s" }}><Treemap items={shown} height={Math.max(420, Math.min(760, window.innerHeight - 230))} /></div>}
      {level === "stocks" && !q.country && !q.region && !q.sector && <div className="small muted">Showing the 600 largest stocks; pick a region, country or sector to see all of its constituents.</div>}
    </div>
  );
}

function parseScope(scope) {
  return { crossMarket: !/(^|\|)C:/.test(scope), parts: scope.split("|").map((p) => p.split(/:(.*)/s)).filter(([t]) => t !== "G") };
}
function matchParsed(r, { crossMarket, parts }) {
  const x = r.sec;
  for (const [t, v] of parts) {
    if (t === "R" && x.region !== v) return false;
    if (t === "M" && x.classification !== v) return false;
    if (t === "C" && x.country !== v) return false;
    if (t === "S" && (crossMarket ? (x.gicsSector || x.sector) : x.sector) !== v) return false;
    if (t === "K" && x.capSegment !== v) return false;
  }
  return true;
}
