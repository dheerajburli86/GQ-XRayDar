// The filed result itself, opened at the line a figure came from (engine/filingLine.js).
import { useEffect, useRef } from "react";
import { Modal } from "./Share.jsx";
import { Empty, Loading } from "./ui.jsx";
import { useAsync } from "../lib/useAsync.js";
import { api } from "../lib/server.js";
import { cellNumber, linesBehind } from "../../engine/filingLine.js";
import { QTR } from "../../engine/results.js";
export function FilingLines({ id, qe, cons, what, label, doc, name, onClose }) {
  const { data, error } = useAsync(() => api("GET", `/api/filing-lines/${id}?qe=${qe}&cons=${cons ? 1 : 0}`), [id, qe, cons]), at = useRef(null);
  const hit = data ? linesBehind(data.lines, what) : [], on = new Set(hit.map((h) => h.row));
  useEffect(() => { at.current?.scrollIntoView({ block: "center" }); }, [data]);
  return <Modal title={`${name}, ${QTR(qe)}: ${label} in the filed result`} onClose={onClose} width={900}>
    {error ? <Empty>{error.message}</Empty> : !data ? <Loading what="the filed document" /> : <div className="stack">
      <div className="small">{!hit.length ? "This figure could not be matched to a line of the document, so nothing is marked." : what === "op" && hit.length > 1 ? "Operating profit is not a line in the filing. It is worked out from the marked lines: profit before exceptional items, plus interest and depreciation, minus other income." : "The marked line is where the figure comes from."}{data.unit ? ` Amounts in the document are in ${data.unit.toLowerCase()} of rupees.` : ""} <a href={doc} target="_blank" rel="noreferrer">Open it at NSE</a></div>
      <div style={{ maxHeight: "62vh", overflow: "auto" }}><table className="tbl" style={{ width: "100%" }}><tbody>{data.rows.map((r, i) => <tr key={i} ref={i === hit[0]?.row ? at : null} style={on.has(i) ? { background: "color-mix(in srgb, #facc15 30%, transparent)", fontWeight: 700 } : null}>{r.map((c, j) => <td key={j} className={j && cellNumber(c) != null ? "num" : ""} style={{ whiteSpace: "normal", outline: hit.some((h) => h.row === i && h.col === j) ? "2px solid #facc15" : "none" }}>{c}</td>)}</tr>)}</tbody></table></div></div>}
  </Modal>;
}
