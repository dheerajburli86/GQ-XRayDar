// Piotroski, Altman and Beneish, each with the tests behind it (engine/healthScores.js), and the promoter holding and pledge trend (India).
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { Badge, Empty } from "./ui.jsx";
import { LineChart } from "./FundSvg.jsx";
import { piotroski, altmanZ, beneishM, isLender } from "../../engine/healthScores.js";
import { parseCell, labelToDate } from "../../engine/fundCharts.js";

const mark = (p) => (p == null ? <span className="muted" title="Not enough data">–</span> : p ? <span className="pos" title="Yes">✓</span> : <span className="neg" title="No">✕</span>);

export function HealthScores({ sec }) {
  const d = useData();
  const { data: f, loading } = useAsync(() => d.api.fundamentals?.(sec.id).catch(() => null), [sec.id]);
  const lender = isLender(sec);
  const out = useMemo(() => {
    if (!f || lender) return null;
    const rep = f.reported_currency || f.income_statement?.[0]?.reportedCurrency || null;
    const cap = rep && rep === (sec.capCurrency || sec.currencyMajor) ? sec.capLocal : rep === "USD" ? sec.capUsdNow ?? sec.capUsd : null;
    return { p: piotroski(f), z: altmanZ(f, cap), m: beneishM(f), cap, rep };
  }, [f, sec, lender]);
  if (loading) return <Empty>Loading statements…</Empty>;
  return (
    <div className="card"><h4 style={{ margin: "0 0 4px" }}>Piotroski, Altman and Beneish Scores</h4>
      {lender ? <Empty>Not worked out for banks, lenders and insurers: these three scores were built for ordinary companies and mislead here.</Empty> : !out?.p && !out?.z ? <Empty>No two full years of statements held for this company.</Empty> : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,300px),1fr))", gap: 14 }}>
        {out.p && <div><div className="row between"><b>Piotroski F-score</b><span><b style={{ fontSize: "calc(20px * var(--fs, 1))" }}>{out.p.points}</b> <span className="small muted">of {out.p.tested}{out.p.tested < 9 ? " (9 needed)" : ""}</span> {out.p.band && <Badge kind={out.p.band === "Strong" ? "g" : out.p.band === "Weak" ? "r" : "a"}>{out.p.band}</Badge>}</span></div>
          <table className="tbl"><tbody>{out.p.tests.map((t) => <tr key={t.key}><td style={{ width: 20 }}>{mark(t.pass)}</td><td className="small">{t.label}</td><td className="small muted num">{t.detail}</td></tr>)}</tbody></table>
          <div className="small muted">Year to {out.p.period} against {out.p.previous}. 7 to 9 strong, 4 to 6 middle, 0 to 3 weak.</div></div>}
        {out.z && <div><div className="row between"><b>Altman Z-score</b><span><b style={{ fontSize: "calc(20px * var(--fs, 1))" }}>{out.z.z ?? "—"}</b> {out.z.zone && <Badge kind={out.z.zone === "Safe zone" ? "g" : out.z.zone === "Distress zone" ? "r" : "a"}>{out.z.zone}</Badge>}</span></div>
          <table className="tbl"><tbody>{out.z.parts.map((t) => <tr key={t.key}><td className="small">{t.label}</td><td className="small num">{t.x ?? "—"}</td><td className="small muted num">× {t.w}</td></tr>)}</tbody></table>
          <div className="small muted">Balance sheet of {out.z.period} with today&apos;s market cap. Above 2.99 safe, 1.81 to 2.99 grey, below 1.81 distress. Made for manufacturers: utilities, property and service companies often score low without being in trouble.{out.z.missing.length ? ` Missing: ${out.z.missing.join(", ")}.` : ""}</div></div>}
        {out.m && <div><div className="row between"><b>Beneish M-score</b><span><b style={{ fontSize: "calc(20px * var(--fs, 1))" }}>{out.m.m ?? "—"}</b> {out.m.flag != null && <Badge kind={out.m.flag ? "r" : "g"}>{out.m.flag ? "Look at the accounts" : "No pattern"}</Badge>}</span></div>
          <table className="tbl"><tbody>{out.m.parts.map((t) => <tr key={t.key}><td className="small">{t.label} <span className="muted">({t.key})</span></td><td className="small num">{t.x ?? "—"}{t.assumed ? "*" : ""}</td></tr>)}</tbody></table>
          <div className="small muted">Above −1.78 the figures look like those of companies later found to have changed their earnings. Fast growth alone can cause it; it proves nothing.{out.m.parts.some((x) => x.assumed) ? " * Not reported, taken as unchanged." : ""}{out.m.missing.length ? ` Missing: ${out.m.missing.join(", ")}.` : ""}</div></div>}
      </div>}
      {!lender && f && <div className="small muted" style={{ marginTop: 6 }}>From the annual statements held (FMP{out?.rep ? `, ${out.rep}` : ""}), consolidated where the company reports them.</div>}
    </div>
  );
}

const rowOf = (h, label) => h?.rows?.find((r) => r.label === label)?.values.map(parseCell) || null;
/** Promoter holding and pledge: CMIE filings joined to NSE's newer ones. */
export function OwnershipTrend({ sec, holding }) {
  const d = useData();
  const { data } = useAsync(() => d.api.promoterTrend?.(sec.id).catch(() => null), [sec.id]);
  const s = useMemo(() => {
    const at = new Map(), put = (k, o) => { if (!k) return; const key = k.slice(0, 7); at.set(key, { ...(at.get(key) || {}), ...o }); };
    const prom = rowOf(holding, "Promoter holding %"), pl = rowOf(holding, "Pledged % of promoter shares");
    (holding?.columns || []).forEach((c, i) => put(labelToDate(c), { ...(prom?.[i] != null ? { p: prom[i] } : {}), ...(pl?.[i] != null ? { g: pl[i] } : {}) }));
    for (const r of data?.holding || []) if (r.promoter != null) put(r.d, { p: r.promoter });
    const last = data?.pledge?.at(-1); if (last?.pct_promoter != null) put(last.d || last.seen, { g: last.pct_promoter });
    return [...at].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-24).map(([k, v]) => ({ k, ...v }));
  }, [holding, data]);
  if (!s.length) return <div className="card"><h4 style={{ margin: "0 0 4px" }}>Promoter Holding and Pledge</h4><Empty>No shareholding filings held for this company.</Empty></div>;
  const pv = s.filter((x) => x.p != null), gv = s.filter((x) => x.g != null), p1 = pv.at(-1), p0 = pv.length > 4 ? pv.at(-5) : pv[0], g1 = gv.at(-1), g0 = gv.length > 1 ? gv.at(-2) : null;
  const d1 = p1 && p0 && p1 !== p0 ? p1.p - p0.p : null, gd = g1 && g0 ? g1.g - g0.g : null;
  return (
    <div className="card"><h4 style={{ margin: "0 0 4px" }}>Promoter Holding and Pledge</h4>
      <div className="row wrap" style={{ gap: 18 }}>
        {p1 && <div><div className="small muted">Promoters hold ({p1.k})</div><b>{p1.p.toFixed(2)}%</b>{d1 != null && <span className={`small ${d1 > 0.05 ? "pos" : d1 < -0.05 ? "neg" : "muted"}`}> {d1 >= 0 ? "+" : ""}{d1.toFixed(2)} points since {p0.k}</span>}</div>}
        {g1 && <div><div className="small muted">Of their shares, pledged ({g1.k})</div><b>{g1.g.toFixed(2)}%</b> {gd != null && Math.abs(gd) >= 0.05 && <span className={`small ${gd > 0 ? "neg" : "pos"}`}>{gd > 0 ? "up" : "down"} {Math.abs(gd).toFixed(2)} points since {g0.k}</span>} <Badge kind={g1.g >= 20 ? "r" : g1.g > 0 ? "a" : "g"}>{g1.g >= 20 ? "High" : g1.g > 0 ? "Some pledged" : "None pledged"}</Badge></div>}
      </div>
      {s.length > 2 && <LineChart labels={s.map((x) => x.k)} series={[{ name: "Promoter holding %", values: s.map((x) => x.p ?? null), color: "#2563eb" }, { name: "Pledged, % of promoter shares", values: s.map((x) => x.g ?? null), color: "#ea580c" }]} unit="%" zeroLine={false} />}
      <div className="small muted">Pledged shares are given to a lender as security: if the price falls far, the lender may sell them. Quarterly filings (CMIE Prowess, NSE).</div>
    </div>
  );
}
