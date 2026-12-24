// PMS Ledger: the screens for the institutional PMS backend (/api/v1). Everything shown here is computed and stored by the server
// (ledger, cash, NAV, units, fees); this page only asks and displays. In-house members only.
import { useCallback, useEffect, useState } from "react";
import { PageHead, Select, Tabs, Empty, Loading, ErrorBox } from "../components/ui.jsx";
import { api } from "../lib/server.js";
import { usePersistent } from "../lib/storage.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { localToday as today } from "../lib/today.js";
import { parseCustodian } from "../../engine/pmsbe/recon.js";
import { Ic } from "../components/Ic.jsx";

const TABS = [["tx", "Transactions"], ["cash", "Cash"], ["pos", "Positions"], ["nav", "NAV"], ["units", "Units"], ["fees", "Fees"], ["recon", "Reconciliation"], ["wait", "Approvals"], ["attr", "Attribution"], ["audit", "Audit"]].map(([value, label]) => ({ value, label }));
const f2 = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const pct = (v) => (v == null ? "—" : `${(v * 100).toFixed(2)}%`);
const A = (p) => `/api/v1${p}`;

function Table({ rows, cols }) {
  if (!rows?.length) return <Empty>Nothing here yet.</Empty>;
  return <div className="tbl-wrap"><table className="tbl"><thead><tr>{cols.map(([, h]) => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={r.id || i}>{cols.map(([k, , fmt]) => <td key={k}>{fmt ? fmt(r[k], r) : String(r[k] ?? "—")}</td>)}</tr>)}</tbody></table></div>;
}
function Row({ children }) { return <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "end", margin: "8px 0" }}>{children}</div>; }
function Field({ label, value, onChange, type = "text", width = 120 }) { return <label className="lbl-ctl">{label}<input type={type} value={value ?? ""} onChange={(e) => onChange(e.target.value)} style={{ width }} /></label>; }

export default function PmsLedger() {
  const [ui, setUi] = usePersistent("pmsbe.ui", {});
  const u = ui || {};
  const [pfs, setPfs] = useState(null), [err, setErr] = useState(null), [msg, setMsg] = useState(null), [data, setData] = useState(null), [busy, setBusy] = useState(false), [f, setF] = useState({});
  const tab = u.tab || "tx", pf = u.pf, set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const call = useCallback(async (method, path, body) => { setErr(null); setMsg(null); try { return await api(method, A(path), body); } catch (e) { setErr(e.message); return null; } }, []);
  useEffect(() => { call("GET", "/portfolios").then((r) => { if (r) setPfs(r.portfolios); }); }, [call]);
  const asOf = f.asOf || today();
  const load = useCallback(async () => {
    if (!pf) return; setBusy(true); setData(null);
    const path = { tx: `/portfolios/${pf}/transactions`, cash: `/portfolios/${pf}/cash?as_of=${asOf}`, pos: `/portfolios/${pf}/positions?as_of=${asOf}`, nav: `/portfolios/${pf}/nav-runs`, units: `/portfolios/${pf}/units?as_of=${asOf}`, fees: `/portfolios/${pf}/fees?as_of=${asOf}`, audit: `/portfolios/${pf}/audit`, recon: `/portfolios/${pf}/reconciliations`, wait: "/waiting" }[tab];
    if (path) { const r = await call("GET", path); if (r && tab === "fees") r.gn = await api("GET", A(`/portfolios/${pf}/gross-net?as_of=${asOf}`)).catch(() => null); if (r && tab === "recon") r.held = (await api("GET", A(`/portfolios/${pf}/positions?as_of=${asOf}`)).catch(() => null))?.positions || []; setData(r); } setBusy(false);
  }, [pf, tab, asOf, call]);
  useEffect(() => { load(); }, [load]);
  const [accs, setAccs] = useState([]);
  const loadAccs = useCallback(async () => { setAccs([]); if (pf) { const r = await api("GET", A(`/portfolios/${pf}/accounts`)).catch(() => null); if (r) setAccs(r.accounts || []); } }, [pf]);
  useEffect(() => { loadAccs(); }, [loadAccs]);
  const acc = accs.some((a) => a.id === f.acc) ? f.acc : accs[0]?.id;
  const act = async (method, path, body, ok) => { const r = await call(method, path, body); if (r) { setMsg(ok || "Done."); load(); } return r; };

  if (pfs && !pfs.length) return <div className="stack"><PageHead title="PMS Ledger" sub="Ledger, cash, NAV, units and fees from the PMS backend." /><div className="card"><Row><Field label="New portfolio name" value={f.name} onChange={(v) => set("name", v)} width={220} /><button className="btn" onClick={async () => { const r = await call("POST", "/portfolios", { name: f.name, base_currency: "INR" }); if (r) location.reload(); }}>Create portfolio</button></Row>{err && <ErrorBox>{err}</ErrorBox>}</div></div>;
  return (
    <div className="stack">
      <PageHead title="PMS Ledger" sub="Ledger, cash, NAV, units and fees from the PMS backend. Entries cannot be edited: a mistake is fixed by a reversal." />
      <div className="card">
        <Row>
          <Select label="Portfolio" value={pf} options={(pfs || []).map((p) => ({ value: p.id, label: p.name }))} onChange={(v) => setUi({ ...u, pf: v })} />
          <Field label="As of" type="date" value={f.asOf || ""} onChange={(v) => set("asOf", v)} />
          <button className="btn" onClick={load}>Reload</button>
          {pf && <button className="btn ghost" title="Reverses every posted transaction and rejects pending ones. Nothing is erased: each reversal is kept in the audit." onClick={() => { const reason = prompt("Reason for reversing all transactions"); if (reason && confirmTwice("Reverse ALL transactions of this portfolio?")) act("POST", `/portfolios/${pf}/reverse-all`, { reason }, "All transactions reversed."); }}>Delete all transactions</button>}
          {pf && <button className="btn ghost" title="Removes the portfolio from the list. The records are kept for audit." onClick={async () => { const reason = prompt("Reason for deleting this portfolio"); if (reason && confirmTwice("Delete this portfolio?")) { const r = await call("POST", `/portfolios/${pf}/archive`, { reason }); if (r) { setUi({ ...u, pf: null }); setPfs((x) => x.filter((p) => p.id !== pf)); setMsg("Portfolio deleted."); } } }}><Ic n="trash" /> Delete portfolio</button>}
        </Row>
        <Tabs tabs={TABS} value={tab} onChange={(v) => setUi({ ...u, tab: v })} />
        {err && <ErrorBox>{err}</ErrorBox>}{msg && <div className="pos">{msg}</div>}
      </div>
      <div className="card">
        <Row><b>All portfolios together</b>
          <Select label="In" value={f.cc || "INR"} options={["INR", "USD"]} onChange={(v) => set("cc", v)} />
          <button className="btn" onClick={async () => { const r = await call("GET", `/consolidated?currency=${f.cc || "INR"}&as_of=${asOf}`); if (r) set("cons", r); }}>Show combined value</button></Row>
        {f.cons && <><p>Total: <b>{f2(f.cons.total)} {f.cons.currency}</b> from {f.cons.portfolios_counted} portfolio(s) · each at its latest approved NAV</p>
          <Table rows={f.cons.portfolios} cols={[["name", "Portfolio"], ["base_currency", "Own currency"], ["nav", "NAV", f2], ["nav_date", "NAV date"], ["fx_rate", "Rate"], ["value", `Value in ${f.cons.currency}`, f2], ["reason", "Left out because"]]} /></>}
      </div>
      {!pf ? <Empty>Choose a portfolio.</Empty> : busy ? <Loading /> : <div className="card">
        {tab === "tx" && <>
          <Row>
            <Field label="New account name" value={f.an} onChange={(v) => set("an", v)} width={160} />
            <button className="btn" disabled={!f.an?.trim()} onClick={async () => { const r = await act("POST", `/portfolios/${pf}/accounts`, { name: f.an.trim(), cash_currencies: [f.ccy || "INR"] }, "Account added."); if (r) { set("an", ""); loadAccs(); } }}>Add account</button>
          </Row>
          {!accs.length && <p className="muted">Add an account first. Every entry belongs to one.</p>}
          <Row>
            <Select label="Type" value={f.type || "DEPOSIT"} options={["DEPOSIT", "WITHDRAWAL", "BUY", "SELL", "DIVIDEND", "INTEREST", "FEE"]} onChange={(v) => set("type", v)} />
            <Select label="Account" value={acc} options={accs.map((a) => ({ value: a.id, label: a.name }))} onChange={(v) => set("acc", v)} />
            <Field label="Date" type="date" value={f.td} onChange={(v) => set("td", v)} />
            <Field label="Amount" value={f.amt} onChange={(v) => set("amt", v)} width={100} />
            <Field label="Currency" value={f.ccy || "INR"} onChange={(v) => set("ccy", v)} width={60} />
            {["BUY", "SELL"].includes(f.type) && <><Field label="Instrument id" value={f.ins} onChange={(v) => set("ins", v)} width={170} /><Field label="Quantity" value={f.qty} onChange={(v) => set("qty", v)} width={80} /><Field label="Price" value={f.px} onChange={(v) => set("px", v)} width={80} /></>}
            <button className="btn" onClick={() => { const trade = ["BUY", "SELL"].includes(f.type); act("POST", `/portfolios/${pf}/transactions`, { transaction_type: f.type || "DEPOSIT", account_id: acc, trade_date: f.td, currency: f.ccy || "INR", source_system: "MANUAL", ...(trade ? { instrument_id: f.ins, quantity: f.qty, price: f.px, price_currency: f.ccy || "INR", gross_amount: String(Number(f.qty) * Number(f.px)), charges: [] } : { amount: f.amt }) }, "Submitted. Manual entries wait for a second person to approve."); }}>Submit</button>
          </Row>
          <Table rows={data?.transactions} cols={[["trade_date", "Date"], ["type", "Type"], ["state", "State"], ["currency", "Ccy"], ["gross_amount", "Amount", f2], ["source_system", "Source"], ["id", "Actions", (id, r) => <span className="row" style={{ gap: 6 }}>
            {r.state === "PENDING_APPROVAL" && <><button className="btn" onClick={() => act("POST", `/transactions/${id}/approve`, {}, "Approved and posted.")}>Approve</button><button className="btn" onClick={() => { const reason = prompt("Reason for rejecting"); if (reason) act("POST", `/transactions/${id}/reject`, { reason }); }}>Reject</button></>}
            {r.state === "POSTED" && <button className="btn" onClick={() => { const reason = prompt("Reason for reversing"); if (reason) act("POST", `/transactions/${id}/reverse`, { reason }, "Reversed."); }}>Reverse</button>}</span>]]} />
        </>}
        {tab === "cash" && <Table rows={data?.accounts} cols={[["currency", "Ccy"], ["ledger", "Ledger", f2], ["settled", "Settled", f2], ["unsettled", "Unsettled", f2], ["blocked", "Blocked", f2], ["available_to_trade", "Available to trade", f2], ["withdrawable", "Withdrawable", f2]]} />}
        {tab === "pos" && <Table rows={data?.positions} cols={[["symbol", "Instrument"], ["quantity", "Quantity", f2], ["book_cost_base", "Cost", f2], ["market_value_base", "Value", f2]]} />}
        {tab === "nav" && <>
          <Row><button className="btn" onClick={() => act("POST", `/portfolios/${pf}/nav-runs`, { as_of: asOf }, "NAV calculated.")}>Calculate NAV for {asOf}</button></Row>
          <Table rows={data?.runs} cols={[["as_of", "Date"], ["status", "Status"], ["nav", "NAV", f2], ["id", "Actions", (id, r) => <span className="row" style={{ gap: 6 }}>
            {["CALCULATED", "PROVISIONAL"].includes(r.status) && <button className="btn" onClick={() => act("POST", `/nav-runs/${id}/submit`, {}, "Sent for approval.")}>Submit</button>}
            {r.status === "PENDING_APPROVAL" && <button className="btn" onClick={() => act("POST", `/nav-runs/${id}/approve`, {}, "Approved and frozen.")}>Approve</button>}
            {r.status === "APPROVED" && <button className="btn" onClick={() => { const reason = prompt("Reason for restating"); if (reason) act("POST", `/nav-runs/${id}/restate`, { reason }); }}>Restate</button>}</span>]]} />
          {data?.runs?.some((r) => r.status === "BLOCKED") && <p className="muted">A BLOCKED run is missing a price or an FX rate. Its detail lists what.</p>}
        </>}
        {tab === "units" && <>
          <p>NAV per unit: <b>{f2(data?.nav_per_unit)}</b> · Units outstanding: <b>{f2(data?.units_outstanding)}</b> · NAV date {data?.nav_date || "—"}</p>
          <Row><Field label="Investor name" value={f.inv} onChange={(v) => set("inv", v)} width={160} /><button className="btn" onClick={() => act("POST", `/portfolios/${pf}/investors`, { name: f.inv }, "Investor added.")}>Add investor</button></Row>
          <Row>
            <Select label="Investor" value={f.iid} allowEmpty options={(data?.investors || []).map((i) => ({ value: i.investor_id, label: i.name || i.investor_id }))} onChange={(v) => set("iid", v)} />
            <Field label="Investor id" value={f.iid} onChange={(v) => set("iid", v)} width={170} />
            <Select label="Kind" value={f.kind || "SUBSCRIPTION"} options={["SUBSCRIPTION", "REDEMPTION"]} onChange={(v) => set("kind", v)} />
            <Field label="Date" type="date" value={f.ud} onChange={(v) => set("ud", v)} /><Field label="Amount" value={f.uamt} onChange={(v) => set("uamt", v)} width={100} />
            <button className="btn" onClick={() => act("POST", `/portfolios/${pf}/unit-transactions`, { investor_id: f.iid, kind: f.kind || "SUBSCRIPTION", trade_date: f.ud, amount: f.uamt }, "Requested at the approved NAV of that date.")}>Request</button>
          </Row>
          <Table rows={data?.investors} cols={[["name", "Investor"], ["units", "Units", f2], ["value", "Value", f2]]} />
          <Table rows={data?.transactions} cols={[["trade_date", "Date"], ["kind", "Kind"], ["amount", "Amount", f2], ["nav_per_unit", "NAV/unit", f2], ["units", "Units", f2], ["state", "State"], ["id", "Actions", (id, r) => r.state === "PENDING_APPROVAL" ? <span className="row" style={{ gap: 6 }}><button className="btn" onClick={() => act("POST", `/unit-transactions/${id}/approve`, {}, "Approved.")}>Approve</button><button className="btn" onClick={() => act("POST", `/unit-transactions/${id}/reject`, {}, "Rejected.")}>Reject</button></span> : null]]} />
        </>}
        {tab === "fees" && <>
          <Row><Field label="Management % (0.02 = 2%)" value={f.mg} onChange={(v) => set("mg", v)} width={110} /><Field label="Performance %" value={f.pf} onChange={(v) => set("pf", v)} width={90} /><Field label="Hurdle %" value={f.hu} onChange={(v) => set("hu", v)} width={80} /><Field label="Starts" type="date" value={f.fs} onChange={(v) => set("fs", v)} />
            <button className="btn" onClick={() => act("POST", `/portfolios/${pf}/fees/schedule`, { mgmt_pct: f.mg || 0, perf_pct: f.pf || 0, hurdle_pct: f.hu || 0, effective_from: f.fs || undefined }, "Schedule saved.")}>Save schedule</button>
            <button className="btn" onClick={() => act("POST", `/portfolios/${pf}/fees/accrue`, { up_to: asOf }, "Accrued.")}>Accrue to {asOf}</button></Row>
          {data && <p>Management fee accrued: <b>{f2(data.management_accrued)}</b> · NAV {f2(data.nav)} · Net of fees {f2(data.net_nav)}<br />Performance fee if charged now: <b>{f2(data.performance_fee_if_crystallised?.fee)}</b><br /><span className="muted">{data.note}</span></p>}
        </>}
        {tab === "fees" && data?.gn && <><h3>Before And After Fees</h3>{data.gn.gross == null ? <p className="muted">Needs at least two approved NAVs.</p> : <>
          <p>Return before the management fee <b>{pct(data.gn.gross)}</b> · after it <b>{pct(data.gn.net)}</b> · cost of the fee <b>{pct(data.gn.cost)}</b></p>
          {!data.gn.accrual_days && <p className="muted">No fee has been accrued yet, so both are the same. Press Accrue first.</p>}
          <Table rows={[...data.gn.rows].reverse().slice(0, 60)} cols={[["date", "Date"], ["gross", "Before fees", pct], ["net", "After fees", pct]]} /><p className="muted small">From approved NAVs, since the first one. The performance fee is not included, because it is only charged when it is crystallised.</p></>}</>}
        {tab === "recon" && <Recon data={data} pf={pf} asOf={asOf} act={act} />}
        {tab === "wait" && <><p className="muted">Everything in your portfolios that waits for a second person. The person who entered a record cannot approve it.</p>
          <Table rows={data?.items} cols={[["date", "Date"], ["portfolio", "Portfolio"], ["what", "What"], ["detail", "Detail"], ["amount", "Amount", f2], ["id", "Actions", (id, r) => (r.path === "reconciliation-exceptions" ? <span className="muted">See Reconciliation</span> : <span className="row" style={{ gap: 6 }}><button className="btn" onClick={() => act("POST", `/${r.path}/${id}/approve`, {}, "Approved.")}>Approve</button>
            {r.path !== "nav-runs" && <button className="btn" onClick={() => { const reason = prompt("Reason for rejecting"); if (reason) act("POST", `/${r.path}/${id}/reject`, { reason }, "Rejected."); }}>Reject</button>}</span>)]]} /></>}
        {tab === "attr" && <>
          <Row><Field label="From" type="date" value={f.af} onChange={(v) => set("af", v)} /><Field label="To" type="date" value={f.at} onChange={(v) => set("at", v)} />
            <button className="btn" onClick={async () => { const r = await call("GET", `/portfolios/${pf}/attribution?from=${f.af}&to=${f.at}&benchmark=NIFTY500`); if (r) setData(r); }}>Run against Nifty 500</button></Row>
          {data?.rows && <><p>Portfolio {(data.portfolio * 100).toFixed(2)}% · Nifty 500 {(data.benchmark * 100).toFixed(2)}% · Active {(data.active * 100).toFixed(2)}% (allocation {(data.allocation * 100).toFixed(2)}%, selection {(data.selection * 100).toFixed(2)}%, interaction {(data.interaction * 100).toFixed(2)}%)</p>
            <Table rows={data.rows} cols={[["key", "Sector"], ["allocation", "Allocation", (v) => `${(v * 100).toFixed(2)}%`], ["selection", "Selection", (v) => `${(v * 100).toFixed(2)}%`], ["interaction", "Interaction", (v) => `${(v * 100).toFixed(2)}%`], ["total", "Total", (v) => `${(v * 100).toFixed(2)}%`]]} />
            {data.notes?.map((n) => <p key={n} className="muted">{n}</p>)}</>}
        </>}
        {tab === "audit" && <Table rows={data?.events} cols={[["created_at", "When"], ["actor", "Who"], ["action", "What"], ["subject_kind", "On"]]} />}
      </div>}
    </div>
  );
}

/** The custodian's holding statement against our own positions. Paste or upload lines of "symbol, quantity[, value]"; nothing in the ledger changes. */
function Recon({ data, pf, asOf, act }) {
  const [text, setText] = useState(""), [bad, setBad] = useState([]);
  const held = data?.held || [], sym = (k) => held.find((h) => String(k).includes(h.instrument_id))?.symbol || k;
  const run = () => {
    const { rows, unread } = parseCustodian(text, held); setBad(unread);
    if (rows.length) act("POST", `/portfolios/${pf}/reconciliations`, { kind: "POSITIONS", as_of: asOf, external: rows }, "Compared. Differences are listed below.");
  };
  return <>
    <h3>Compare With The Custodian</h3>
    <p className="muted">Paste the custodian&apos;s holdings as lines of symbol, quantity and value, or choose their CSV file. It is compared with the positions as of {asOf}. Nothing in the ledger changes.</p>
    <textarea rows={5} style={{ width: "100%", maxWidth: 640 }} placeholder={"SYMBOL, QUANTITY, VALUE\nTCS, 100, 412500"} value={text} onChange={(e) => setText(e.target.value)} aria-label="Custodian holdings" />
    <Row><input type="file" accept=".csv,.txt" aria-label="Custodian file" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} /><button className="btn primary" disabled={!text.trim()} onClick={run}>Compare</button></Row>
    {bad.length > 0 && <div className="note warn small">Lines not read: {bad.slice(0, 8).join(" | ")}</div>}
    <h3>Differences</h3>
    <Table rows={data?.exceptions} cols={[["as_of", "Date"], ["run_kind", "Checked"], ["kind", "Difference", (k) => ({ MISSING_EXTERNAL: "Not at the custodian", MISSING_INTERNAL: "Not in our ledger", MISMATCH: "Figures differ" }[k] || k)], ["key", "Holding", sym], ["state", "State"], ["resolution_reason", "Reason"], ["id", "Actions", (id, r) => (["OPEN", "INVESTIGATING"].includes(r.state) ? <button className="btn" onClick={() => { const reason = prompt("How was this settled?"); if (reason) act("POST", `/reconciliation-exceptions/${id}/resolve`, { state: "RESOLVED", reason }, "Settled."); }}>Settle</button> : null)]]} />
    <h3>Earlier Checks</h3><Table rows={data?.runs} cols={[["as_of", "Date"], ["kind", "Checked"], ["status", "Result"]]} />
  </>;
}
