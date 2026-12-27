// AI Research Report (owner, 2026-12-11; Research menu). One company, written in the usual equity-research layout:
// snapshot, business, results, valuation, technical picture, catalysts, risks, what to watch. The GQ Agent drafts it
// from XRayDar's own stored numbers (sent with the request, so every figure in the report can be checked against the
// "Data used" table) plus its own tools and the web. Never a buy / sell / hold call. Without the agent, a report built
// only from the stored numbers is shown instead, labelled as such. Reports are kept per account (doc research.reports).
import { useMemo, useRef, useState } from "react";
import { useData } from "../data/store.jsx";
import { useAccount } from "../components/Account.jsx";
import { PageHead } from "../components/ui.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { Rich } from "../components/AgentPanel.jsx";
import { usePersistent, uid } from "../lib/storage.js";
import { api } from "../lib/server.js";
import { href } from "../lib/router.js";
import { FIELD, fieldValue } from "../../engine/fields.js";
import { fmtCapOf } from "../../engine/format.js";
import { downloadPage } from "../lib/pagePicture.js";
import { Ic } from "../components/Ic.jsx";
import { Reading, ReportView } from "../components/Sourced.jsx";

const SECTIONS = [
  ["snapshot", "Company snapshot", "who the company is, what it sells, where it sits (sector, industry, size)"],
  ["thesis", "Key points", "three to five plain bullet points a reader should take away, each tied to a figure"],
  ["business", "Business and moat", "how it makes money, main segments, customers, competitive position"],
  ["results", "Financial performance", "revenue, profit and margin trend over recent years and quarters, cash flow, debt"],
  ["valuation", "Valuation", "P/E and other multiples against its own history and its peers, stated as facts, no target price"],
  ["technical", "Technical picture", "trend, moving averages, RSI, technical rating and relative strength against its market"],
  ["peers", "Peer comparison", "a small table of three to six peers with size, growth, margins and valuation"],
  ["catalysts", "Recent news and catalysts", "dated recent events, results, orders, management commentary"],
  ["risks", "Risks", "business, financial, regulatory and market risks, specific to this company"],
  ["watch", "What to watch", "the next results date, figures and levels that would change the picture"],
];
const PACK = ["close", "ret1D", "ret1M", "ret3M", "ret6M", "ret12M", "retYTD", "pe", "roe", "grossMargin", "operatingMargin", "netMargin", "debtToEquity", "fcfMargin", "epsGrowthYoY",
  "rsiD", "rsiW", "mmaW", "ratingD", "ratingW", "ratingM", "stage", "scoreTech", "scoreFund", "scoreCombined"];

function dataPack(d, sec) {
  const row = d.rowById.get(sec.id);
  const out = [["Name", sec.name], ["Symbol", sec.symbol], ["Country", sec.country], ["Sector", sec.sector], ["Industry", sec.industryGroup], ["Sub-industry", sec.subIndustry], ["Market cap", fmtCapOf(sec)], ["Latest session", d.info?.asOf]];
  for (const k of PACK) {
    const f = FIELD[k]; if (!f || !row) continue;
    const v = fieldValue(k, row); if (v == null || v === "") continue;
    out.push([f.label || k, typeof v === "number" ? (f.type === "pct" ? `${v.toFixed(2)}%` : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2)) : String(v)]);
  }
  return out.filter(([, v]) => v != null && v !== "");
}

function prompt(sec, pack, picked, depth) {
  const secs = SECTIONS.filter(([k]) => picked.includes(k)).map(([, t, what], i) => `${i + 1}. ${t}: ${what}`).join("\n");
  return `Write an equity research report on ${sec.name} (${sec.symbol}, ${sec.country}) as a professional analyst would, in markdown with a "## " heading for each section, in this order:
${secs}

Rules: use XRayDar's stored numbers below first, then your own XRayDar tools (financials, peers, chart read) and dated web sources for business and news. Put the source and date next to every figure that does not come from the table below. Use tables where they help. Plain English for a reader new to finance; explain any ratio in a few words the first time. ${depth === "brief" ? "Keep it to about 500 words." : "About 1,200 to 1,800 words."} Never give a buy, sell or hold call, a target price or a prediction. End with a one-line note that this is not investment advice.

XRayDar stored data (latest session):
${pack.map(([k, v]) => `- ${k}: ${v}`).join("\n")}`.slice(0, 3900);
}

/** A report from the stored numbers only, used when the GQ Agent is not available. */
function builtIn(sec, pack, picked) {
  const g = Object.fromEntries(pack);
  const pick = (...ks) => ks.filter((k) => g[k] != null).map((k) => `| ${k} | ${g[k]} |`).join("\n");
  const parts = [`*Built from XRayDar's stored numbers only (the GQ Agent is not switched on for this account), so the business, news and risk sections are not written.*`];
  if (picked.includes("snapshot")) parts.push(`## Company snapshot\n${sec.name} (${sec.symbol}) is listed in ${sec.country}, in ${sec.sector || "—"} / ${sec.industryGroup || "—"}. Market cap: ${g["Market cap"] || "—"}.`);
  if (picked.includes("results") || picked.includes("valuation")) parts.push(`## Financial performance and valuation\n| Measure | Value |\n|---|---|\n${pick(...PACK.slice(7, 15).map((k) => FIELD[k]?.label || k))}`);
  if (picked.includes("technical")) parts.push(`## Technical picture\n| Measure | Value |\n|---|---|\n${pick(...[...PACK.slice(0, 7), ...PACK.slice(15)].map((k) => FIELD[k]?.label || k))}`);
  parts.push("*Not investment advice.*");
  return parts.join("\n\n");
}

export default function Research() {
  const d = useData();
  const acct = useAccount();
  const [reports, setReports] = usePersistent("research.reports", []);
  const [sel, setSel] = useState(null);
  const [picked, setPicked] = useState(SECTIONS.map(([k]) => k));
  const [depth, setDepth] = useState("full");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [openId, setOpenId] = useState(null);
  const ref = useRef(null);
  const sec = sel?.kind === "sec" ? d.secById.get(sel.id) : null;
  const pack = useMemo(() => (sec ? dataPack(d, sec) : []), [sec, d]);
  const access = acct.me?.agentAccess;
  const viaAgent = acct.serverOn && !!acct.me && !!(access?.enabled && access.sources?.length);
  const cur = (reports || []).find((r) => r.id === openId) || null;

  const generate = async () => {
    if (!sec || busy) return;
    setBusy(true); setErr(null);
    const started = Date.now();
    try {
      let text, source;
      if (viaAgent) {
        const r = await api("POST", "/api/agent/chat", { message: prompt(sec, pack, picked, depth), history: [], context: { page: "stock", instrumentId: sec.id, symbol: sec.symbol, name: sec.name, research: true } });
        text = r.answer || (r.blocks || []).map((b) => b.text || (b.items || []).map((x) => `- ${x}`).join("\n")).join("\n\n"); source = r.source || "gq-agent";
      } else { text = builtIn(sec, pack, picked); source = "stored data"; }
      const rep = { id: uid(), secId: sec.id, symbol: sec.symbol, name: sec.name, at: new Date().toISOString(), asOf: d.info?.asOf, source, text, pack, secs: picked, took: Math.round((Date.now() - started) / 1000) };
      setReports([rep, ...(reports || [])].slice(0, 30));
      setOpenId(rep.id);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  return (
    <div className="stack">
      <PageHead title="AI Research Report" sub="A written report on one company in the usual equity-research layout, drafted by the GQ Agent from XRayDar's numbers and dated public sources. Facts and explanation only: never a buy, sell or hold call." />
      <div className="card stack" style={{ gap: 10 }}>
        <div className="row wrap" style={{ gap: 10 }}>
          <InstrumentPicker value={sel} onChange={setSel} secOnly placeholder="Pick a company…" width={280} />
          <div className="seg">{[["brief", "Brief"], ["full", "Full report"]].map(([k, l]) => <button key={k} className={depth === k ? "on" : ""} onClick={() => setDepth(k)}>{l}</button>)}</div>
          <button className="btn primary" disabled={!sec || busy || !picked.length} onClick={generate}>{busy ? "Writing the report… (up to two minutes)" : "Generate report"}</button>
        </div>
        <div className="row wrap" style={{ gap: 6 }}>
          {SECTIONS.map(([k, t, what]) => <label key={k} className="chk small" title={what}><input type="checkbox" checked={picked.includes(k)} onChange={(e) => setPicked(e.target.checked ? [...picked, k] : picked.filter((x) => x !== k))} />{t}</label>)}
        </div>
        {!viaAgent && <div className="note">The GQ Agent is not switched on for this account, so a report from the stored numbers only will be made. An admin can switch the agent on in People &amp; Access.</div>}
        {err && <div className="note warn">Could not write the report: {err}</div>}
      </div>

      {sec && <Reading key={sec.id} kind="report" id={sec.id} title={`${sec.name}: report from its own filings`} about="Written from the company's results, reports and filings on hand. Every point opens the page it came from." view={(d) => <ReportView d={d} />} where={`Research report ${sec.symbol}`} />}

      {cur && (
        <div className="card stack research-report" ref={ref}>
          <div className="row between wrap">
            <div><h2 style={{ margin: 0 }}>{cur.name} ({cur.symbol})</h2><div className="small muted">Equity research report · written {cur.at.slice(0, 16).replace("T", " ")} · data to {cur.asOf} · by {cur.source === "stored data" ? "XRayDar stored data" : "GQ Agent"}</div></div>
            <div className="row" style={{ gap: 6 }} data-html2canvas-ignore>
              <a className="btn sm" href={href(`stock/${cur.secId}`, { view: "tf" })}>Open stock page</a>
              <button className="btn sm" onClick={() => downloadPage(ref.current, "pdf", { name: `research_${cur.symbol}`, title: `${cur.name} · equity research report`, subtitle: `GQ XRayDar · data to ${cur.asOf}` })}><Ic n="down" /> PDF</button>
              <button className="btn sm ghost" onClick={() => navigator.clipboard?.writeText(cur.text)}>Copy text</button>
            </div>
          </div>
          <div className="research-body"><Rich text={cur.text} /></div>
          <details><summary className="small">Data used (XRayDar, latest session)</summary>
            <table className="tbl small"><tbody>{(cur.pack || []).map(([k, v]) => <tr key={k}><td>{k}</td><td className="mono">{v}</td></tr>)}</tbody></table></details>
          <div className="small muted">Drafted by AI from the data above and the sources it names. Check figures against the source before relying on them. Not investment advice.</div>
        </div>)}

      <div className="card">
        <h3 className="tbl-title">Your reports</h3>
        {!(reports || []).length ? <div className="small muted">No reports yet. Pick a company and press Generate.</div> : (
          <table className="tbl"><thead><tr><th>Company</th><th>Written</th><th>Data to</th><th>By</th><th /></tr></thead><tbody>
            {reports.map((r) => <tr key={r.id} className={r.id === openId ? "sel" : ""}><td><a href="#" onClick={(e) => { e.preventDefault(); setOpenId(r.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}><b>{r.symbol}</b> {r.name}</a></td><td>{r.at.slice(0, 16).replace("T", " ")}</td><td>{r.asOf}</td><td>{r.source === "stored data" ? "Stored data" : "GQ Agent"}</td><td><button className="btn sm ghost" onClick={() => { setReports(reports.filter((x) => x.id !== r.id)); if (openId === r.id) setOpenId(null); }}>Delete</button></td></tr>)}
          </tbody></table>)}
      </div>
    </div>
  );
}
