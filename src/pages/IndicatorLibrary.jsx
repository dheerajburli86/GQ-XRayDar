// The owner's indicator list (2026-12-04) as a page: every indicator, what it measures, its priority from the
// document, and where it lives here (Chart lab study, built-in switch, screen fields, pages). Data: engine/indicatorCatalog.js.
// Readings are counts and states to look at and screen on; none of them is a score.
import { useMemo, useState } from "react";
import { PageHead, Badge } from "../components/ui.jsx";
import { href } from "../lib/router.js";
import { AREAS, CATALOG_INTRO, LIST_PRESETS } from "../../engine/indicatorCatalog.js";
import { STUDIES } from "../../engine/studies.js";
import { FIELD } from "../../engine/fields.js";

const PRI = { Essential: "g", High: "b", Medium: "", Low: "" };
const PAGE_NAME = { rotation: "Sector rotation (RRG)", rs: "Relative strength", glocom: "GLOCOM / LOCOM" };

export default function IndicatorLibrary() {
  const [q, setQ] = useState("");
  const [pri, setPri] = useState("");
  const studyName = useMemo(() => Object.fromEntries(STUDIES.map((s) => [s.key, s.name])), []);
  const areas = AREAS.map((a) => ({
    ...a,
    items: a.items.filter((i) => (!pri || i.priority === pri) && (!q || `${i.name} ${i.measures}`.toLowerCase().includes(q.toLowerCase()))),
  })).filter((a) => a.items.length);
  const total = AREAS.reduce((n, a) => n + a.items.length, 0);

  return (
    <div className="stack">
      <PageHead title="Indicator library" sub={`${total} indicators from the technical-analysis indicator list, and where each one is in XRayDar`} />
      <div className="note">{CATALOG_INTRO.map((t) => <div key={t}>{t}</div>)}
        <div className="muted small">Chart lab: open a chart, then Indicators, and pick the study. Screen fields fill after the nightly engine run; the "vs country" ones use the stock's own market index.</div></div>
      <div className="row wrap" style={{ gap: 8 }}>
        <input className="input" placeholder="Search indicators" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
        {["", "Essential", "High", "Medium", "Low"].map((p) => <button key={p || "all"} className={`btn sm ${pri === p ? "" : "ghost"}`} onClick={() => setPri(p)}>{p || "All"}</button>)}
      </div>
      {areas.map((a) => (
        <div key={a.key} className="card stack" style={{ gap: 6 }}>
          <div><b>{a.title}</b> <span className="muted small">{a.about}</span></div>
          <table className="tbl"><thead><tr><th>Indicator</th><th>What it measures</th><th>Priority</th><th>Chart lab</th><th>Screen on</th><th>Also on</th></tr></thead>
            <tbody>{a.items.map((i) => (
              <tr key={i.name}>
                <td><b>{i.name}</b></td>
                <td>{i.measures}</td>
                <td><Badge kind={PRI[i.priority]}>{i.priority}</Badge></td>
                <td className="small">{i.study ? <span>Study: {studyName[i.study] || i.study}</span> : null}{i.study && i.builtin ? <br /> : null}{i.builtin ? <span className="muted">{i.builtin}</span> : null}</td>
                <td className="small">{i.fields.length ? i.fields.map((f) => <span key={f} className="chip" title={f}>{FIELD[f]?.label || f}</span>) : <span className="muted">chart only</span>}</td>
                <td className="small">{(i.pages || []).map((p) => <a key={p} href={href(p)} style={{ marginRight: 8 }}>{PAGE_NAME[p] || p.replace("screens/", "")}</a>)}</td>
              </tr>
            ))}</tbody></table>
        </div>
      ))}
      <div className="card stack" style={{ gap: 6 }}>
        <b>Ready screens from this list</b>
        <div className="row wrap" style={{ gap: 6 }}>{LIST_PRESETS.map((p) => <a key={p.name} className="chip" href={href("screener", { preset: p.name })}>{p.name}</a>)}</div>
      </div>
    </div>
  );
}
