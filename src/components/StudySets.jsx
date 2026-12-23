// Saved indicator sets: name the indicators (and their settings) currently on a chart / tile screen, load them later.
import { useState } from "react";
import { usePersistent } from "../lib/storage.js";
import { localToday } from "../lib/today.js";

/** `kind` keeps the two shapes apart: "studies" (a studies map) and "adds" (a list of picked indicators). */
export function StudySets({ kind, value, onLoad }) {
  const [sets, setSets] = usePersistent("indicatorSets", {});
  const [name, setName] = useState("");
  const mine = Object.entries(sets || {}).filter(([, x]) => x?.kind === kind);
  const empty = kind === "adds" ? !value?.length : !Object.values(value || {}).some((x) => x?.on);
  const save = () => {
    const n = name.trim().slice(0, 40);
    if (!n || empty) return;
    setSets({ ...(sets || {}), [n]: { kind, value: JSON.parse(JSON.stringify(value)), saved: localToday() } });
    setName("");
  };
  return (
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }} data-html2canvas-ignore>
      <span className="small muted">Saved sets</span>
      <select className="input sm" value="" onChange={(e) => { const x = sets[e.target.value]; if (x) onLoad(JSON.parse(JSON.stringify(x.value))); }}>
        <option value="">{mine.length ? "Load a saved set…" : "none saved yet"}</option>
        {mine.map(([n]) => <option key={n} value={n}>{n}</option>)}
      </select>
      <input className="input sm" style={{ width: 130 }} placeholder="Name this set" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
      <button className="btn sm" disabled={!name.trim() || empty} onClick={save} title="Save the indicators now shown, with their settings">Save</button>
      {mine.length > 0 && <select className="input sm" value="" onChange={(e) => { if (e.target.value) { const n = { ...sets }; delete n[e.target.value]; setSets(n); } }} title="Delete a saved set"><option value="">Delete…</option>{mine.map(([n]) => <option key={n} value={n}>{n}</option>)}</select>}
    </div>
  );
}
