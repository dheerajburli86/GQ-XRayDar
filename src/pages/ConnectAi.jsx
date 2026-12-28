// Connect AI Apps: give Claude, ChatGPT, Cursor or another AI app access to XRayDar through its MCP connector
// (server/lib/mcp.mjs). The same page is where an app's request to connect is allowed or refused (#/connect?req=...).
import { useCallback, useEffect, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useAccount } from "../components/Account.jsx";
import { PageHead, Empty, Loading } from "../components/ui.jsx";
import { DataTable } from "../components/DataTable.jsx";
import { Ic } from "../components/Ic.jsx";
import { navigate } from "../lib/router.js";

const PART = { market: "Stocks and markets", indices: "Indices", deriv: "Futures and options", personal: "Your lists and portfolios", edit: "Change your lists", grir: "GRIR", portfolio: "Imports" };
const day = (t) => (t ? String(t).slice(0, 10) : "Never");
/** The server only hands out addresses it checked; this is the second lock on the door. */
const safeReturn = (u) => { try { return !["javascript:", "data:", "blob:", "file:"].includes(new URL(u).protocol); } catch { return false; } };

export default function ConnectAi({ route }) {
  const { me } = useAccount();
  if (!SERVER_ON || !me) return <><PageHead title="MCP Connector: Connect AI Apps" /><Empty>Sign in to connect an AI app.</Empty></>;
  return route.query.req ? <Ask req={route.query.req} /> : <Overview />;
}

function Ask({ req }) {
  const [q, setQ] = useState(null), [err, setErr] = useState(null), [busy, setBusy] = useState(false), [on, setOn] = useState([]), [done, setDone] = useState(false);
  useEffect(() => { let live = true; api("GET", `/api/mcp/request?req=${encodeURIComponent(req)}`).then((x) => { if (live) { setQ(x); setOn(x.scopes.map((s) => s.id).filter((s) => s !== "edit")); } }).catch((e) => live && setErr(e.message)); return () => { live = false; }; }, [req]);
  const answer = async (allow) => {
    setBusy(true); setErr(null);
    try { const { redirect } = await api("POST", "/api/mcp/decide", { req, allow, scopes: on }); if (!safeReturn(redirect)) throw new Error("The app gave a return address that is not safe."); setDone(true); window.location.assign(redirect); }
    catch (e) { setErr(e.message); setBusy(false); }
  };
  if (err && !q) return <><PageHead title="MCP Connector: Connect AI Apps" /><div className="note warn">{err}</div><button className="btn" onClick={() => navigate("connect")}>Back</button></>;
  if (!q) return <><PageHead title="MCP Connector: Connect AI Apps" /><Loading what="the request" /></>;
  return (
    <>
      <PageHead title={`Let ${q.app} Use XRayDar?`} sub="It can read what you tick. It can never buy, sell or send anything, or touch your portfolios." />
      <div className="card stack" style={{ maxWidth: 560 }}>
        <div className="small">The app calls itself <b>{q.app}</b>. After you allow it, you go back to <b>{q.returnsTo}</b>. If you did not just start this from your AI app, press Cancel.</div>
        {q.allowed ? <>
          <b>It may read</b>
          {q.scopes.filter((s) => s.id !== "edit").map((s) => <label key={s.id} className="chk" data-nohelp><input type="checkbox" checked={on.includes(s.id)} disabled={busy} onChange={(e) => setOn(e.target.checked ? [...on, s.id] : on.filter((x) => x !== s.id))} /> {s.label}</label>)}
          {q.scopes.some((s) => s.id === "edit") && <><b>It may also change (off unless you tick it)</b><label className="chk" data-nohelp><input type="checkbox" checked={on.includes("edit")} disabled={busy} onChange={(e) => setOn(e.target.checked ? [...on, "edit"] : on.filter((x) => x !== "edit"))} /> Add and remove stocks in your watchlists, and save screens, alerts and notes for you</label></>}
        </> : <div className="note warn">Connecting AI apps is open to in-house members only for now.</div>}
        {err && <div className="note warn">{err}</div>}
        {done ? <div className="note">Done. If your app did not come back by itself, switch to it now. You can close this tab.</div>
          : <div className="row" style={{ gap: 8 }}>{q.allowed && <button className="btn primary" disabled={busy || !on.length} onClick={() => answer(true)}>Allow</button>}<button className="btn" disabled={busy} onClick={() => answer(false)}>Cancel</button></div>}
      </div>
    </>
  );
}

function Copy({ text, label = "Copy" }) {
  const [ok, setOk] = useState(false);
  return <button className="btn sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* the person can select it */ } }}><Ic n={ok ? "check" : "copy"} /> {ok ? "Copied" : label}</button>;
}

function Overview() {
  const [info, setInfo] = useState(null), [keys, setKeys] = useState([]), [err, setErr] = useState(null), [made, setMade] = useState(null), [busy, setBusy] = useState(false), [edit, setEdit] = useState(false);
  const load = useCallback(async () => {
    try { const i = await api("GET", "/api/mcp/info"); setInfo(i); if (i.allowed) setKeys((await api("GET", "/api/tokens")).tokens.filter((t) => !t.revoked_at)); setErr(null); }
    catch (e) { setErr(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (fn) => { setBusy(true); try { await fn(); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  if (!info) return <><PageHead title="MCP Connector: Connect AI Apps" />{err ? <div className="note warn">{err}</div> : <Loading what="the connector" />}</>;
  return (
    <>
      <PageHead title="MCP Connector: Connect AI Apps" sub="XRayDar's MCP server. Plug Claude, ChatGPT, Cursor or another AI app into XRayDar, and it answers about any stock with XRayDar's own numbers. It changes your lists only if you allow that." />
      <div className="card stack">
        <h3>What Is MCP?</h3>
        <div className="small">MCP (Model Context Protocol) is the standard plug that lets an AI app read data from another tool. XRayDar runs an MCP server. Once you connect it, your AI app can look up XRayDar's stocks, indices, F&amp;O, mutual funds, filings and news by itself, and answer with XRayDar's own numbers instead of guessing. It reads. If you also tick the change permission, it can edit your watchlists and save screens, alerts and notes when you ask. It never buys, sells or touches a portfolio, and you can disconnect it here at any time.</div>
        <div className="small"><b>Three steps:</b> 1. Copy the MCP server address below. 2. Add it in your AI app as a new connector. 3. Press Connect, then Allow here.</div>
        <div className="small"><b>Then try asking:</b> "What is the put-call ratio on Nifty, and is implied volatility high or low?" · "Which India flexi-cap mutual funds cost the least?" · "What are the latest business headlines?"</div>
      </div>
      <div className="stack" style={{ gap: 18 }}>
      {!info.allowed && <div className="note warn">Connecting AI apps is open to in-house members only for now.</div>}
      {err && <div className="note warn">{err}</div>}
      <div className="card stack">
        <h3>MCP Server Address</h3>
        <div className="row wrap" style={{ gap: 8 }}><code className="mono" style={{ fontSize: "calc(15px * var(--fs, 1))", wordBreak: "break-all" }}>{info.address}</code><Copy text={info.address} /></div>
        <div className="grid g3">
          <div><b>Claude</b><ol className="small" style={{ paddingLeft: 18, margin: "6px 0 0" }}><li>Open Customize, then Connectors.</li><li>Press Add, choose a custom connector and paste the address. On a Team plan, an Owner adds it first.</li><li>Press Connect, then Allow here.</li></ol></div>
          <div><b>ChatGPT</b><ol className="small" style={{ paddingLeft: 18, margin: "6px 0 0" }}><li>On the web, turn on Developer mode in Settings.</li><li>Open Plugins, press +, add a custom MCP server with this address and choose OAuth.</li><li>Press Connect, then Allow here.</li></ol></div>
          <div><b>Cursor, Claude Code and others</b><ol className="small" style={{ paddingLeft: 18, margin: "6px 0 0" }}><li>Add an MCP server of type HTTP with this address.</li><li>Sign in when the app asks, or use a key from below.</li></ol></div>
        </div>
      </div>
      {info.allowed && <>
        {!keys.length ? <div className="card"><h3>Apps and Keys You Connected</h3><div className="muted small">Nothing is connected yet.</div></div> : <DataTable title="Apps and Keys You Connected" tableId="ai-apps" exportName="ai_apps" rows={keys} rowKey={(t) => t.id} columns={[
          { key: "name", label: "Name", value: (t) => t.name }, { key: "scopes", label: "May use", value: (t) => t.scopes.map((x) => PART[x] || x).join(", ") },
          { key: "created", label: "Since", value: (t) => day(t.created_at) }, { key: "last", label: "Last used", value: (t) => day(t.last_used_at) }, { key: "uses", label: "Calls", num: true, value: (t) => t.uses },
          { key: "x", label: "", export: false, value: () => "", render: (t) => <button className="btn sm" disabled={busy} onClick={() => { if (confirm(`Disconnect ${t.name}? It stops reading XRayDar at once.`)) run(() => api("DELETE", `/api/tokens/${t.id}`)); }}>Disconnect</button> }]} />}
        <div className="card stack">
          <h3>MCP Key for Apps That Cannot Sign In</h3>
          <div className="small muted">Treat it like a password. It is shown once.</div>
          <label className="chk" data-nohelp><input type="checkbox" checked={edit} disabled={busy} onChange={(e) => setEdit(e.target.checked)} /> It may also change my watchlists and save screens, alerts and notes</label>
          <div><button className="btn" disabled={busy} onClick={() => run(async () => setMade(await api("POST", "/api/tokens", { name: "AI app key", scopes: ["market", "indices", "deriv", "personal", ...(edit ? ["edit"] : [])], ratePerMin: 120 })))}>Make a Key</button></div>
          {made && <div className="note stack"><div className="row wrap" style={{ gap: 8 }}><code className="mono" style={{ wordBreak: "break-all" }}>{made.token}</code><Copy text={made.token} /></div>
            <div className="small">For Claude Code, run this in a terminal:</div>
            <div className="row wrap" style={{ gap: 8 }}><code className="mono small" style={{ wordBreak: "break-all" }}>{`claude mcp add --transport http gq-xraydar ${info.address} --header "Authorization: Bearer ${made.token}"`}</code><Copy text={`claude mcp add --transport http gq-xraydar ${info.address} --header "Authorization: Bearer ${made.token}"`} /></div></div>}
        </div>
      </>}
      <div className="card stack"><h3>XRayDar in Excel and Google Sheets</h3>
        <div className="small">Put XRayDar figures straight into cells: <code>=XRAYDAR.VALUE("TCS","pe")</code>, <code>=XRAYDAR.SCREEN("rsiD","&lt;",30,"India")</code>, <code>=XRAYDAR.SERIES("^TNX")</code>. They refresh when the sheet recalculates.</div>
        <div className="small"><b>Excel on the web:</b> 1. Download the add-in file below (opening it only shows code). 2. Open a workbook at excel.cloud.microsoft, then Home, Add-ins, More Add-ins, My Add-ins, Upload My Add-in, and choose the file. 3. Press XRayDar on the Home tab, paste a key from the box above and press Save and Test. 4. Type a formula.</div>
        <div className="row wrap" style={{ gap: 8 }}><a className="btn" href="/excel/manifest.xml" download="GQ_XRayDar_Excel.xml">Download the Excel add-in</a></div>
        <div className="small muted">Google Sheets uses a small script instead; ask an admin for it. The add-in is new: if a cell shows #N/A, point at it to read the reason.</div></div>
      <DataTable title={`MCP Tools: What AI Apps Can Ask XRayDar (${info.tools.length})`} tableId="ai-tools" exportName="ai_tools" rows={info.tools} rowKey={(t) => t.name} pageSize={50} columns={[
        { key: "title", label: "Tool", value: (t) => t.title }, { key: "d", label: "What it does", w: 640, value: (t) => t.description, render: (t) => <span style={{ whiteSpace: "normal" }}>{t.description}</span> }, { key: "scope", label: "Part", value: (t) => PART[t.scope] || t.scope }]} />
      </div>
    </>
  );
}
