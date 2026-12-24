// Fundamentals beside the stock's name (owner, Dec 2026: "right next to the name, in that big blank"): profit & loss,
// balance sheet and cash flow, annual or quarterly, the latest four periods. Figures are the reported statements in the
// heatmap's `fundamentals` table, laid out by engine/valuation.js statementTable; nothing is computed here but the unit
// (₹ crore for INR, millions otherwise) and the change on the year before. Indian stocks show the SAME CMIE Prowess
// tables as their Financial analysis tab (server /api/financials), so the two never disagree; FMP is the fallback.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { statementTable } from "../../engine/valuation.js";
import { api, SERVER_ON } from "../lib/server.js";

const KINDS = [["income", "P&L"], ["balance", "Balance sheet"], ["cash", "Cash flow"]];
const ok = (v) => v != null && Number.isFinite(+v);
// the lines worth a glance in a small box; the full statements stay in the Financial analysis tab
const PICK = {
  income: ["revenue", "grossProfit", "ebitda", "operatingIncome", "netIncome", "eps"],
  balance: ["totalAssets", "totalLiabilities", "totalStockholdersEquity", "totalDebt", "cashAndShortTermInvestments"],
  cash: ["operatingCashFlow", "capitalExpenditure", "freeCashFlow", "commonDividendsPaid"],
};

export function HeroFundamentals({ sec }) {
  const d = useData();
  const [kind, setKind] = useState("income");
  const [per, setPer] = useState("annual");
  const india = sec.country === "India" && SERVER_ON;
  const { data: pw, loading: l1 } = useAsync(() => (india ? api("GET", `/api/financials/${encodeURIComponent(sec.id)}`).catch(() => null) : null), [sec.id]);
  const usePw = india && pw && !pw.empty && pw.tables;
  const { data: f, loading: l2 } = useAsync(() => (india && (l1 || usePw) ? null : d.api.fundamentals ? d.api.fundamentals(sec.id).catch(() => null) : null), [sec.id, india, l1, !!usePw]);
  const loading = l1 || (!usePw && l2);
  const pwt = useMemo(() => {
    if (!usePw) return null;
    const T = pw.tables;
    const tb = { income: per === "quarter" ? T.pnl_quarterly : T.pnl_annual, balance: T.balance_sheet, cash: T.cash_flow }[kind];
    if (!tb?.columns?.length) return null;
    const n = tb.columns.length, from = Math.max(0, n - 4);
    const want = { income: /^(sales|revenue|operating profit|financing profit|profit before tax|net profit|eps)/i, balance: /^(shareholders|borrowings|total liabilities|fixed assets|investments|total assets)/i, cash: /^cash from|^change in cash|^free cash/i }[kind];
    const rows = tb.rows.filter((r) => want.test(r.label));
    return { columns: tb.columns.slice(from), rows: (rows.length ? rows : tb.rows.slice(0, 6)).map((r) => ({ label: r.label, values: r.values.slice(from) })) };
  }, [usePw, pw, kind, per]);
  const t = useMemo(() => {
    if (!f || usePw) return null;
    const full = statementTable(f, kind, per, 4);
    const lines = PICK[kind].map((k) => full.lines.find((l) => l.key === k)).filter(Boolean);
    return { ...full, lines: lines.length ? lines : full.lines.slice(0, 6) };
  }, [f, kind, per, usePw]);
  const inr = t?.currency === "INR";
  const unit = inr ? "₹ Cr" : `${t?.currency || ""} M`;
  const loc = inr ? "en-IN" : "en-US";
  const fmt = (v, key) => (!ok(v) ? "—" : key.startsWith("eps") ? (+v).toFixed(2) : (inr ? v / 1e7 : v / 1e6).toLocaleString(loc, { maximumFractionDigits: Math.abs(inr ? v / 1e7 : v / 1e6) >= 100 ? 0 : 1 }));
  const yoy = (vals) => { const [a, b] = [vals[0], vals[per === "quarter" ? 4 : 1]]; return ok(a) && ok(b) && b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null; };
  if (sec.assetClass && sec.assetClass !== "Stock") return null;
  return (
    <div className="hero-fin" data-nohelp>
      <div className="hero-fin-head">
        <div className="seg">{KINDS.map(([k, l]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>)}</div>
        <div className="seg">{[["annual", "Annual"], ["quarter", "Quarterly"]].map(([k, l]) => <button key={k} className={per === k ? "on" : ""} onClick={() => setPer(k)}>{l}</button>)}</div>
      </div>
      {loading ? <div className="small muted">Loading statements…</div> : pwt ? (
        <table className="hero-fin-tbl">
          <thead><tr><th>₹ Cr</th>{pwt.columns.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
          <tbody>{pwt.rows.map((r) => <tr key={r.label}><td>{r.label}</td>{r.values.map((v, i) => <td key={i} className={`num ${String(v ?? "").trim().startsWith("-") ? "neg" : ""}`}>{v ?? "—"}</td>)}</tr>)}</tbody>
        </table>
      ) : !t?.periods?.length ? <div className="small muted">No financial statements are stored for {sec.symbol}.</div> : (
        <table className="hero-fin-tbl">
          <thead><tr><th>{unit}</th>{t.ttm && <th className="num" title={`The last four quarters added up, to ${t.ttm}`}>TTM</th>}{t.periods.map((p) => <th key={p} className="num">{per === "quarter" ? p.slice(0, 7) : `FY${p.slice(2, 4)}`}</th>)}{per === "annual" && <th className="num" title="Change on the year before">YoY</th>}</tr></thead>
          <tbody>{t.lines.map((l) => {
            const g = per === "annual" ? yoy(l.values) : null;
            return <tr key={l.key}><td>{l.label}</td>{t.ttm && <td className="num"><b>{fmt(l.ttm, l.key)}</b></td>}{l.values.map((v, i) => <td key={i} className={`num ${ok(v) && v < 0 ? "neg" : ""}`}>{fmt(v, l.key)}</td>)}{per === "annual" && <td className={`num ${g > 0 ? "pos" : g < 0 ? "neg" : "muted"}`}>{g == null ? "—" : `${g > 0 ? "+" : ""}${g.toFixed(0)}%`}</td>}</tr>;
          })}</tbody>
        </table>
      )}
      <div className="hero-fin-foot small muted">{pwt ? `CMIE Prowess, ${pw.basis || "standalone"}, ₹ crore` : `Reported figures${t?.periods?.length ? `, latest ${t.periods[0]}` : ""}`}. Full statements: Financial analysis tab.</div>
    </div>
  );
}
