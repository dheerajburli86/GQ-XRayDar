// Comments under a stock or a shared screen / watchlist. Everyone signed in sees a stock's comments; a shared item's are for people who can see it.
import { useCallback, useEffect, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useAccount } from "./Account.jsx";
import { Empty } from "./ui.jsx";
export function Comments({ topic, title = "Comments" }) {
  const acct = useAccount(), [rows, setRows] = useState(null), [t, setT] = useState(""), [err, setErr] = useState(null);
  const load = useCallback(() => api("GET", `/api/comments?topic=${encodeURIComponent(topic)}`).then(setRows).catch((e) => setErr(e.message)), [topic]);
  useEffect(() => { if (SERVER_ON && acct.me) { setRows(null); load(); } }, [load, acct.me]);
  if (!SERVER_ON || !acct.me) return null;
  const add = async () => { setErr(null); try { setRows(await api("POST", "/api/comments", { topic, text: t })); setT(""); } catch (e) { setErr(e.message); } };
  const del = async (id) => { try { await api("POST", `/api/comments/${id}/remove`, {}); load(); } catch (e) { setErr(e.message); } };
  return <div className="card stack" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>{title}{rows?.length ? ` (${rows.length})` : ""}</h3>
    <textarea rows={2} maxLength={2000} aria-label="Write a comment" placeholder="Write a comment. Everyone who can open this can read it." value={t} onChange={(e) => setT(e.target.value)} />
    <div><button className="btn sm primary" disabled={!t.trim()} onClick={add}>Post comment</button></div>{err && <div className="small neg">{err}</div>}
    {!rows ? <Empty>Loading…</Empty> : !rows.length ? <div className="small muted">No comments yet.</div> : rows.map((r) => <div key={r.id} className="note"><div className="small muted row between"><span><b>{r.who}</b> · {new Date(r.at).toLocaleString("en-IN")}</span>{(r.mine || acct.me.isAdmin) && <button className="btn sm ghost" onClick={() => del(r.id)}>Remove</button>}</div><div style={{ whiteSpace: "pre-wrap" }}>{r.text}</div></div>)}</div>;
}
