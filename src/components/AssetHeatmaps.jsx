// Flat heatmaps under Heatmaps: watchlist, portfolio, ETFs, exchange indices, crypto, currency and commodities.
// One tile per instrument, coloured by its return over the chosen period (stored end-of-day figures; the portfolio
// can also be coloured by its gain since bought). India / US / Global drill heatmaps are in pages/Heatmap.jsx.
import { useDeferredValue, useMemo } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate, href } from "../lib/router.js";
import { usePersistent } from "../lib/storage.js";
import { PageHead, Seg, Select, Empty, Loading } from "./ui.jsx";
import { Treemap, divergingColor } from "./Treemap.jsx";
import { fmtPct, fmtNum, fmtMoney, fmtCapOf } from "../lib/format.js";
import { capOf } from "../../engine/turnover.js";
import { etfAumOf } from "../lib/etfAum.js";
import { loadSeries } from "../lib/xasset.js";
import { xReturns } from "../../engine/crossAsset.js";
import { usePmsData } from "../lib/pmsData.js";
import { CAT_BY_KEY } from "../lib/heatmapCats.js";

export const ASSET_CATS = new Set(["watchlist", "portfolio", "etfs", "indices", "crypto", "currency", "commodities"]);
const HS = ["1D", "1W", "1M", "3M", "6M", "12M"];
const SCALE = { "1D": 3, "1W": 4, "1M": 8, "3M": 15, "6M": 20, "12M": 30 };
const UNIV = {
  etfs: { India: ["india_etfs"], US: ["us_etfs"], Global: ["global_etfs"] },
  indices: { India: ["india_indices"], US: ["us_indices"], Global: ["global_indices"] },
};
const MAX_TILES = 600;

function tile(r, h, size, extraTip = []) {
  const f = r.flat, v = f[`ret${h}`];
  return {
    key: r.id, label: r.sec.symbol, title: `${r.sec.symbol} · ${r.sec.name}`, size: Math.max(size, 1e-9), color: divergingColor(v, SCALE[h]), sub: fmtPct(v),
    onClick: () => navigate(`stock/${r.id}`),
    tip: [["Price", `${fmtNum(f.close)} ${r.sec.currency || ""}`], [`Return ${h}`, fmtPct(v)], ...HS.filter((x) => x !== h).map((x) => [`Return ${x}`, fmtPct(f[`ret${x}`])]), ...extraTip],
  };
}

export function AssetHeatmap({ cat, q }) {
  const d = useData();
  const h = HS.includes(q.h) ? q.h : "1D";
  const set = (p) => navigate("heatmap", { ...q, cat, ...p });
  const label = CAT_BY_KEY.get(cat)?.label || cat;
  const hSeg = <Seg value={h} options={HS} onChange={(v) => set({ h: v })} />;
  if (cat === "portfolio") return <PortfolioHeat q={q} h={h} set={set} hSeg={hSeg} />;
  if (cat === "crypto") return <CryptoHeat h={h} hSeg={hSeg} />;
  return <RowsHeat d={d} cat={cat} q={q} h={h} set={set} hSeg={hSeg} label={label} />;
}

function RowsHeat({ d, cat, q, h, set, hSeg, label }) {
  const [wls] = usePersistent("watchlists", {});
  const wlIds = Object.keys(wls || {});
  const wl = cat === "watchlist" ? (wls[q.wl] ? q.wl : wlIds[0]) : null;
  const mkt = ["India", "US", "Global"].includes(q.mkt) ? q.mkt : d.settings.market === "US" ? "US" : "India";
  const sizeBy = q.size || "auto";
  const { rows, note } = useMemo(() => {
    let rs = [];
    if (cat === "watchlist") rs = (wls[wl]?.ids || []).map((id) => d.rowById.get(id)).filter(Boolean);
    else if (cat === "currency") rs = d.rows.filter((r) => r.sec.assetClass === "Currency");
    else if (cat === "commodities") rs = d.rows.filter((r) => r.sec.assetClass === "Commodity");
    else { const u = new Set(UNIV[cat][mkt]); rs = d.rows.filter((r) => u.has(r.sec.universe) && (cat !== "etfs" || r.sec.assetClass === "ETF")); }
    let n = null;
    if (rs.length > MAX_TILES) {
      const total = rs.length;
      n = `Showing the ${MAX_TILES} largest of ${total}.`;
      rs = [...rs].sort((a, b) => (etfAumOf(b.sec) || capOf(b.sec) || 0) - (etfAumOf(a.sec) || capOf(a.sec) || 0)).slice(0, MAX_TILES);
    }
    return { rows: rs, note: n };
  }, [cat, wl, wls, mkt, d.rows, d.rowById]);
  const items = useMemo(() => rows.map((r) => {
    const aum = etfAumOf(r.sec), cap = capOf(r.sec);
    const size = sizeBy === "equal" ? 1 : aum || cap || 1;
    return tile(r, h, size, [[aum ? "AUM" : "Market cap", aum ? fmtMoney(aum) : cap ? fmtCapOf(r.sec) : "—"]]);
  }), [rows, h, sizeBy]);
  const shown = useDeferredValue(items);
  const hasSize = rows.some((r) => etfAumOf(r.sec) || capOf(r.sec));
  return (
    <div className="stack">
      <PageHead title={cat === "etfs" || cat === "indices" ? `${mkt} ${cat === "etfs" ? "ETF" : "Indices"} Heatmap` : `${label}${/heatmap/i.test(label) ? "" : " Heatmap"}`} sub={`Colour = return over ${h} (local currency, latest close). ${hasSize ? "Tile size = market cap or fund size (AUM)." : "Tiles are equal size."} Click a tile to open it.`} />
      <div className="row wrap">
        {hSeg}
        {(cat === "etfs" || cat === "indices") && <Seg value={mkt} options={["India", "US", "Global"]} onChange={(v) => set({ mkt: v })} />}
        {cat === "watchlist" && wlIds.length > 0 && <Select label="Watchlist" value={wl} options={wlIds.map((k) => ({ value: k, label: `${wls[k].name} (${wls[k].ids?.length || 0})` }))} onChange={(v) => set({ wl: v })} />}
        {hasSize && <Seg value={sizeBy === "equal" ? "equal" : "auto"} options={[{ value: "auto", label: "Size by value" }, { value: "equal", label: "Equal size" }]} onChange={(v) => set({ size: v })} />}
        <span className="small muted">{rows.length} tiles{note ? ` · ${note}` : ""}</span>
      </div>
      {cat === "watchlist" && !wlIds.length ? <Empty>No watchlists yet. <a href={href("watchlists")}>Make one</a> and it shows here.</Empty>
        : !rows.length ? <Empty>Nothing to show here yet.</Empty>
        : <Treemap items={shown} height={Math.max(420, Math.min(720, window.innerHeight - 260))} />}
    </div>
  );
}

function PortfolioHeat({ q, h, set, hSeg }) {
  const d = useData();
  const [pfs] = usePersistent("portfolios", []);
  const list = Array.isArray(pfs) ? pfs : [];
  const pf = list.find((p) => p.id === q.pf) || list[0] || null;
  const m = usePmsData(pf, d);
  const color = q.color === "gain" ? "gain" : "ret";
  const items = useMemo(() => m.openRows.map((r) => {
    const f = r.sec ? d.rowById.get(r.sec.id)?.flat : null;
    const v = color === "gain" ? (r.unrealPct != null ? r.unrealPct * 100 : null) : h === "1D" && r.dayPct != null ? r.dayPct * 100 : f?.[`ret${h}`] ?? null;
    return {
      key: r.ref, label: r.label, title: r.sec ? `${r.sec.symbol} · ${r.sec.name}` : r.label, size: Math.max(r.mvBase || 0, 1e-9),
      color: divergingColor(v, color === "gain" ? 40 : SCALE[h]), sub: fmtPct(v),
      onClick: r.sec ? () => navigate(`stock/${r.sec.id}`) : undefined,
      tip: [["Value", `${fmtNum(r.mvBase, 0)} ${m.base}`], ["Weight", r.weight != null ? `${(r.weight * 100).toFixed(2)}%` : "—"], ["Quantity", fmtNum(r.qty, 0)], ["Gain since bought", fmtPct(r.unrealPct != null ? r.unrealPct * 100 : null)], [`Return ${h}`, fmtPct(f?.[`ret${h}`])]],
    };
  }), [m.openRows, h, color, d.rowById, m.base]);
  return (
    <div className="stack">
      <PageHead title="Portfolio Heatmap" sub={`Your open holdings. Tile size = what each holding is worth (${m.base}); colour = ${color === "gain" ? "gain or loss since you bought" : `return over ${h}`}. End-of-day prices.`} />
      <div className="row wrap">
        {list.length > 0 && <Select label="Portfolio" value={pf?.id} options={list.map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => set({ pf: v })} />}
        <Seg value={color} options={[{ value: "ret", label: "Return over period" }, { value: "gain", label: "Gain since bought" }]} onChange={(v) => set({ color: v })} />
        {color === "ret" && hSeg}
      </div>
      {!pf ? <Empty>No portfolio yet. <a href={href("portfolio")}>Add your holdings</a> in Your Portfolio Manager and they appear here.</Empty>
        : m.loading ? <Loading what="prices" /> : !items.length ? <Empty>This portfolio has no open holdings.</Empty>
        : <Treemap items={items} height={Math.max(420, Math.min(680, window.innerHeight - 260))} />}
    </div>
  );
}

function CryptoHeat({ h, hSeg }) {
  const { data, loading } = useAsync(loadSeries, []);
  const items = useMemo(() => (data || []).filter((s) => s.cls === "Crypto").map((s) => {
    const r = xReturns(s), v = r[h] != null ? r[h] * 100 : null;
    return { key: s.key, label: s.label.split(" (")[0], title: s.label, size: 1, color: divergingColor(v, SCALE[h] * 2), sub: fmtPct(v), tip: [["Last", s.dates.at(-1)], ...HS.map((x) => [`Return ${x}`, fmtPct(r[x] != null ? r[x] * 100 : null)]), ["Source", s.source || "—"]] };
  }), [data, h]);
  return (
    <div className="stack">
      <PageHead title="Crypto Heatmap" sub={`Bitcoin and ether, through the US-listed funds that hold them (prices in USD). Colour = return over ${h}.`} />
      <div className="row">{hSeg}</div>
      {loading ? <Loading /> : !items.length ? <Empty>No crypto series yet (the server builds them once a day).</Empty> : <Treemap items={items} height={360} />}
      <div className="small muted">Single coins are not carried in XRayDar for now; the two funds stand in for bitcoin and ether.</div>
    </div>
  );
}
