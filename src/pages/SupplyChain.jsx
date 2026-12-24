// Supply Chain Map (tracker 21.3-05): suppliers on the left, the company in the middle, customers on the right. A solid line = Confirmed (named in the
// company's own exchange filing), a dashed line = Possible (named by a web page). Every link opens its source.
import { useEffect, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { navigate, href } from "../lib/router.js";
import { PageHead, Seg, Loading, Empty } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { StartTiles } from "../components/StartTiles.jsx";

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
function Diagram({ map, onPick }) {
  const L = map.links.filter((l) => l.side === "supplier").slice(0, 14), R = map.links.filter((l) => l.side === "customer").slice(0, 14);
  const n = Math.max(L.length, R.length, 3), H = n * 46 + 60, W = 1000, bw = 280, cy = H / 2;
  const y = (i, len) => 40 + (H - 60) * ((i + 0.5) / len);
  const box = (l, i, len, side) => {
    const x = side === "L" ? 10 : W - bw - 10, yy = y(i, len), x1 = side === "L" ? x + bw : x, x2 = side === "L" ? W / 2 - 100 : W / 2 + 100, sure = l.status === "confirmed";
    return (
      <g key={`${side}${l.other}`} role="button" tabIndex={0} style={{ cursor: "pointer" }} onClick={() => onPick(l)} onKeyDown={(e) => e.key === "Enter" && onPick(l)}>
        <path d={`M${x1},${yy} C${(x1 + x2) / 2},${yy} ${(x1 + x2) / 2},${cy} ${x2},${cy}`} fill="none" stroke={sure ? "var(--pos)" : "var(--muted)"} strokeWidth={sure ? 2 : 1.3} strokeDasharray={sure ? "" : "5 5"} />
        <rect x={x} y={yy - 18} width={bw} height="36" rx="6" fill="var(--panel)" stroke={sure ? "var(--pos)" : "var(--line)"} strokeDasharray={sure ? "" : "4 4"} />
        <text x={x + 10} y={yy - 2} fontSize="13" fontWeight="600" fill="var(--text)">{cut(l.other, 36)}</text>
        <text x={x + 10} y={yy + 12} fontSize="10.5" fill="var(--muted)">{cut(l.what || (sure ? "Confirmed" : "Possible"), 48)}</text>
        <title>{`${l.other}\n${sure ? "Confirmed" : "Possible"} · ${l.source}`}</title>
      </g>);
  };
  return (
    <div style={{ overflowX: "auto" }}><svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", minWidth: 720 }} aria-label={`Suppliers and customers of ${map.name}`}>
      <text x="10" y="18" fontSize="13" fontWeight="700" fill="var(--muted)">Suppliers ({L.length})</text><text x={W - 10} y="18" fontSize="13" fontWeight="700" textAnchor="end" fill="var(--muted)">Customers ({R.length})</text>
      {L.map((l, i) => box(l, i, L.length, "L"))}{R.map((l, i) => box(l, i, R.length, "R"))}
      <rect x={W / 2 - 100} y={cy - 28} width="200" height="56" rx="8" fill="var(--ink)" /><text x={W / 2} y={cy - 2} textAnchor="middle" fontSize="16" fontWeight="700" fill="var(--on-ink)">{map.symbol}</text><text x={W / 2} y={cy + 16} textAnchor="middle" fontSize="11" fill="var(--on-ink)">{cut(map.name, 30)}</text>
    </svg></div>
  );
}

export default function SupplyChain({ route }) {
  const d = useData(), id = route.args[0] || null, sec = id ? d.secById.get(id) : null;
  const [map, setMap] = useState(null), [err, setErr] = useState(null), [only, setOnly] = useState("all"), [pick, setPick] = useState(null), [asked, setAsked] = useState(false);
  const timer = useRef(0);
  useEffect(() => {
    setMap(null); setErr(null); setPick(null); setAsked(false);
    if (!sec || !SERVER_ON) return undefined;
    let on = true;
    const load = () => api("GET", `/api/supply/${sec.id}`).then((m) => { if (!on) return; setMap(m); if (m.run?.status === "running") timer.current = setTimeout(load, 5000); }).catch((e) => on && setErr(e.message));
    load();
    return () => { on = false; clearTimeout(timer.current); };
  }, [sec?.id, asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const build = async () => { setErr(null); try { const r = await api("POST", `/api/supply/${sec.id}`); if (r.fresh) setErr("This map was made in the last 7 days, so it is up to date."); else setAsked((v) => !v); } catch (e) { setErr(e.message); } };
  const running = map?.run?.status === "running", links = (map?.links || []).filter((l) => only === "all" || l.status === "confirmed");
  return (
    <div className="page">
      <PageHead title="Supply Chain Map" sub="Who a company sells to and who it buys from. Every link says where it comes from, and whether the company itself has confirmed it.">
        <InstrumentPicker value={sec ? { label: `${sec.symbol} · ${sec.name}` } : null} secOnly onChange={(r) => navigate(`supply/${r.id}`)} placeholder="Pick a company…" width={280} />
      </PageHead>
      {!SERVER_ON ? <Empty>This page needs the TA server.</Empty> : !sec ? <StartTiles onPick={(s) => navigate(`supply/${s.id || s}`)} /> : (
        <div className="stack">
          {err && <div className="note warn small">{err}</div>}
          {!map ? !err && <Loading what="the map" /> : <>
            <div className="card stack">
              <div className="row wrap between" style={{ gap: 10 }}>
                <h3 style={{ margin: 0 }}>{map.name}</h3>
                <span className="row wrap" style={{ gap: 8 }}>{map.links.length > 0 && <Seg value={only} onChange={setOnly} options={[{ value: "all", label: "All links" }, { value: "sure", label: "Confirmed only" }]} />}
                  <button className="btn sm primary" disabled={running} onClick={build}>{running ? "Reading documents… 1 to 3 minutes" : map.run ? "Look again" : "Make the map"}</button></span>
              </div>
              {links.length ? <Diagram map={{ ...map, links }} onPick={setPick} /> : <Empty>{running ? "Reading the company's filings and searching the web. The map appears here by itself." : !map.run ? "No map yet. Press Make the map: it reads the company's order filings and call transcripts, then searches the web." : "No customer or supplier is named in the sources read."}</Empty>}
              {pick && <div className="note small stack" style={{ gap: 4 }}><span><b>{pick.other}</b> is a {pick.side} · <span className={`badge ${pick.status === "confirmed" ? "g" : ""}`}>{pick.status === "confirmed" ? "Confirmed" : "Possible"}</span></span>{pick.what && <span>{pick.what}</span>}{pick.quote && <span className="muted">“{pick.quote}”</span>}<span><a href={pick.url} target="_blank" rel="noreferrer">{pick.source}</a>{pick.otherId && <> · <a href={href(`supply/${pick.otherId}`)}>Open its own map</a></>}</span></div>}
              <div className="small muted">Solid green line: Confirmed, the name is in a document the company filed. Dashed line: Possible, named by a web page only. Click a box for its source.{map.run?.finishedAt ? ` Last made ${new Date(map.run.finishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}: ${map.run.readable} of ${map.run.docs} filings could be read (scanned ones cannot).` : ""}</div>
              {map.run?.status === "error" && <div className="note warn small">The last try did not finish: {map.run.note}</div>}
            </div>
            {links.length > 0 && <DataTable title="Every Link and Its Source" exportName={`supply_chain_${map.symbol}`} tableId="supply" rows={links} rowKey={(r) => `${r.side}${r.other}`} pageSize={40} columns={[
              { key: "other", label: "Company", value: (r) => r.other, render: (r) => (r.otherId && d.secById.get(r.otherId) ? <a href={href(`supply/${r.otherId}`)}>{r.other}</a> : r.other) }, { key: "side", label: "Role", value: (r) => (r.side === "customer" ? "Customer" : "Supplier") },
              { key: "st", label: "Sure?", value: (r) => (r.status === "confirmed" ? "Confirmed" : "Possible"), render: (r) => <span className={`badge ${r.status === "confirmed" ? "g" : ""}`}>{r.status === "confirmed" ? "Confirmed" : "Possible"}</span> },
              { key: "what", label: "What", w: 260, value: (r) => r.what || "", render: (r) => <span style={{ whiteSpace: "normal" }}>{r.what || "—"}</span> }, { key: "date", label: "Date", value: (r) => r.date || "" }, { key: "src", label: "Source", value: (r) => r.source, render: (r) => <a href={r.url} target="_blank" rel="noreferrer">{r.source}</a> }]} />}
          </>}
        </div>)}
      <p className="legend-note">Companies rarely name all their customers and suppliers, so a map is never complete. Filings are read for Indian companies only; for others every link comes from the web and is marked Possible. An AI reads the documents: open the source before relying on a link.</p>
    </div>
  );
}
