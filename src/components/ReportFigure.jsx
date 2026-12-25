// A figure of an Indian company's yearly statement: click it to find the page of the company's own annual report that carries it.
import { useEffect, useState } from "react";
import { Modal } from "./Share.jsx";
import { Empty, Loading } from "./ui.jsx";
import { api } from "../lib/server.js";
import { findFigure, reportYear } from "../../engine/reportFigure.js";
export function ReportFigure({ sec, label, col, value, onClose }) {
  const [s, setS] = useState({ step: "the list of annual reports" }), year = reportYear(col);
  useEffect(() => {
    let on = true;
    (async () => {
      const l = await api("GET", `/api/reports/list/${sec.id}`), r = l.reports.find((x) => x.year === year && !x.revised) || l.reports.find((x) => x.year === year);
      if (!r) return { none: `NSE lists no annual report for ${year}.` };
      if (on) setS({ step: `the ${year} annual report. A long report takes up to a minute` });
      const doc = await api("POST", "/api/reports/open", { url: r.url });
      return { r, readable: doc.readable, n: doc.pages.length, hits: findFigure(doc.pages, label, value) };
    })().then((x) => on && setS(x), (e) => on && setS({ err: e.message }));
    return () => { on = false; };
  }, [sec.id, label, col, value, year]);
  const zip = /\.zip$/i.test(s.r?.url || "");
  return <Modal title={`${sec.symbol}: ${label}, ${col}`} onClose={onClose} width={820}>
    {s.step ? <Loading what={s.step} /> : s.err || s.none ? <Empty>{s.err || s.none}</Empty> : <div className="stack">
      <div className="small">{!s.readable ? "This report is a scan, so its words cannot be searched." : s.hits.length ? `Found in the company's annual report for ${year} (${s.n} pages).` : `This amount was not found beside "${label}" in the annual report for ${year}. CMIE regroups some lines, so its figure can differ from the printed one.`} <a href={s.r.url} target="_blank" rel="noreferrer">Open the report at NSE</a></div>
      {s.hits.map((h) => <div key={h.page} style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}><div className="row wrap" style={{ gap: 8 }}><b>Page {h.page}</b><span className="small muted">printed in {h.unit}</span>{!zip && <a className="btn sm" href={`${s.r.url}#page=${h.page}`} target="_blank" rel="noreferrer">Open this page</a>}</div><div className="small" style={{ marginTop: 4, lineHeight: 1.6 }}>… {h.snippet.before}<mark>{h.snippet.hit}</mark>{h.snippet.after} …</div></div>)}
      {s.hits.length > 1 && <div className="small muted">The same amount can stand on several pages: the standalone and the group accounts, the highlights and the notes.</div>}</div>}
  </Modal>;
}
