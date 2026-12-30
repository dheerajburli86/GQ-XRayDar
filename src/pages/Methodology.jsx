// How the numbers are made (tracker 13.1-01): sources and how fresh each is, how each score is worked out, known limits, and how to report a mistake.
import { useMemo } from "react";
import { useData } from "../data/store.jsx";
import { PageHead } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { href } from "../lib/router.js";
import { isInhouse } from "../lib/audience.js";
import { MODEL_VERSIONS } from "../../engine/versions.js";
import { SOURCES, METHODS, LIMITS } from "../../engine/methodologyText.js";

export default function Methodology() {
  const d = useData();
  const inside = isInhouse();
  const methods = useMemo(() => METHODS.filter((m) => inside || !m.inhouse), [inside]);
  const run = d.info?.run;
  return (
    <div className="page stack">
      <PageHead title="How the Numbers Are Made" sub="Where every number comes from, how fresh it is, how it is worked out, what it cannot tell you, and how to report a mistake." />
      <div className="card"><h3>How Fresh Is It Now?</h3>
        <p className="small">Prices, technical figures and our indices are as of <b>{d.info?.asOf || "—"}</b>, from the run that finished {run?.finished ? new Date(run.finished).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "—"} India time (method version {run?.methodologyVersion || "—"}). {d.secs.length.toLocaleString("en-IN")} securities are covered.</p></div>
      <DataTable title="Where the Data Comes From" exportName="sources" tableId="method-src" rows={SOURCES} rowKey={(r) => r.what} pageSize={50} columns={[
        { key: "what", label: "Data", w: 180, value: (r) => r.what }, { key: "from", label: "Source", w: 210, value: (r) => r.from, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.from}</span> }, { key: "when", label: "Updated", w: 160, value: (r) => r.when, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.when}</span> },
        { key: "note", label: "Good to know", w: 380, value: (r) => r.note, render: (r) => <span style={{ whiteSpace: "normal" }}>{r.note}</span> }]} />
      <div className="card"><h3>How Each Number Is Worked Out</h3>
        {methods.map((m) => <details key={m.name} style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}><summary><b>{m.name}</b> <span className="small muted">· {m.short}</span></summary>
          <ul className="small" style={{ margin: "6px 0", paddingLeft: 20 }}>{m.how.map((x) => <li key={x}>{x}</li>)}</ul>
          <div className="small muted">{m.page && <>See it: <a href={href(m.page)}>{m.pageLabel}</a>. </>}{m.version && MODEL_VERSIONS[m.version] && <>Version: {MODEL_VERSIONS[m.version]}</>}</div></details>)}
      </div>
      <div className="card"><h3>What the Numbers Cannot Tell You</h3><ul className="small" style={{ paddingLeft: 20 }}>{LIMITS.map((x) => <li key={x}>{x}</li>)}</ul></div>
      <div className="card"><h3>Found a Mistake?</h3>
        <p className="small">Tell us in <a href={href("community")}>XRD Chat</a> with the page, the stock and what you expected to see (a link to the exchange or the company&apos;s own document helps most). We check it against the source, correct the stored data where the source is right, and the next nightly run rebuilds every number that used it. Price corrections are listed under data issues, and a calculation that changes gets a new version number above.</p></div>
    </div>
  );
}
