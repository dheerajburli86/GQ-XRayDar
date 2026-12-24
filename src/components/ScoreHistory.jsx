// The stock's score day by day, and what each part adds to it (tas_score_day, server/lib/scoreHistory.mjs).
import { useAsync } from "../lib/useAsync.js";
import { api, SERVER_ON } from "../lib/server.js";
import { LineChart } from "./FundSvg.jsx";
import { Empty } from "./ui.jsx";
const PARTS = [["technical", "Trend and price"], ["relative", "Strength against the market"], ["participation", "Volume"], ["timeframe", "Agreement across timeframes"], ["fundamentals", "Business figures"]];
export function ScoreHistory({ sec }) {
  const { data } = useAsync(() => (SERVER_ON ? api("GET", `/api/score-history/${sec.id}`).catch(() => null) : null), [sec.id]);
  if (!data?.length) return <div className="card"><h4 style={{ margin: "0 0 4px" }}>Score History</h4><Empty>No history yet for this stock. It is kept from 24 December 2026, for India and US stocks.</Empty></div>;
  const now = data.at(-1), was = data[0];
  return <div className="card"><h4 style={{ margin: "0 0 4px" }}>Score History And What Moves It</h4>
    {data.length > 1 ? <LineChart labels={data.map((x) => x.d.slice(5))} series={[{ name: "Score", values: data.map((x) => x.s), color: "#2563eb" }]} title={`Score since ${was.d}`} /> : <div className="small muted">First reading {now.d}: <b>{now.s} / 100</b>. The line appears from the next trading day.</div>}
    <table className="tbl"><thead><tr><th>Part</th><th className="num">Now</th><th className="num">Change Since {was.d}</th></tr></thead><tbody>{PARTS.map(([k, l]) => { const v = now.p?.[k], o = was.p?.[k], c = v != null && o != null ? Math.round(v - o) : null; return <tr key={k}><td>{l}</td><td className="num">{v == null ? "—" : Math.round(v)}</td><td className={`num ${c > 0 ? "pos" : c < 0 ? "neg" : ""}`}>{c == null || data.length < 2 ? "—" : `${c > 0 ? "+" : ""}${c}`}</td></tr>; })}</tbody></table></div>;
}
