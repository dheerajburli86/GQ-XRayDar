// Supply Chain Map (tracker 21.3-05): suppliers on the left, the company in the middle, customers on the right. A solid line = Confirmed (named in the
// company's own exchange filing), a dashed line = Possible (named by a web page). Every link opens its source.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isHidden } from "../lib/features.js";
import { groupLinks } from "../../engine/supplyChain.js";
import { useData } from "../data/store.jsx";
import { api, SERVER_ON } from "../lib/server.js";
import { navigate, href } from "../lib/router.js";
import { PageHead, Seg, Loading, Empty } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { StartTiles } from "../components/StartTiles.jsx";

const ST = { confirmed: ["Confirmed", "g"], possible: ["Possible", "poss"], unnamed: ["Not named", ""] };
const Status = ({ s }) => <span className={`badge ${ST[s]?.[1] || ""}`}>{ST[s]?.[0] || s}</span>;
/** Suppliers on the left, the company in the middle, customers on the right; each side under its own headings. */
function Diagram({ map, onPick, picked }) {
  const box = useRef(null), [lines, setLines] = useState([]);
  const S = groupLinks(map.links.filter((l) => l.side === "supplier")), C = groupLinks(map.links.filter((l) => l.side === "customer"));
  useLayoutEffect(() => {
    const el = box.current; if (!el) return undefined;
    const draw = () => { const b = el.getBoundingClientRect(), m = el.querySelector(".sc-mid").getBoundingClientRect(), cy = m.top + m.height / 2 - b.top;
      setLines([...el.querySelectorAll(".sc-box")].map((x) => { const r = x.getBoundingClientRect(), left = x.dataset.side === "supplier", x1 = (left ? r.right : r.left) - b.left, x2 = (left ? m.left : m.right) - b.left, y = r.top + r.height / 2 - b.top, mx = (x1 + x2) / 2; return { d: `M${x1},${y} C${mx},${y} ${mx},${cy} ${x2},${cy}`, st: x.dataset.st }; })); };
    const ro = new ResizeObserver(draw); ro.observe(el); draw(); return () => ro.disconnect();
  }, [map]);
  const side = (title, groups, which) => (
    <div className="sc-side"><h4>{title}</h4>
      {!groups.length && <div className="small muted">None named in the sources read.</div>}
      {groups.map((g) => <div key={g.name} className="stack" style={{ gap: 6 }}>{(groups.length > 1 || g.name !== "Other") && <div className="sc-grp">{g.name}</div>}
        {g.items.map((l) => <button type="button" key={l.other} data-side={which} data-st={l.status} className={`sc-box${l.status === "unnamed" ? " un" : ""}${picked === l ? " on" : ""}`} onClick={() => onPick(l)}><span className="t"><span>{l.other}</span><Status s={l.status} /></span>{l.what && <span className="w" style={{ display: "block" }}>{l.what}</span>}</button>)}</div>)}
    </div>);
  return (
    <div className="sc-map" ref={box}>
      <svg aria-hidden="true">{lines.map((l, i) => <path key={i} d={l.d} fill="none" stroke={l.st === "confirmed" ? "var(--pos)" : "var(--muted)"} strokeWidth={l.st === "confirmed" ? 1.6 : 1.1} strokeDasharray={l.st === "confirmed" ? "" : l.st === "possible" ? "5 5" : "2 4"} opacity=".75" />)}</svg>
      {side(`Supplies ${map.symbol}`, S, "supplier")}
      <div className="sc-mid"><b>{map.symbol}</b><div className="small" style={{ color: "inherit" }}>{map.name}</div></div>
      {side(`Buys from or works with ${map.symbol}`, C, "customer")}
    </div>
  );
}
/** A listed company opens on its relative strength chart (in-house) or its stock page. */
const chartHref = (id) => (isHidden("screens") ? href(`stock/${id}`) : href(`screens/RSCMMA/s:${id}`));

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
  const running = map?.run?.status === "running", shown = useMemo(() => (map ? { ...map, links: map.links.filter((l) => only === "all" || l.status === "confirmed") } : null), [map, only]), links = shown?.links || [];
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
              {links.length ? <Diagram map={shown} onPick={setPick} picked={pick} /> : <Empty>{running ? "Reading the company's filings and searching the web. The map appears here by itself." : !map.run ? "No map yet. Press Make the map: it reads the company's order filings, agreements, call transcripts and newest annual report, then searches the web and government releases." : "No customer or supplier is named in the sources read."}</Empty>}
              {pick && <div className="note small stack" style={{ gap: 4 }}><span><b>{pick.other}</b> is a {pick.side} · <Status s={pick.status} /></span>{pick.what && <span>{pick.what}</span>}{pick.quote && <span className="muted">“{pick.quote}”</span>}<span><a href={pick.url} target="_blank" rel="noreferrer">{pick.source}</a>{pick.otherId && <> · <a href={chartHref(pick.otherId)}>{isHidden("screens") ? "Open its stock page" : "Open its relative strength chart"}</a> · <a href={href(`supply/${pick.otherId}`)}>Open its own map</a></>}</span></div>}
              <div className="small muted">Solid green line: Confirmed, the name is in a document the company filed. Dashed line: Possible, named only by a web page or in a memorandum. Not named: the filing describes the company but does not say who it is. Click a box for its source.{map.run?.finishedAt ? ` Last made ${new Date(map.run.finishedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}: ${map.run.readable} of ${map.run.docs} filings could be read (scanned ones cannot).` : ""}</div>
              {map.run?.status === "error" && <div className="note warn small">The last try did not finish: {map.run.note}</div>}
            </div>
            {links.length > 0 && <DataTable title="Every Link and Its Source" exportName={`supply_chain_${map.symbol}`} tableId="supply" rows={links} rowKey={(r) => `${r.side}${r.other}`} pageSize={40} columns={[
              { key: "other", label: "Company", value: (r) => r.other, render: (r) => (r.otherId && d.secById.get(r.otherId) ? <a href={href(`supply/${r.otherId}`)}>{r.other}</a> : r.other) }, { key: "side", label: "Role", value: (r) => (r.side === "customer" ? "Customer" : "Supplier") },
              { key: "st", label: "Sure?", value: (r) => ST[r.status]?.[0], render: (r) => <Status s={r.status} /> }, { key: "grp", label: "Group", value: (r) => r.group || "" },
              { key: "rs", label: "Chart", value: (r) => (r.otherId ? 1 : 0), render: (r) => (r.otherId && d.secById.get(r.otherId) ? <a href={chartHref(r.otherId)}>Open chart</a> : "—") },
              { key: "what", label: "What", w: 260, value: (r) => r.what || "", render: (r) => <span style={{ whiteSpace: "normal" }}>{r.what || "—"}</span> }, { key: "date", label: "Date", value: (r) => r.date || "" }, { key: "src", label: "Source", value: (r) => r.source, render: (r) => <a href={r.url} target="_blank" rel="noreferrer">{r.source}</a> }]} />}
          </>}
        </div>)}
      <p className="legend-note">Companies rarely name all their customers and suppliers, so a map is never complete. Filings are read for Indian companies only; for others every link comes from the web and is marked Possible. An AI reads the documents: open the source before relying on a link.</p>
    </div>
  );
}
