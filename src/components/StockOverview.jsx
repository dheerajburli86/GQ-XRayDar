// Stock page overview, laid out like a broker's quote page (owner, 2026-12-07; Moneycontrol as the reference):
// the last session's prices, ranges, volume and delivery, valuation and the company profile.
// Every figure is read from stored data (price_history bars, the engine's snapshot, FMP statements and profile,
// exchange delivery files) or computed in engine/valuation.js. Nothing here is a forecast.
import { useEffect, useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { valuationRatios, statementTable } from "../../engine/valuation.js";
import { fmtMoney } from "../lib/format.js";
import { Seg } from "./ui.jsx";

const ok = (v) => v != null && Number.isFinite(+v);
const median = (xs) => { const a = xs.filter((x) => ok(x) && x > 0).sort((p, q) => p - q); if (!a.length) return null; const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

export function StockOverview({ sec, inst, snap, variant = "full" }) {
  const d = useData();
  const india = sec.country === "India";
  const loc = india ? "en-IN" : "en-US";
  const n2 = (v, dp = 2) => (ok(v) ? (+v).toLocaleString(loc, { minimumFractionDigits: dp, maximumFractionDigits: dp }) : "—");
  const n0 = (v) => (ok(v) ? Math.round(+v).toLocaleString(loc) : "—");
  const { data: f } = useAsync(() => (d.api.fundamentals ? d.api.fundamentals(sec.id).catch(() => null) : null), [sec.id]);
  const { data: ex } = useAsync(() => (d.api.stockExtras ? d.api.stockExtras(sec).catch(() => null) : null), [sec.id]);
  const [more, setMore] = useState(false);
  const [per, setPer] = useState("quarter");
  const [heroTab, setHeroTab] = useState("overview");

  const k = useMemo(() => {
    const t = inst?.time || [], n = t.length;
    if (!n) return null;
    const i = n - 1, c = inst.close, h = inst.high || c, l = inst.low || c, o = inst.open || c, v = inst.volume || [];
    let ath = -Infinity, atl = Infinity, athD = null, atlD = null;
    for (let j = 0; j < n; j++) { if (ok(h[j]) && h[j] > ath) { ath = h[j]; athD = t[j]; } if (ok(l[j]) && l[j] > 0 && l[j] < atl) { atl = l[j]; atlD = t[j]; } }
    // 52-week range from the bars' own highs / lows over the last 365 calendar days (as quote pages show it)
    const from = new Date(Date.parse(t[i]) - 365 * 864e5).toISOString().slice(0, 10);
    let h52 = -Infinity, l52 = Infinity;
    for (let j = n - 1; j >= 0 && t[j] >= from; j--) { if (ok(h[j]) && h[j] > h52) h52 = h[j]; if (ok(l[j]) && l[j] > 0 && l[j] < l52) l52 = l[j]; }
    const last20 = v.slice(Math.max(0, n - 20)).filter(ok);
    return { date: t[i], open: o[i], high: h[i], low: l[i], close: c[i], prev: n > 1 ? c[i - 1] : null, vol: v[i], value: ok(v[i]) ? v[i] * c[i] : null,
      avgVol20: last20.length ? last20.reduce((a, x) => a + x, 0) / last20.length : null, ath, athD, atl, atlD, h52: Number.isFinite(h52) ? h52 : null, l52: Number.isFinite(l52) ? l52 : null };
  }, [inst]);

  const val = useMemo(() => (f ? valuationRatios(f, { price: k?.close ?? snap?.close, priceCurrency: sec.currency }) : null), [f, k, snap, sec.currency]);
  const sectorPe = useMemo(() => median((d.rows || []).filter((r) => { const s = d.secById.get(r.id); return s && s.assetClass === "Stock" && s.country === sec.country && s.sector === sec.sector; }).map((r) => r.flat?.pe)), [d.rows, d.secById, sec.country, sec.sector]);
  const fin = useMemo(() => (f ? statementTable(f, "income", per, 5) : null), [f, per]);
  const p = f?.profile || {};
  const fs = snap?.f || {};
  const pe = fs.pe ?? val?.pe;
  const delivery = ex?.delivery || [];
  // India: the exchanges' own traded quantity (NSE, as broker pages quote it) when the delivery file has the session;
  // the stored bar can be the BSE line for a stock held on its BSE token (HFCL), which understates volume
  const dlLast = india ? delivery.find((r) => r.date === k?.date) : null;
  const nseVol = ok(dlLast?.traded_qty) ? +dlLast.traded_qty : null;
  const nse20 = india ? delivery.map((r) => r.traded_qty).filter(ok).map(Number) : [];
  const vol = nseVol ?? k?.vol;
  const avgVol = nse20.length >= 10 ? nse20.reduce((a, x) => a + x, 0) / nse20.length : k?.avgVol20;
  const delAvg = delivery.length ? (() => { const r = delivery.filter((x) => ok(x.traded_qty) && x.traded_qty > 0 && ok(x.delivery_qty)); const tq = r.reduce((a, x) => a + +x.traded_qty, 0); return tq ? (100 * r.reduce((a, x) => a + +x.delivery_qty, 0)) / tq : null; })() : null;

  const cap = india ? (sec.capLocal != null ? `₹${n2(sec.capLocal / 1e7)} Cr` : "—") : fmtMoney(sec.capUsdNow ?? sec.capUsd);
  const pctVs = (a, b) => (ok(a) && ok(b) && b ? ` (${a >= b ? "+" : ""}${(((a - b) / b) * 100).toFixed(2)}%)` : "");
  const sameCcy = !val || val.comparable;

  const cols = [
    [["Open", n2(k?.open)], ["Previous close", n2(k?.prev)], ["Volume", n0(vol), nseVol != null ? `NSE${ok(dlLast?.bse_traded_qty) ? ` · BSE ${n0(dlLast.bse_traded_qty)}` : ""}` : null], [india ? "Value (₹ lakh)" : `Value (${sec.currency || ""})`, india ? n2(ok(vol) && ok(k?.close) ? (vol * k.close) / 1e5 : null) : n0(k?.value)], ["Beta", ok(p.beta) ? n2(p.beta) : "—"], [india ? "Mkt cap (₹ Cr)" : "Market cap", india ? (sec.capLocal != null ? n2(sec.capLocal / 1e7) : "—") : cap]],
    [["High", n2(k?.high)], ["Low", n2(k?.low)], ["52 week high", n2(k?.h52 ?? snap?.day?.high52)], ["52 week low", n2(k?.l52 ?? snap?.day?.low52)], ...(india ? [["Face value", ex?.faceValue != null ? n2(ex.faceValue, 0) : "—"]] : []), ["Change", ok(k?.close) && ok(k?.prev) ? `${n2(k.close - k.prev)}${pctVs(k.close, k.prev)}` : "—"]],
    [["All time high", n2(k?.ath), k?.athD], ["All time low", n2(k?.atl), k?.atlD], ["20D avg volume", n0(avgVol), nse20.length >= 10 ? `NSE, ${nse20.length} sessions` : null], ...(india ? [["20D avg delivery (%)", ok(delAvg) ? n2(delAvg) : "—", ok(delAvg) ? `NSE, ${delivery.length} sessions` : null]] : []), ["Book value per share", sameCcy && ok(val?.bookPerShare) ? n2(val.bookPerShare) : "—"], ["Dividend yield (%)", ok(val?.dividendYield) ? n2(val.dividendYield) : "—"]],
    [["TTM EPS", sameCcy && ok(val?.eps) ? n2(val.eps) : "—", ok(fs.epsGrowthYoY) ? `${fs.epsGrowthYoY > 0 ? "+" : ""}${fs.epsGrowthYoY}% YoY` : null], ["TTM PE", ok(pe) ? n2(pe) : "—", ok(pe) && ok(sectorPe) ? (pe < sectorPe ? "below sector" : "above sector") : null], ["P/B", ok(val?.pb) ? n2(val.pb) : "—"], ["Sector PE", ok(sectorPe) ? n2(sectorPe) : "—", ok(sectorPe) ? `median, ${sec.sector}` : null], ["ROE (%)", ok(fs.roe ?? val?.roe) ? n2(fs.roe ?? val?.roe) : "—"], ["Debt / equity", ok(fs.debtToEquity) ? n2(fs.debtToEquity) : "—"]],
  ];

  const about = [["Sector", sec.sector], ["Industry", sec.industryGroup], ["Sub-industry", sec.subIndustry], ["CEO / MD", p.ceo], ["Employees", ok(p.fullTimeEmployees) ? n0(p.fullTimeEmployees) : null], ["Listed since", p.ipoDate], ["ISIN", sec.isin || p.isin], ["Exchange", p.exchangeFullName || sec.exchange], ["Website", p.website ? <a href={p.website} target="_blank" rel="noreferrer">{p.website.replace(/^https?:\/\//, "")}</a> : null], ["Headquarters", [p.city, p.state].filter(Boolean).join(", ") || null]].filter(([, v]) => v);
  const desc = p.description || "";

  const ovCard = (
      <div className="card">
        <div className="row between wrap" style={{ marginBottom: 8 }}><h3 style={{ margin: 0 }}>Overview</h3><span className="small muted">Last session {k?.date || snap?.asOf || "—"} · prices in {sec.currency || "local currency"}{india ? " · NSE / BSE" : ""}</span></div>
        <div className="ov-grid">
          {cols.map((col, ci) => (
            <div key={ci} className="ov-col">
              {col.map(([label, v, note]) => <div key={label} className="ov-row"><span className="ov-l">{label}{note ? <span className="ov-note">{note}</span> : null}</span><span className="ov-v">{v}</span></div>)}
            </div>
          ))}
        </div>
        {val && !val.comparable && val.notes?.length ? <div className="small muted" style={{ marginTop: 6 }}>{val.notes[0]}</div> : null}
        <div className="small muted" style={{ marginTop: 6 }}>TTM = last four reported quarters ({val?.basis || fs.basis || "statements not stored"}{val?.asOf ? `, to ${val.asOf}` : ""}). Market cap = shares × last close (estimate). Sector PE = median P/E of {sec.country} {sec.sector} stocks with a positive P/E.</div>
      </div>
  );
  const aboutCard = (
        <div className="card">
          <h3>About {sec.name}</h3>
          {desc ? <div style={{ lineHeight: 1.55 }}>{more || desc.length < 600 ? desc : `${desc.slice(0, 600).replace(/\s+\S*$/, "")}… `}{desc.length >= 600 && <a href="#" onClick={(e) => { e.preventDefault(); setMore(!more); }}>{more ? " Show less" : "Read more"}</a>}</div>
            : <div className="small muted">No company description is stored for {sec.symbol}.</div>}
          {about.length > 0 && <table className="tbl" style={{ marginTop: 8 }}><tbody>{about.map(([a, b]) => <tr key={a}><td className="muted" style={{ width: 140 }}>{a}</td><td>{b}</td></tr>)}</tbody></table>}
        </div>
  );
  const resultsCard = (
        <div className="card">
          <div className="row between"><h3 style={{ margin: 0 }}>Financial results</h3><Seg value={per} options={[{ value: "quarter", label: "Quarterly" }, { value: "annual", label: "Annual" }]} onChange={setPer} /></div>
          {!fin?.periods?.length ? <div className="small muted" style={{ marginTop: 8 }}>No financial statements are stored for {sec.symbol}.</div> : (
            <div style={{ overflowX: "auto", marginTop: 8 }}>
              <table className="tbl"><thead><tr><th>{fin.currency === "INR" ? "₹ Cr" : `${fin.currency || ""} M`}</th>{fin.periods.map((x) => <th key={x} className="num">{x}</th>)}</tr></thead><tbody>
                {fin.lines.map((ln) => <tr key={ln.key}><td className="muted">{ln.label}</td>{ln.values.map((v, i) => <td key={i} className="num">{ln.key.startsWith("eps") ? n2(v) : fin.currency === "INR" ? n2(v / 1e7) : n2(v / 1e6)}</td>)}</tr>)}
              </tbody></table>
            </div>)}
          <div className="row wrap small" style={{ gap: 14, marginTop: 8 }}>
            <span>Revenue growth <b>{ok(fs.revenueGrowthYoY) ? `${fs.revenueGrowthYoY}%` : "—"}</b></span>
            <span>Operating margin <b>{ok(fs.operatingMargin) ? `${fs.operatingMargin}%` : "—"}</b></span>
            <span>Net margin <b>{ok(fs.netMargin) ? `${fs.netMargin}%` : "—"}</b></span>
            <span>EV / EBITDA <b>{ok(val?.evEbitda) ? n2(val.evEbitda) : "—"}</b></span>
            <span>P/S <b>{ok(val?.ps) ? n2(val.ps) : "—"}</b></span>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Source: company filings via FMP{f?.updated_at ? `, updated ${String(f.updated_at).slice(0, 10)}` : ""}.</div>
        </div>
  );
  // Top-right of the stock page (Shankar Sir, Dec 2026): About company and the key overview figures instead of the P&L box
  if (variant === "hero") {
    const keys = [["52 Week High", n2(k?.h52 ?? snap?.day?.high52)], ["52 Week Low", n2(k?.l52 ?? snap?.day?.low52)], ["All Time High", n2(k?.ath), k?.athD], ["All Time Low", n2(k?.atl), k?.atlD],
      ["PE (TTM)", ok(pe) ? n2(pe) : "—"], ["EPS (TTM)", sameCcy && ok(val?.eps) ? n2(val.eps) : "—"], ["P/B", ok(val?.pb) ? n2(val.pb) : "—"], ["Sector PE", ok(sectorPe) ? n2(sectorPe) : "—"], ["ROE (%)", ok(fs.roe ?? val?.roe) ? n2(fs.roe ?? val?.roe) : "—"]];
    return (
      <div className="hero-ov" data-nohelp>
        <div className="seg">{[["overview", "Overview"], ["about", "About Company"]].map(([k2, l]) => <button key={k2} className={heroTab === k2 ? "on" : ""} onClick={() => setHeroTab(k2)}>{l}</button>)}</div>
        {heroTab === "overview" ? (
          <div className="hero-ov-grid">{keys.map(([l, v, note]) => <div key={l} className="ov-row"><span className="ov-l">{l}{note ? <span className="ov-note">{note}</span> : null}</span><span className="ov-v">{v}</span></div>)}</div>
        ) : (
          <div className="hero-ov-about">{desc ? <>{more || desc.length < 420 ? desc : `${desc.slice(0, 420).replace(/\s+\S*$/, "")}… `}{desc.length >= 420 && <a href="#" onClick={(e) => { e.preventDefault(); setMore(!more); }}>{more ? " Show less" : "Read more"}</a>}</> : <span className="muted">No company description is stored for {sec.symbol}.</span>}</div>
        )}
      </div>
    );
  }
  // Top of Fundamental analysis (meeting 2026-12-09): two lines of the description; Read more opens the full text over the
  // page, so nothing below it moves
  if (variant === "blurb") return <CompanyBlurb sec={sec} desc={desc} about={about} />;
  // Where the Overview box used to sit beside the chart: the financial results (Shankar Sir, Dec 2026)
  if (variant === "results") return resultsCard;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {ovCard}
      <div className="grid g2">
        {aboutCard}
        {resultsCard}
      </div>
    </div>
  );
}

function CompanyBlurb({ sec, desc, about }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => e.key === "Escape" && setOpen(false);
    const out = (e) => { if (!e.target.closest?.(".co-blurb")) setOpen(false); };
    window.addEventListener("keydown", esc); window.addEventListener("mousedown", out);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("mousedown", out); };
  }, [open]);
  if (!desc) return null;
  return (
    <div className="co-blurb card tight">
      <div className="co-blurb-text">{desc}</div>
      <button type="button" className="linkbtn co-blurb-more" onClick={() => setOpen(true)}>Read more</button>
      {open && (
        <div className="co-blurb-pop" role="dialog" aria-label={`About ${sec.name}`}>
          <div className="row between" style={{ marginBottom: 6 }}><b>About {sec.name}</b><button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>✕ Close</button></div>
          <div style={{ lineHeight: 1.55 }}>{desc}</div>
          {about.length > 0 && <table className="tbl" style={{ marginTop: 8 }}><tbody>{about.map(([a, b]) => <tr key={a}><td className="muted" style={{ width: 140 }}>{a}</td><td>{b}</td></tr>)}</tbody></table>}
        </div>
      )}
    </div>
  );
}
