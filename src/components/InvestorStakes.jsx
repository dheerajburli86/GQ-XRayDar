// Investor stakes (tracker 21.3-03): who holds 1% or more of each Indian company, from the shareholding pattern it files every quarter, and what
// changed against the filing before. Names are the user's own choice to follow; facts as filed, nothing here is a recommendation.
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAsync } from "../lib/useAsync.js";
import { usePersistent } from "../lib/storage.js";
import { fundMoves } from "../../engine/fundHolders.js";
import { Seg, Select, Loading, Empty, StockLink } from "./ui.jsx";
import { DataTable } from "./DataTable.jsx";
import { holderGroup, stakeChange, latestStakes } from "../../engine/holders.js";

const p2 = (v) => (v == null ? "—" : `${v.toFixed(2)}%`);
const CHANGES = ["New above 1%", "Raised", "Cut", "Now below 1%"];

export function InvestorStakes() {
  const d = useData();
  const [names0, setNames] = usePersistent("deals.follow", []);
  const names = useMemo(() => (Array.isArray(names0) ? names0 : []), [names0]);
  const [add, setAdd] = useState(""), [grp, setGrp] = useState("Person"), [chg, setChg] = useState("");
  const { data, loading, error } = useAsync(() => (d.api.holderChanges ? d.api.holderChanges() : { rows: [] }), [d.api]);
  const { data: lines } = useAsync(() => (names.length && d.api.holders ? d.api.holders({ names }) : []), [d.api, names.join("|")]);
  const rows = useMemo(() => (data?.rows || []).map((r, i) => ({ ...r, i, group: holderGroup(r.kind), ...stakeChange(r.pct, r.prev) })).filter((r) => (!grp || r.group === grp) && (!chg || r.change === chg)), [data, grp, chg]);
  const mine = useMemo(() => latestStakes(lines || []), [lines]);
  const [fg, setFg] = useState("Mutual fund"), moves = useMemo(() => fundMoves(data?.rows, fg), [data, fg]);
  if (error) return <Empty>Stakes could not be loaded. Please try again.</Empty>;
  if (loading && !data) return <Loading what="Investor stakes" />;
  const stock = { key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => { const s = d.secById.get(r.instrument_id); return s ? <StockLink sec={s} /> : r.symbol; } };
  const cols = [stock, { key: "c", label: "Company", value: (r) => r.cname }, { key: "h", label: "Shareholder", w: 260, value: (r) => r.h }, { key: "chg", label: "What changed", value: (r) => r.change, render: (r) => <span className={`badge ${r.diff > 0 ? "g" : r.diff < 0 ? "r" : ""}`}>{r.change}</span> },
    { key: "p", label: "Before", num: true, value: (r) => r.prev, render: (r) => p2(r.prev) }, { key: "n", label: "Now", num: true, value: (r) => r.pct, render: (r) => p2(r.pct) }, { key: "diff", label: "Change (points)", num: true, value: (r) => r.diff, render: (r) => <span className={r.diff > 0 ? "pos" : r.diff < 0 ? "neg" : ""}>{r.diff > 0 ? "+" : ""}{r.diff.toFixed(2)}</span> }, { key: "d", label: "Holding on", value: (r) => r.d }];
  return (
    <div className="stack">
      <div className="card stack" style={{ gap: 8 }}><b>Names I Follow</b>
        <form className="row wrap" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); const v = add.trim(); if (v && !names.includes(v)) setNames([...names, v]); setAdd(""); }}><input placeholder="Investor or fund, as named in filings" value={add} onChange={(e) => setAdd(e.target.value)} style={{ width: 260 }} /><button className="btn sm primary" type="submit">Follow</button>
          {names.map((n) => <span key={n} className="chip">{n} <button type="button" className="btn sm ghost" aria-label={`Stop following ${n}`} onClick={() => setNames(names.filter((x) => x !== n))}>✕</button></span>)}</form>
        {!names.length ? <span className="small muted">Follow an investor or fund to see every company where it holds 1% or more, and what it added or cut. The same names are used on the Bulk & Block Deals tab.</span>
          : mine.length ? <DataTable title="Their Stakes" exportName="followed_stakes" tableId="stakes-mine" rows={mine} rowKey={(r) => `${r.symbol}|${r.h}`} pageSize={25} initialSort={{ key: "diff", dir: "desc" }} columns={cols} /> : <span className="small muted">No stake of 1% or more filed under these names. Try fewer words, for example only the family name.</span>}
      </div>
      <div className="card"><div className="row wrap" style={{ gap: 8 }}><b>Companies Where Funds Moved</b><Seg value={fg} onChange={setFg} options={["Mutual fund", "Foreign fund", "Insurance"].map((v) => ({ value: v, label: v }))} /></div>
        <DataTable title={`${fg}s: Raised, Cut, New And Gone`} exportName="fund_moves" tableId="fundmoves" rows={moves} rowKey={(r) => r.symbol} pageSize={25} columns={[{ key: "s", label: "Stock", value: (r) => r.symbol, render: (r) => { const s = d.secById.get(r.id); return s ? <StockLink sec={s} /> : r.symbol; } }, { key: "n", label: "Company", value: (r) => r.name }, { key: "a", label: "New above 1%", num: true, value: (r) => r.added }, { key: "u", label: "Raised", num: true, value: (r) => r.up }, { key: "d", label: "Cut", num: true, value: (r) => r.down }, { key: "l", label: "Now below 1%", num: true, value: (r) => r.left }, { key: "net", label: "Net change (points)", num: true, value: (r) => r.net, render: (r) => <span className={r.net > 0 ? "pos" : r.net < 0 ? "neg" : ""}>{r.net > 0 ? "+" : ""}{r.net.toFixed(2)}</span> }]} />
        <div className="small muted">Counts funds that hold 1% or more, the only ones a filing names. A fund that fell below 1% may still hold shares.</div></div>
      <DataTable title="Stakes That Changed Most" exportName="stake_changes" tableId="stakes" rows={rows} rowKey={(r) => r.i} pageSize={50} initialSort={{ key: "diff", dir: "desc" }} columns={cols}
        toolbar={<><Select label="Shareholder" value={grp} onChange={(v) => setGrp(v || "")} allowEmpty="Everyone" options={["Person", "Mutual fund", "Insurance", "Foreign fund", "Indian fund (AIF)", "Pension fund", "Company", "Other"]} /><Select label="Change" value={chg} onChange={(v) => setChg(v || "")} allowEmpty="Any change" options={CHANGES} /></>} />
      <p className="legend-note">{data?.companies || 0} companies compared with their filing before{data?.waiting ? `; ${data.waiting.toLocaleString("en-IN")} filings are still being read` : ""}. A company names only public shareholders with 1% or more, so “Now below 1%” can mean sold or only reduced. Owners of the company (promoters) are left out of the change list. NSE main-board companies.</p>
    </div>
  );
}
