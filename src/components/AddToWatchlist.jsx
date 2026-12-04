// "＋" on a table row: put the security on a watchlist without opening its page.
import { useEffect, useRef, useState } from "react";
import { usePersistent, uid } from "../lib/storage.js";
import { addToList, normaliseList } from "../../engine/watchlist.js";
import { useData } from "../data/store.jsx";
import { fieldValue } from "../../engine/fields.js";

const today = () => new Date().toISOString().slice(0, 10);

export function AddToWatchlist({ sec, row }) {
  const d = useData();
  const [wls, setWls] = usePersistent("watchlists", {});
  const [pos, setPos] = useState(null);
  const [name, setName] = useState("");
  const [done, setDone] = useState(null);
  const box = useRef(null);
  useEffect(() => {
    if (!pos) return undefined;
    const off = (e) => { if (box.current && !box.current.contains(e.target)) setPos(null); };
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [pos]);
  if (!sec?.id) return null;
  const lists = Object.entries(wls || {});
  const price = () => { const r = row || d.rowById?.get(sec.id); return r ? fieldValue("close", r) ?? null : null; };
  const put = (key, base) => {
    const { list, added } = addToList(base, [sec.id], { date: today(), priceOf: price });
    setWls((all) => ({ ...(all || {}), [key]: list }));
    setDone(`${added.length ? "Added to" : "Already in"} ${list.name}`);
    setTimeout(() => { setDone(null); setPos(null); }, 1100);
  };
  const create = () => {
    const nm = name.trim().slice(0, 60);
    if (!nm) return;
    put(uid(), normaliseList({ name: nm, ids: [], weights: {} }));
    setName("");
  };
  const open = (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setPos({ x: Math.min(r.left, window.innerWidth - 240), y: Math.min(r.bottom + 2, window.innerHeight - 260) }); };
  const inAny = lists.some(([, w]) => (w?.ids || []).includes(sec.id));
  return (
    <span data-html2canvas-ignore>
      <button className="btn sm ghost wl-add" title={inAny ? "On a watchlist already. Add to another" : "Add to a watchlist"} onClick={open}>{inAny ? "★" : "＋"}</button>
      {pos && (
        <div ref={box} className="wl-pop" style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 1300 }} onClick={(e) => e.stopPropagation()}>
          {done ? <div className="small">{done}</div> : <>
            <div className="small muted">Add {sec.symbol} to…</div>
            <div className="wl-pop-list">{lists.length ? lists.map(([k, w]) => <button key={k} className="btn sm ghost" style={{ justifyContent: "flex-start" }} onClick={() => put(k, w)}>{w.name || "Watchlist"}{(w.ids || []).includes(sec.id) ? " ✓" : ""}</button>) : <span className="small muted">No lists yet.</span>}</div>
            <div className="row" style={{ gap: 4 }}><input className="input sm" style={{ width: 120 }} placeholder="New list name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} /><button className="btn sm" disabled={!name.trim()} onClick={create}>Create</button></div>
          </>}
        </div>
      )}
    </span>
  );
}
