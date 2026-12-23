// GRIR (Graphical Representation of IMB Runs): one finished, annotated GRIR page per stock in one step. The server renders
// the four charts (Weekly annotated; Monthly, Quarterly and Yearly or Half-yearly clean), works out TORD* and the returns
// from the stored prices, and packs a 1-page sheet per company (PDF) or the PNGs (ZIP). Spec: GRIR Automation, 13 Dec 2026.
import { useState } from "react";
import { useData } from "../data/store.jsx";
import { InstrumentPicker } from "../components/pickers.jsx";
import { PageHead, Tabs, Empty, Kpi } from "../components/ui.jsx";
import { SERVER_ON, api, postDownload, postLong } from "../lib/server.js";
import { templateCsv } from "../../engine/grirIngest.js";
import { downloadBlob } from "../lib/exporters.js";
import { localToday } from "../lib/today.js";

const SAMPLE = {
  output: "pdf", preset: "GRIR", as_of: "2026-12-08",
  stocks: [{
    isin: "INE591G01025", nse_symbol: "COFORGE", company_name: "Coforge", basis: "consolidated",
    the_ipt: {
      quarter: "Q4 FY26", period: "Jan-Mar 2026", filed_at: "2026-05-05T16:16:00+05:30", ipt_price: 1168.80, ipt_price_date: "2026-05-05", grade: 5,
      sales_yoy_pct: 31, ebitda_yoy_pct: 66, pat_yoy_pct: 117, ebitda_margin_pct: [19.7, 15.5], pat_margin_pct: [15.0, 9.0],
      rbp_weak: { price: 1280.40, date: "2026-05-06" }, rbp_strong: { price: 1422.80, date: "2026-05-26", psc_session: 15, lead_pts: 12.1 },
      status: "Passed-seasoned", test_stars: { sales_yoy: 1.5, qoq: 0.5, ebitda_m: 1, pat_m: 0.5, pat_gt_sales: 0.5, ipots: 1 },
    },
    ipots: [{ quarter: "Q1 FY27", filed: "2026-07-28", sales_yoy_pct: 49.9, stars: 1 }, { quarter: "Q2 FY27", filed: "2026-10-23", sales_yoy_pct: 54.8, stars: 1 }],
    pfrf: { score: 88.62, stars: 4, basis: "consolidated" },
    latest_close: { price: 2268.50, date: "2026-12-08" },
    qfr: [
      { period: "H2 FY26", sales: 8638.50, ebitda: 1606.70, ebitda_margin_pct: 18.60, pat: 962.90, pat_margin_pct: 11.15 },
      { period: "H1 FY27", sales: 11698.50, ebitda: 2281.20, ebitda_margin_pct: 19.50, pat: 1136.60, pat_margin_pct: 9.72 },
    ],
    company_description: null,
  }],
};
const TF_NAME = { W: "Weekly (annotated)", M: "Monthly", Q: "Quarterly", Y: "Yearly", HY: "Half-yearly" };
const n2 = (v) => (v == null ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 }));

function Builder() {
  const [text, setText] = usePayload();
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [layout, setLayout] = useState("rsc");
  const [res, setRes] = useState(null);
  const d = useData();
  const [pick, setPick] = useState(null);
  const [adding, setAdding] = useState(false);
  // ---- document receiver: upload sheets / PDFs, the server reads them (no external LLM) and returns payload entries plus a read-out
  const [files, setFiles] = useState([]);
  const [paste, setPaste] = useState("");
  const [docs, setDocs] = useState(null);
  const [upBusy, setUpBusy] = useState(null);
  const toB64 = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error(`could not read ${f.name}`)); r.readAsDataURL(f); });
  const readDocs = async () => {
    setUpBusy("read"); setErr(null); setDocs(null);
    try {
      const out = []; for (const f of files) out.push({ name: f.name, type: f.type, data: await toB64(f) });
      setDocs(await postLong("/api/grir/ingest", { files: out, text: paste }));
    } catch (e) { setErr(e.message); }
    setUpBusy(null);
  };
  const readyStocks = () => (docs?.stocks || []).filter((_, i) => docs.report[i]?.ok && docs.report[i]?.xraydar?.found);
  const addDocsToPayload = () => {
    const p = read() || { output: "pdf", preset: "GRIR", stocks: [] };
    const key = (x) => x.isin || x.nse_symbol || x.bse_code;
    const incoming = docs.stocks, drop = new Set(incoming.map(key));
    setText(JSON.stringify({ ...p, stocks: [...(p.stocks || []).filter((x) => !drop.has(key(x))), ...incoming] }, null, 2));
  };
  const makeFromDocs = async (output) => {
    const ready = readyStocks(); if (!ready.length) { setErr("No company is ready: see the read-out above for what is missing."); return; }
    setUpBusy(output); setErr(null);
    try { await postDownload("/api/grir/export", { output, preset: "GRIR", layout, stocks: ready }, `GRIR.${output}`); } catch (e) { setErr(e.message); }
    setUpBusy(null);
  };
  const read = () => { try { const p = JSON.parse(text); return Array.isArray(p.stocks) ? p : { ...p, stocks: [] }; } catch { return null; } };
  // Add a company from the stored universe: ISIN, symbol, name and the latest stored close are filled in; the IMB numbers
  // (THE IPT block, IPOTS, PFRF) are left blank for the analyst, because XRayDar does not hold them.
  const addCompany = async (ref) => {
    const p = read(); if (!p) { setErr("The payload is not valid JSON: fix it or press Start fresh first."); return; }
    const sec = d.secById.get(ref.id); if (!sec) return;
    setAdding(true); setErr(null);
    let last = null;
    try { const b = await d.api.bars(sec.id); const n = b?.close?.length || 0; if (n) last = { price: +b.close[n - 1], date: String(b.time[n - 1]).slice(0, 10) }; } catch { /* the bars are optional here */ }
    const entry = {
      isin: sec.isin || "", nse_symbol: String(sec.symbol || "").replace(/\.(NS|BO)$/, ""), company_name: sec.name || sec.symbol, basis: "consolidated",
      the_ipt: { quarter: "", period: "", filed_at: "", ipt_price: null, ipt_price_date: "", grade: null, status: "" },
      ipots: [], pfrf: { score: null, stars: null, basis: "consolidated" }, latest_close: last, company_description: null,
    };
    const stocks = (p.stocks || []).filter((x) => x.isin !== entry.isin || x.nse_symbol !== entry.nse_symbol);
    setText(JSON.stringify({ ...p, stocks: [...stocks, entry] }, null, 2));
    setPick(null); setAdding(false);
  };
  const parse = () => { try { const p = JSON.parse(text); setErr(null); return p; } catch (e) { setErr(`The payload is not valid JSON: ${e.message}`); return null; } };
  const run = async (output) => {
    const p = parse(); if (!p) return;
    setBusy(output); setErr(null);
    try {
      if (output === "json") setRes(await postLong("/api/grir/export", { layout, ...p, output: "json" }));
      else await postDownload("/api/grir/export", { layout, ...p, output }, `GRIR.${output}`);
    } catch (e) { setErr(e.message); }
    setBusy(null);
  };
  const count = (() => { try { const p = JSON.parse(text); return (p.stocks || []).length; } catch { return null; } })();
  return (
    <div className="stack">
      <div className="card">
        <h3>Upload Your Documents</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Upload the IMB buy-list sheet (Excel or CSV), a PDF, or a JSON file. XRayDar reads it itself with fixed rules, no outside AI, and shows exactly
          what it found and what is missing for each company before anything is drawn. A sheet needs one row per company with a heading row
          (ISIN or symbol, THE IPT quarter, THE IPT price or date; IPT grade, RBP, IPOTS and PFRF are read when present). Several files can be sent together:
          the same company in two files is merged. PDFs must have selectable text (not a scan).
        </p>
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input type="file" multiple accept=".xlsx,.csv,.pdf,.json,.txt,.tsv" onChange={(e) => { setFiles([...e.target.files]); setDocs(null); }} />
          <button className="btn primary" disabled={!SERVER_ON || !!upBusy || (!files.length && !paste.trim())} onClick={readDocs}>{upBusy === "read" ? "Reading…" : "Read the documents"}</button>
          <button className="btn ghost" onClick={() => downloadBlob(new Blob([templateCsv()], { type: "text/csv" }), "GRIR_template.csv")} title="A CSV with the headings XRayDar reads and one worked example (Coforge)">Download the template (CSV)</button>
        </div>
        <details style={{ marginTop: 6 }}><summary className="small muted">Or paste text (label: value lines, one block per company)</summary>
          <textarea className="input" spellCheck={false} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"Coforge\nISIN: INE591G01025\nIPT Quarter: Q4 FY26\nIPT Price: 1168.80\nIPT Date: 05-May-2026\nPFRF Score: 88.62"} style={{ width: "100%", minHeight: 110, fontFamily: "var(--mono, monospace)", fontSize: 12, marginTop: 4 }} />
        </details>
        {docs && (
          <div style={{ marginTop: 10 }}>
            {docs.files.map((f, i) => <div key={i} className="small" style={{ color: f.error ? "var(--neg)" : undefined }}>{f.error ? `✗ ${f.name}: ${f.error}` : `✓ ${f.name}: read as ${f.read}, ${f.companies} compan${f.companies === 1 ? "y" : "ies"}`}</div>)}
            {docs.stocks.length > 0 && (
              <div style={{ overflowX: "auto", marginTop: 6 }}>
                <table className="tbl compact"><thead><tr><th>Company</th><th>In XRayDar</th><th>THE IPT</th><th className="num">IPT price</th><th className="num">Grade</th><th className="num">PFRF</th><th className="num">IPOTS</th><th>Ready?</th><th>Found</th></tr></thead><tbody>
                  {docs.stocks.map((st, i) => { const r = docs.report[i]; const ok = r.ok && r.xraydar?.found; return (
                    <tr key={i}>
                      <td><b>{r.symbol}</b>{r.name ? <span className="muted small"> · {r.name}</span> : null}</td>
                      <td>{r.xraydar?.found ? <span title={r.xraydar.lastClose ? `latest stored close ${r.xraydar.lastClose.price} on ${r.xraydar.lastClose.date}` : ""}>✓ {r.xraydar.symbol}</span> : <span style={{ color: "var(--neg)" }}>not found</span>}</td>
                      <td>{st.the_ipt?.quarter || "—"}</td><td className="num">{st.the_ipt?.ipt_price != null ? n2(st.the_ipt.ipt_price) : "—"}</td><td className="num">{st.the_ipt?.grade ?? "—"}</td>
                      <td className="num">{st.pfrf?.score != null ? n2(st.pfrf.score) : st.pfrf?.stars ?? "—"}</td><td className="num">{st.ipots?.length || 0}</td>
                      <td>{ok ? <span style={{ color: "var(--pos, #16a34a)" }}>✓ ready</span> : <span style={{ color: "var(--neg)" }} title={[...r.missing, ...(r.xraydar?.found ? [] : ["isin / symbol not found in XRayDar"])].join("; ")}>✗ {[...r.missing, ...(r.xraydar?.found ? [] : ["not in XRayDar"])].join("; ")}</span>}</td>
                      <td className="muted small">{r.found.join(", ")}{r.notes.length ? ` · ${r.notes.join(" · ")}` : ""}</td>
                    </tr>); })}
                </tbody></table>
              </div>
            )}
            {docs.unknown?.length > 0 && <div className="small muted" style={{ marginTop: 6 }}>Not recognised, so left out: {docs.unknown.join(", ")}. Rename the heading to one of the template headings if it matters.</div>}
            {docs.stocks.length > 0 && <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          <label className="small" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>Sheet layout
            <select className="input" value={layout} onChange={(e) => setLayout(e.target.value)}>
              <option value="rsc">Tight + RSC Weekly / Monthly</option>
              <option value="tight">Tight (no dead space)</option>
              <option value="classic">Classic</option>
            </select>
          </label>
              <button className="btn primary" disabled={!!upBusy || !readyStocks().length} onClick={() => makeFromDocs("pdf")}>{upBusy === "pdf" ? "Building PDF…" : `Make GRIR PDF (${readyStocks().length} ready)`}</button>
              <button className="btn" disabled={!!upBusy || !readyStocks().length} onClick={() => makeFromDocs("zip")}>{upBusy === "zip" ? "Building ZIP…" : "Download ZIP (PNG charts)"}</button>
              <button className="btn ghost" onClick={addDocsToPayload} title="Copy these companies into the payload box below, to edit them or preview">Add to the payload below</button>
            </div>}
          </div>
        )}
      </div>
      <div className="card">
        <h3>GRIR Payload</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          One entry per company in <code>stocks</code> (up to 50): THE IPT, IPOTS, PFRF and the consolidated QFR rows. XRayDar draws the
          charts from its own price history, picks Yearly or Half-yearly by the drop test, and works out TORD* and the returns itself.
          Leave <code>qfr</code> out to have it assembled from the connected fundamentals source (CMIE today, marked SA).
        </p>
        <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: "wrap", alignItems: "center" }}>
          <strong className="small">Add a company</strong>
          <InstrumentPicker secOnly value={pick} onChange={addCompany} placeholder="Search a stock to add…" width={280} />
          {adding && <span className="small muted">Adding…</span>}
          <button className="btn ghost" onClick={() => setText(JSON.stringify({ output: "pdf", preset: "GRIR", as_of: localToday(), stocks: [] }, null, 2))}>Start fresh (empty list)</button>
        </div>
        <p className="small muted" style={{ margin: "0 0 8px" }}>
          Picking a company fills its ISIN, symbol, name and latest stored close. Then type its THE IPT block, IPOTS and PFRF numbers in the box below
          (an empty THE IPT shows as an error for that company until it is filled).
        </p>
        <textarea className="input" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%", minHeight: 300, fontFamily: "var(--mono, monospace)", fontSize: 12 }} />
        <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          <label className="small" style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>Sheet layout
            <select className="input" value={layout} onChange={(e) => setLayout(e.target.value)}>
              <option value="rsc">Tight + RSC Weekly / Monthly</option>
              <option value="tight">Tight (no dead space)</option>
              <option value="classic">Classic</option>
            </select>
          </label>
          <button className="btn primary" disabled={!!busy || !SERVER_ON} onClick={() => run("json")}>{busy === "json" ? "Rendering…" : "Preview"}</button>
          <button className="btn" disabled={!!busy || !SERVER_ON} onClick={() => run("pdf")}>{busy === "pdf" ? "Building PDF…" : "Download PDF (1-page sheets)"}</button>
          <button className="btn" disabled={!!busy || !SERVER_ON} onClick={() => run("zip")}>{busy === "zip" ? "Building ZIP…" : "Download ZIP (PNG charts)"}</button>
          <button className="btn ghost" onClick={() => setText(JSON.stringify(SAMPLE, null, 2))}>Load the Coforge example</button>
          <span className="small muted">{count != null ? `${count} compan${count === 1 ? "y" : "ies"}` : ""}</span>
        </div>
        {!SERVER_ON && <div className="note small" style={{ marginTop: 8 }}>The GRIR renderer runs on the XRayDar server, which this build is not connected to.</div>}
        {err && <div className="note small" style={{ marginTop: 8, color: "var(--neg)" }}>{err}</div>}
      </div>
      {res?.results?.map((r, i) => {
        const im = res.images.find((x) => x.symbol === r.symbol);
        return (
          <div className="card" key={`${r.symbol}-${i}`}>
            <h3>{r.company_name || r.nse_symbol || r.isin} {r.symbol ? `· ${r.symbol}` : ""}</h3>
            {r.error ? <div className="note small" style={{ color: "var(--neg)" }}>Not rendered: {r.error}</div> : (
              <>
                <div className="kpis">
                  <Kpi label="TORD* Grade" value={r.tord ? `${"★".repeat(r.tord.stars)}${"☆".repeat(5 - r.tord.stars)} ${r.tord.stars}/5` : "—"} sub={r.tord ? `${r.tord.achieved_30_pct}% of the 30% CAGR target ₹${n2(r.tord.target_30)}` : ""} />
                  <Kpi label="Return Since THE IPT" value={r.return_since_ipt ? `${r.return_since_ipt.multiple}× (${r.return_since_ipt.pct >= 0 ? "+" : ""}${r.return_since_ipt.pct}%)` : "—"} sub={r.return_since_ipt ? `${r.return_since_ipt.days} days` : ""} />
                  <Kpi label="Return Since RBP Strong" value={r.return_since_rbp_strong_pct != null ? `${r.return_since_rbp_strong_pct >= 0 ? "+" : ""}${r.return_since_rbp_strong_pct}%` : "—"} />
                  <Kpi label="Charts (Drop Test)" value={r.charts.join(" · ")} sub={`Y: ${r.drop_test.Y.bars_to_ipt} bars to THE IPT, ${r.drop_test.Y.yellow_lines} yellow lines${r.drop_test.Y.keep ? " → kept" : " → HY used"}`} />
                  <Kpi label="PFRF Grade" value={r.pfrf_stars ? `${"★".repeat(r.pfrf_stars)}${"☆".repeat(5 - r.pfrf_stars)} ${r.pfrf_stars}/5` : "—"} />
                </div>
                {r.warnings?.length > 0 && <ul className="small muted" style={{ marginTop: 6 }}>{r.warnings.map((w, k) => <li key={k}>{w}</li>)}</ul>}
                {im && <div className="grir-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(420px, 1fr))", gap: 10, marginTop: 10 }}>
                  {r.charts.map((tf) => (
                    <figure key={tf} style={{ margin: 0 }}>
                      <figcaption className="small muted" style={{ marginBottom: 4 }}>{TF_NAME[tf]}</figcaption>
                      <a href={im.charts[tf]} download={`${r.symbol}_${tf}.png`} title="Download this chart at original size (818 px wide)"><img src={im.charts[tf]} alt={`${r.symbol} ${tf}`} style={{ width: "100%", height: "auto", display: "block", border: "1px solid var(--line)" }} /></a>
                    </figure>
                  ))}
                </div>}
              </>
            )}
          </div>
        );
      })}
      <p className="legend-note">
        Rules applied: two panels (price averages and RSI 14 averages), Averages Only, full history, charts at original size (818 px wide).
        Yearly is kept only when at least 15 yearly candles reach THE IPT candle and at least 3 yellow averages (EMA 3-15) are formed there; otherwise
        Half-yearly is used. Boxes are drawn on the Weekly chart only. * TORD* is graded on the 30% CAGR 5-year target (3.71293 × the IPT price):
        under 20% achieved = 5★, 20-30% = 4★, 30-40% = 3★, 40-50% = 2★, 50% or more = 1★. PFRF stars: 90+ = 5★, 85-90 = 4★, 80-85 = 3★, 75-80 = 2★, below 75 = 1★.
      </p>
    </div>
  );
}

let memo = null;
function usePayload() {
  const [t, setT] = useState(() => memo || JSON.stringify(SAMPLE, null, 2));
  return [t, (v) => { memo = v; setT(v); }];
}

function Descriptions() {
  const [q, setQ] = useState("");
  const [unv, setUnv] = useState(false);
  const [rows, setRows] = useState(null);
  const [bulk, setBulk] = useState("");
  const [msg, setMsg] = useState(null);
  const load = async () => { try { setRows(await api("GET", `/api/company-descriptions?q=${encodeURIComponent(q)}&unverified=${unv ? 1 : 0}`)); setMsg(null); } catch (e) { setMsg(e.message); } };
  const parseBulk = () => {
    const s = bulk.trim(); if (!s) return null;
    if (s.startsWith("[") || s.startsWith("{")) return JSON.parse(s);
    // CSV / TSV with a header row: isin, nse_symbol, bse_code, description_text, source, verified_by
    const lines = s.split(/\r?\n/).filter(Boolean), sep = lines[0].includes("\t") ? "\t" : ",";
    const split = (l) => { const out = []; let cur = "", qd = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (c === '"') { if (qd && l[i + 1] === '"') { cur += '"'; i++; } else qd = !qd; } else if (c === sep && !qd) { out.push(cur); cur = ""; } else cur += c; } out.push(cur); return out.map((x) => x.trim()); };
    const head = split(lines[0]).map((h) => h.toLowerCase());
    return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
  };
  const save = async () => {
    try { const rowsIn = parseBulk(); if (!rowsIn) return; const r = await api("POST", "/api/company-descriptions/bulk", Array.isArray(rowsIn) ? rowsIn : rowsIn.rows || [rowsIn]); setMsg(`Saved ${r.upserted}; rejected ${r.rejected}${r.rejected ? ` (${r.rejectedIsins.join(", ")})` : ""}.`); load(); }
    catch (e) { setMsg(e.message); }
  };
  const verify = async (r) => { try { await api("POST", "/api/company-descriptions/bulk", [{ ...r, verified_by: undefined }]); load(); } catch (e) { setMsg(e.message); } };
  return (
    <div className="stack">
      <div className="card">
        <h3>Bulk Upload</h3>
        <p className="small muted" style={{ marginTop: 0 }}>Paste JSON (<code>[{"{"}"isin", "nse_symbol", "bse_code", "description_text", "source", "verified_by"{"}"}]</code>) or a CSV / tab-separated table with those column names. One crisp paragraph per company, about 50-80 words. Rows are matched by ISIN and replace the stored text.</p>
        <textarea className="input" value={bulk} onChange={(e) => setBulk(e.target.value)} style={{ width: "100%", minHeight: 140, fontFamily: "var(--mono, monospace)", fontSize: 12 }} placeholder="isin,nse_symbol,description_text,source,verified_by" />
        <div className="row" style={{ gap: 8, marginTop: 8 }}><button className="btn primary" disabled={!SERVER_ON || !bulk.trim()} onClick={save}>Save Descriptions</button>{msg && <span className="small muted">{msg}</span>}</div>
      </div>
      <div className="card">
        <h3>Stored Descriptions</h3>
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <input className="input sm" placeholder="ISIN, symbol or text…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load()} />
          <label className="chk"><input type="checkbox" checked={unv} onChange={(e) => setUnv(e.target.checked)} /> Unverified only</label>
          <button className="btn sm" disabled={!SERVER_ON} onClick={load}>Search</button>
        </div>
        {!rows ? <Empty>Search to list stored descriptions. A company without one gets an unverified draft the first time a GRIR page is made for it.</Empty> : rows.length === 0 ? <Empty>No descriptions match.</Empty> : (
          <table className="tbl" style={{ marginTop: 8 }}>
            <thead><tr><th>ISIN</th><th>Symbol</th><th>Description</th><th>Source</th><th>Verified By</th><th></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.isin}><td>{r.isin}</td><td>{r.nse_symbol || r.bse_code || "—"}</td><td style={{ maxWidth: 520, whiteSpace: "normal" }}>{r.description_text}</td><td className="small">{r.source}</td>
                <td>{r.verified_by || <span style={{ color: "var(--warn, #d97706)" }}>Unverified</span>}</td>
                <td>{!r.verified_by && <button className="btn sm" onClick={() => verify(r)} title="Mark as audited (your name is recorded)">Mark Verified</button>}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

export default function Grir() {
  const [tab, setTab] = useState("build");
  return (
    <div className="page">
      <PageHead title="GRIR (IMB Runs)" sub="One finished, annotated GRIR page per stock in one step: four timeframe charts, the TORD* / IPT / Return / IPOTS / PFRF boxes, the QFR table and the company description." />
      <Tabs tabs={[{ value: "build", label: "Build GRIR Pages" }, { value: "desc", label: "Company Descriptions" }]} value={tab} onChange={setTab} />
      {tab === "build" ? <Builder /> : <Descriptions />}
    </div>
  );
}
