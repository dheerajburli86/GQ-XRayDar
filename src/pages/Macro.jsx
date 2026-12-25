// Macro: the big picture around the stock market, for India and for the world (Shankar Sir, Dec 2026).
// Every number is a stored series: exchange indices (price_history), house indices, cross-asset funds (tas_xasset),
// chart-only series such as US yields and the dollar index (tas_extra_series) and FX fixings (tas_fx). Nothing is
// estimated here; a series the database does not hold is listed as missing, never filled.
import Film from "../components/Film.jsx";
import { IndiaMacro } from "../components/IndiaMacro.jsx";
import { MacroCalendar } from "../components/MacroCalendar.jsx";
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { navigate } from "../lib/router.js";
import { PageHead, Seg, Loading, Empty, MarketBar } from "../components/ui.jsx";
import { TvChart, PALETTE } from "../components/TvChart.jsx";
import { loadInstrument, loadFx } from "../lib/series.js";
import { loadSeries } from "../lib/xasset.js";
import { fmtNum, fmtPct } from "../lib/format.js";

// [section, label, source] ; source: s:<symbol in universe> | x:<extra key> | xa:<cross-asset key> | fx:<ccy per USD>
const SETS = {
  India: [
    ["Equity indices", "Nifty 50", "s:india_indices:NIFTY 50"], ["Equity indices", "Sensex", "s:india_indices:SENSEX"], ["Equity indices", "Nifty 500", "s:india_indices:NIFTY 500"],
    ["Equity indices", "Nifty Bank", "s:india_indices:NIFTY BANK"], ["Equity indices", "India equities in USD (GQ)", "xa:EQ_IN"],
    ["Volatility", "India VIX", "s:india_indices:INDIA VIX"],
    ["Currency", "USD / INR (rupees per dollar)", "fx:INR"], ["Currency", "US dollar index (UUP)", "xa:FX_USD"],
    ["Commodities", "Gold (GLD, USD)", "xa:CM_GOLD"], ["Commodities", "Crude oil (USO, USD)", "xa:CM_OIL"], ["Commodities", "Silver (SLV, USD)", "xa:CM_SILVER"],
    ["Rates", "US 10-year Treasury yield", "x:^TNX"],
  ],
  Global: [
    ["Equity indices", "S&P 500", "s:us_indices:^GSPC"], ["Equity indices", "Nasdaq 100", "s:us_indices:I:NDX"], ["Equity indices", "Dow Jones", "s:us_indices:^DJI"],
    ["Equity indices", "FTSE 100", "s:global_indices:^FTSE"], ["Equity indices", "DAX", "s:global_indices:^GDAXI"], ["Equity indices", "Nikkei 225", "s:global_indices:^N225"],
    ["Equity indices", "Hang Seng", "s:global_indices:^HSI"], ["Equity indices", "Shanghai Composite", "s:global_indices:000001.SS"], ["Equity indices", "Global equities (GQ, USD)", "xa:EQ_GLOBAL"],
    ["Volatility", "VIX", "s:us_indices:I:VIX"],
    ["Rates", "US 13-week T-bill yield", "x:^IRX"], ["Rates", "US 5-year yield", "x:^FVX"], ["Rates", "US 10-year yield", "x:^TNX"], ["Rates", "US 30-year yield", "x:^TYX"],
    ["Currency", "US dollar index (DXY)", "x:DX-Y.NYB"], ["Currency", "Euro (FXE)", "xa:FX_EUR"], ["Currency", "Yen (FXY)", "xa:FX_JPY"], ["Currency", "Pound (FXB)", "xa:FX_GBP"],
    ["Commodities", "Gold", "xa:CM_GOLD"], ["Commodities", "Crude oil", "xa:CM_OIL"], ["Commodities", "Copper", "xa:CM_COPPER"], ["Commodities", "Broad commodities", "xa:CM_BROAD"],
    ["Bonds", "US Treasuries 20y+ (TLT)", "xa:FI_LONG"], ["Bonds", "US Treasuries 7-10y (IEF)", "xa:FI_MID"], ["Bonds", "US high yield (HYG)", "xa:FI_HY"], ["Bonds", "EM sovereign bonds (EMB)", "xa:FI_EM"],
  ],
};
const H = [{ value: 7, label: "1W" }, { value: 30, label: "1M" }, { value: 91, label: "3M" }, { value: 182, label: "6M" }, { value: 365, label: "1Y" }];
const isRate = (sec) => sec === "Rates";

const lastLE = (a, d) => { let lo = 0, hi = a.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= d) { r = m; lo = m + 1; } else hi = m - 1; } return r; };
const back = (date, days) => new Date(Date.parse(date) - days * 86400000).toISOString().slice(0, 10);

async function loadOne(d, src, xa) {
  const [k, ...rest] = src.split(":");
  const v = rest.join(":");
  if (k === "xa") { const s = xa.find((x) => x.key === v); return s ? { time: s.dates, close: s.close } : null; }
  if (k === "x") { const s = await loadInstrument(d.api, { kind: "x", key: v }, d).catch(() => null); return s ? { time: s.time, close: s.close } : null; }
  if (k === "fx") { const f = await loadFx(d.api, v).catch(() => null); return f?.dates?.length ? { time: f.dates, close: f.rate.map((r) => (r > 0 ? 1 / r : null)) } : null; }
  const [univ, sym] = [v.split(":")[0], v.split(":").slice(1).join(":")];
  const sec = d.secs.find((x) => x.universe === univ && x.symbol === sym);
  if (!sec) return null;
  const s = await loadInstrument(d.api, { kind: "sec", id: sec.id }, d).catch(() => null);
  return s ? { time: s.time, close: s.close, id: sec.id } : null;
}

// Global is open since 24 Dec 2026. India is still shown as "coming soon" (owner, Dec 2026): its page below is built but held back
// until the macro data set (India G-sec yields, inflation, GDP ...) is loaded. Set MACRO_READY to true to open them.
const MACRO_READY = true; // 25 Dec 2026: inflation, GDP, factory output, the bond yield and the RBI rate are loaded

export default function Macro({ route }) {
  const m = route.query.m === "India" ? "India" : "Global";
  if (!MACRO_READY && m === "India") return <div className="stack"><MacroSoon m={m} /><MacroCalendar /></div>;
  return <div className="stack"><MacroLive route={route} /><MacroCalendar /></div>;
}

function MacroSoon({ m }) {
  return (
    <div className="stack">
      <MarketBar value={m} options={[{ value: "India", label: "India" }, { value: "Global", label: "Global" }]} onChange={(v) => navigate("macro", { m: v })} />
      <div className="card coming-soon">
        <Film scene="soon" /><div className="cs-badge">Coming soon</div>
        <h1>{m} Macro</h1>
        <p className="muted">{m === "India" ? "Interest rates, inflation, growth, the rupee, oil and gold, and how they move Indian shares." : "US and world interest rates, the dollar and other currencies, commodities, bonds and the main world indices."} This section is being prepared and will open here.</p>
      </div>
    </div>
  );
}

function MacroLive({ route }) {
  const d = useData();
  const m = route.query.m === "India" ? "India" : "Global";
  const [days, setDays] = useState(30);
  const [chartSec, setChartSec] = useState("Equity indices");
  const { data, loading } = useAsync(async () => {
    const xa = await loadSeries().catch(() => []);
    const out = await Promise.all(SETS[m].map(async ([section, label, src]) => ({ section, label, src, s: await loadOne(d, src, xa) })));
    return out;
  }, [m]);
  const rows = useMemo(() => (data || []).map((x) => {
    if (!x.s?.time?.length) return { ...x, missing: true };
    const t = x.s.time, c = x.s.close, i = c.length - 1, last = c[i], date = t[i];
    const j = lastLE(t, back(date, days));
    const prev = j >= 0 ? c[j] : null;
    const chg = prev != null && last != null ? (isRate(x.section) ? last - prev : prev > 0 ? (last / prev - 1) * 100 : null) : null;
    return { ...x, last, date, chg };
  }), [data, days]);
  const sections = [...new Set(SETS[m].map(([s]) => s))];
  const lines = useMemo(() => rows.filter((r) => r.section === chartSec && !r.missing).map((r, k) => {
    const t = r.s.time, c = r.s.close, from = back(r.date, 365), i0 = t.findIndex((x) => x >= from);
    if (i0 < 0) return null;
    const base = c[i0];
    const pts = [];
    for (let i = i0; i < t.length; i++) if (c[i] != null) pts.push({ time: t[i], value: isRate(chartSec) ? c[i] : base > 0 ? (c[i] / base) * 100 : null });
    return { id: r.label, type: "line", data: pts.filter((p) => p.value != null), options: { color: PALETTE[k % PALETTE.length], lineWidth: 2, title: r.label } };
  }).filter(Boolean), [rows, chartSec]);
  const missing = rows.filter((r) => r.missing);
  return (
    <div className="stack">
      <MarketBar value={m} options={[{ value: "India", label: "India" }, { value: "Global", label: "Global" }]} onChange={(v) => navigate("macro", { m: v })} />
      <PageHead title={`Macro · ${m}`} sub={m === "India" ? "Indian indices, volatility, the rupee, gold, oil and the US 10-year yield that moves foreign money in and out of India." : "World indices, US interest rates, the dollar and other currencies, commodities and bonds."}>
        <Seg value={days} options={H} onChange={setDays} />
      </PageHead>
      {m === "India" && <IndiaMacro />}
      {loading ? <Loading what="macro series" /> : (
        <>
          {sections.map((sec) => (
            <div className="card" key={sec}>
              <div className="h3">{sec}{isRate(sec) ? " (change in percentage points)" : ""}</div>
              <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
                {rows.filter((r) => r.section === sec && !r.missing).map((r) => (
                  <div key={r.label} className={`card tight macro-tile ${r.s?.id ? "click" : ""}`} onClick={r.s?.id ? () => navigate(`stock/${r.s.id}`) : undefined} title={`Latest ${r.date}`}>
                    <div className="small muted">{r.label}</div>
                    <div style={{ fontWeight: 700, fontSize: "1.15em" }}>{fmtNum(r.last, r.last >= 100 ? 0 : 2)}{isRate(sec) ? "%" : ""}</div>
                    <div className={r.chg > 0 ? "pos" : r.chg < 0 ? "neg" : "muted"}>{r.chg == null ? "—" : isRate(sec) ? `${r.chg > 0 ? "+" : ""}${r.chg.toFixed(2)} pts` : fmtPct(r.chg)} <span className="muted small">{H.find((x) => x.value === days)?.label}</span></div>
                  </div>
                ))}
                {!rows.some((r) => r.section === sec && !r.missing) && <span className="small muted">No data held for this section.</span>}
              </div>
            </div>
          ))}
          <div className="card">
            <div className="row between wrap"><div className="h3">1-year chart {isRate(chartSec) ? "(yield, %)" : "(rebased to 100)"}</div><Seg value={chartSec} options={sections} onChange={setChartSec} /></div>
            {lines.length ? <TvChart height={320} series={lines} /> : <Empty>No series to draw.</Empty>}
          </div>
          {missing.length > 0 && <div className="small muted">Not held in the database yet: {missing.map((r) => r.label).join(", ")}.</div>}
        </>
      )}
    </div>
  );
}
