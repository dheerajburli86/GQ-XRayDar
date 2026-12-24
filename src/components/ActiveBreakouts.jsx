// Chart patterns that have broken out (or down) in the latest stored data, as one table (screen fields chartPattern*).
import { useState } from "react";
import { DataTable } from "./DataTable.jsx";
import { Seg, Pct } from "./ui.jsx";
import { idColumns } from "./pickers.jsx";
export function ActiveBreakouts({ rows }) {
  const [tf, setTf] = useState("D"), [side, setSide] = useState("Up");
  const list = rows.filter((r) => r.flat?.[`chartPatternBreak${side}${tf}`]);
  return <div className="stack" style={{ gap: 6 }}>
    <div className="row wrap" style={{ gap: 8 }}><b>Active Chart-Pattern Breakouts</b><Seg value={tf} onChange={setTf} options={[{ value: "D", label: "Daily" }, { value: "W", label: "Weekly" }, { value: "M", label: "Monthly" }]} /><Seg value={side} onChange={setSide} options={[{ value: "Up", label: "Broke up" }, { value: "Down", label: "Broke down" }]} /></div>
    <DataTable title={`${list.length} ${side === "Up" ? "Breakouts" : "Breakdowns"}`} exportName="breakouts" tableId="breakouts" rows={list} pageSize={25} initialSort={{ key: "cap", dir: "desc" }} columns={[...idColumns(["sector", "cap"]),
      { key: "p", label: "Pattern", value: (r) => r.flat?.[`chartPattern${tf}`] || "" }, { key: "c", label: "Close", num: true, value: (r) => r.flat?.close ?? null }, { key: "d1", label: "1 Day", num: true, value: (r) => r.flat?.ret1D ?? null, render: (r) => <Pct v={r.flat?.ret1D} /> }]} />
    <div className="small muted">A shape found by fixed rules in the price history. A breakout can fail; this is not a signal to act.</div></div>;
}
