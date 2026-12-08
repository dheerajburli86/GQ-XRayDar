// Technical rating panel (Alok Sir, 2026-12-04): the label on daily / weekly / monthly candles with the votes
// behind it. Computed here from the bars on screen with engine/technicalRating.js (the same maths the nightly
// screen fields use). Never buy / sell wording; a count of agreeing indicators, not a forecast.
import { useMemo, useState } from "react";
import { aggregate } from "../../engine/indicators.js";
import { technicalRating, RATING_GROUPS } from "../../engine/technicalRating.js";
import { Badge, Seg } from "./ui.jsx";

const KIND = { "Strongly Bullish": "g", Bullish: "g", Neutral: "", Bearish: "r", "Strongly Bearish": "r" };
export const RatingBadge = ({ label }) => (label ? <Badge kind={KIND[label]} title="Technical rating: a count of agreeing indicators, not a forecast">{label}</Badge> : <span className="muted">—</span>);
const TF = { D: "Daily", W: "Weekly", M: "Monthly" };

/** daily = { time, open, high, low, close, volume } (the instrument's daily bars). */
export function TechnicalRatingPanel({ daily, title = "Technical rating" }) {
  const [tf, setTf] = useState("D");
  const all = useMemo(() => {
    if (!daily?.close?.length) return null;
    const b = { ...daily, volume: daily.volume || daily.close.map(() => 0) };
    return Object.fromEntries(Object.keys(TF).map((k) => [k, technicalRating(aggregate(b, k))]));
  }, [daily]);
  if (!all) return null;
  const r = all[tf];
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <h3 style={{ margin: 0 }}>{title}</h3>
        {Object.keys(TF).map((k) => <span key={k} className="small">{TF[k]} <RatingBadge label={all[k]?.label} /></span>)}
      </div>
      <Seg value={tf} onChange={setTf} options={Object.entries(TF).map(([value, label]) => ({ value, label }))} />
      {!r ? <div className="empty">Fewer than 30 {TF[tf].toLowerCase()} candles: no rating.</div> : (
        <>
          <table className="tbl" style={{ marginTop: 8, width: "auto" }}>
            <thead><tr><th>Group</th><th>Reading</th><th className="num">Bullish</th><th className="num">Neutral</th><th className="num">Bearish</th></tr></thead>
            <tbody>
              {Object.entries(RATING_GROUPS).map(([g, name]) => { const x = r.groups[g]; return x.counted ? <tr key={g}><td>{name}</td><td><RatingBadge label={x.label} /></td><td className="num pos">{x.bull}</td><td className="num">{x.neutral}</td><td className="num neg">{x.bear}</td></tr> : null; })}
              <tr><td><b>Overall</b></td><td><RatingBadge label={r.label} /> <span className="small muted">score {r.score}</span></td><td className="num pos"><b>{r.bull}</b></td><td className="num"><b>{r.neutral}</b></td><td className="num neg"><b>{r.bear}</b></td></tr>
            </tbody>
          </table>
          <details style={{ marginTop: 6 }}>
            <summary className="small">Every vote ({r.counted})</summary>
            <table className="tbl" style={{ width: "auto" }}><thead><tr><th>Indicator</th><th>Group</th><th className="num">Reading</th><th>Vote</th><th>Rule</th></tr></thead>
              <tbody>{r.votes.map((v) => <tr key={v.key}><td>{v.name}</td><td className="muted">{RATING_GROUPS[v.group]}</td><td className="num">{v.value ?? ""}</td><td>{v.vote > 0 ? <Badge kind="g">Bullish</Badge> : v.vote < 0 ? <Badge kind="r">Bearish</Badge> : <Badge>Neutral</Badge>}</td><td className="small muted" style={{ maxWidth: 220, whiteSpace: "normal" }}>{v.rule}</td></tr>)}</tbody>
            </table>
          </details>
          <p className="legend-note">Each indicator votes bullish, bearish or neutral on the last {TF[tf].toLowerCase()} candle. Score = (bullish − bearish) / votes counted: ±0.5 or beyond = Strongly, ±0.1 or beyond = Bullish / Bearish, else Neutral. Indicators that cannot be read (no volume, too few candles) are left out. A count of agreeing signals, not a forecast or a recommendation.</p>
        </>
      )}
    </div>
  );
}
