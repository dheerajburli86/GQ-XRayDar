// Company financials for Indian stocks, the same tables the heatmap dashboard shows (CMIE Prowess, standalone, ₹ crore):
// profit & loss, quarterly results, balance sheet, cash flow, ratios, shareholding, dividends and company details.
// Built on the server by engine/prowessFinancials.js from the heatmap's stock_financials(); nothing is computed here.
import { useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useAsync } from "../lib/useAsync.js";
import { Seg, Tabs } from "./ui.jsx";
import { PeerComparison } from "./HoldingPanel.jsx";
import { shareView, changeView, STATEMENT_VIEWS } from "../../engine/statementView.js";

const TABS = [
  ["pnl", "Profit & loss"], ["quarters", "Quarterly results"], ["bs", "Balance sheet"], ["cf", "Cash flow"],
  ["ratios", "Ratios"], ["peers", "Peer comparison"], ["sum", "CMIE summaries"], ["holding", "Shareholding"], ["div", "Dividends"], ["co", "Company details"],
];

function Grid({ t, first }) {
  if (!t) return <div className="muted small">Not in the Prowess export for this company.</div>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="tbl">
        <thead><tr><th>{first || ""}</th>{t.columns.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
        <tbody>{t.rows.map((r) => <tr key={r.label}><td>{r.label}</td>{r.values.map((v, i) => <td key={i} className="num">{v ?? ""}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}


const BASE = { pnl: ["Sales", "Revenue"], quarters: ["Sales", "Revenue"], bs: ["Total Assets"], cf: [] };
/** Amounts, share of sales (or of total assets), change on the column before. */
function Viewed({ t, k, view, first }) {
  if (view === "amount" || !t) return <Grid t={t} first={first} />;
  const v = view === "share" ? shareView(t, BASE[k]) : changeView(t);
  if (!v) return <div className="muted small">{view === "share" ? "This statement has no total to compare with." : "Needs at least two periods."}</div>;
  return <><div className="small muted" style={{ margin: "4px 0" }}>{view === "share" ? `Each line as a share of ${v.base}.` : `Each line against the ${k === "quarters" ? "quarter" : "year"} before.`}</div><Grid t={v} first="%" /></>;
}

function Summary({ s }) {
  const peer = s.kind === "peer_cashflow";
  return (
    <div style={{ marginBottom: 16 }}>
      <h4 style={{ margin: "12px 0 4px" }}>{s.title} <span className="muted small">· {s.basis ? `${s.basis} · ` : ""}₹ crore · CMIE Prowess{peer ? " · Y = condition holds, _ = it does not" : ""}</span></h4>
      <div style={{ overflowX: "auto" }}>
        <table className="tbl">
          <thead><tr><th>{peer ? "Company" : "₹ Cr"}</th>{s.columns.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
          <tbody>{s.rows.map((r, j) => (
            <tr key={j} style={peer && r.label === s.self ? { background: "rgba(34,197,94,.14)", fontWeight: 600 } : undefined}>
              <td style={{ paddingLeft: 8 + (r.level || 0) * 14, fontWeight: !peer && !r.level ? 600 : undefined }}>{r.label}</td>
              {r.values.map((v, i) => <td key={i} className="num">{v ?? ""}</td>)}
            </tr>))}</tbody>
        </table>
      </div>
    </div>
  );
}

export function CompanyFinancials({ sec }) {
  const [tab, setTab] = useState("pnl"); // opens on profit & loss, never on an empty "choose" state (meeting 2026-12-09)
  const [view, setView] = useState("amount");
  const [detail, setDetail] = useState(false);
  const { data: f, loading, error } = useAsync(() => (SERVER_ON && sec.country === "India" ? api("GET", `/api/financials/${encodeURIComponent(sec.id)}`) : null), [sec.id]);
  if (sec.country !== "India") return null;
  if (!SERVER_ON) return null;
  const T = f?.tables || {}, P = f?.prowess || {};
  const body = {
    pnl: <>
      <Viewed t={T.pnl_annual} k="pnl" view={view} first="₹ Cr" />
      {T.pnl_annual_detail && <div style={{ marginTop: 8 }}><button className="btn small" onClick={() => setDetail(!detail)}>{detail ? "Hide" : "Show"} CMIE annual detail</button>{detail && <Grid t={T.pnl_annual_detail} first="₹ Cr" />}</div>}
    </>,
    quarters: <Viewed t={T.pnl_quarterly} k="quarters" view={view} first="₹ Cr" />,
    bs: <><Viewed t={T.balance_sheet} k="bs" view={view} first="₹ Cr" />{T.balance_sheet_quarterly && <><h4 style={{ margin: "12px 0 4px" }}>Half-yearly / quarterly balance sheet</h4><Grid t={T.balance_sheet_quarterly} first="₹ Cr" /></>}</>,
    cf: <><Viewed t={T.cash_flow} k="cf" view={view === "share" ? "amount" : view} first="₹ Cr" />{T.contingent && <><h4 style={{ margin: "12px 0 4px" }}>Contingent liabilities</h4><Grid t={T.contingent} first="₹ Cr" /></>}</>,
    ratios: <Grid t={T.growth} />,
    peers: <PeerComparison sec={sec} />,
    sum: P.summaries?.length ? P.summaries.map((x) => <Summary key={x.kind} s={x} />) : <div className="muted small">No CMIE summary statements loaded for this company.</div>,
    holding: <Grid t={P.holding} />,
    div: P.dividends
      ? <div style={{ overflowX: "auto" }}><table className="tbl"><thead><tr>{P.dividends.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{P.dividends.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={j >= 4 && j <= 5 ? "num" : ""}>{v ?? ""}</td>)}</tr>)}</tbody></table></div>
      : <div className="muted small">No dividends in the Prowess export for this company.</div>,
    co: <>
      {P.description && <p className="small" style={{ maxWidth: 900 }}>{P.description}</p>}
      {P.master ? <table className="tbl"><tbody>{P.master.map((r) => <tr key={r.label}><td className="muted" style={{ width: 240 }}>{r.label}</td><td>{String(r.value)}</td></tr>)}</tbody></table> : <div className="muted small">No company details in the export.</div>}
    </>,
  }[tab];
  return (
    <div className="card">
      <h3 style={{ margin: 0 }}>Financial analysis <span className="muted small">· {f?.source || "CMIE Prowess"}, {f?.basis || "standalone"}, ₹ crore</span></h3>
      <Tabs value={tab} onChange={setTab} tabs={TABS.filter(([v]) => v !== "peers").map(([value, label]) => ({ value, label }))} />
      {["pnl", "quarters", "bs", "cf"].includes(tab) && <div style={{ marginTop: 8 }}><Seg value={tab === "cf" && view === "share" ? "amount" : view} onChange={setView} options={STATEMENT_VIEWS.filter(([v]) => tab !== "cf" || v !== "share").map(([value, label]) => ({ value, label: value === "share" ? (tab === "bs" ? "% of total assets" : "% of sales") : value === "change" && tab === "quarters" ? "Change on the quarter" : label }))} /></div>}
      {loading && <div className="muted small" style={{ padding: 8 }}>Loading financials…</div>}
      {error && <div className="muted small" style={{ padding: 8 }}>Financials could not be loaded: {String(error.message || error)}</div>}
      {f?.empty && <div className="muted small" style={{ padding: 8 }}>This company is not in the Prowess export.</div>}
      {f && !f.empty && tab && <div style={{ marginTop: 8 }}>{body}</div>}
      {f?.notes?.length > 0 && <details style={{ marginTop: 8 }}><summary className="small muted">How these figures are built</summary><ul className="small muted">{f.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
    </div>
  );
}
