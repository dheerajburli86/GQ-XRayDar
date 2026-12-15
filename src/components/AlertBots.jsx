// The two alert bots (XRD Watchlist Alerts, XRD Portfolio Alerts): link each one to your Telegram, or to a channel of
// your own. server/lib/alertBots.mjs does the sending; until a bot is linked its alerts go to your GQ Telegram chat.
import { useEffect, useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";

export function AlertBotsPanel({ only = null }) {
  const [st, setSt] = useState(null), [err, setErr] = useState(""), [ch, setCh] = useState({}), [busy, setBusy] = useState("");
  const load = () => api("GET", "/api/alert-bots").then(setSt).catch((e) => setErr(e.message));
  useEffect(() => { if (SERVER_ON) load(); }, []);
  useEffect(() => { const f = () => load(); window.addEventListener("focus", f); return () => window.removeEventListener("focus", f); }, []);
  if (!SERVER_ON) return null;
  if (err) return <div className="note">Telegram alert bots: {err}</div>;
  if (!st) return null;
  const run = async (k, fn) => { setBusy(k); try { await fn(); await load(); } catch (e) { alert(e.message); } finally { setBusy(""); } };
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <b>Telegram alert bots</b>
      {Object.entries(st).filter(([k]) => !only || k === only).map(([k, b]) => (
        <div key={k} className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <span style={{ minWidth: 190 }}><b>{b.title}</b> <span className="small muted">@{b.username}</span></span>
          {!b.enabled ? <span className="small muted">not switched on on the server</span> : b.linked ? (
            <>
              <span className="small pos">✓ sending to {b.chat}</span>
              <button className="btn sm" disabled={busy === k} onClick={() => run(k, () => api("POST", `/api/alert-bots/${k}/test`))}>Send test</button>
              <button className="btn sm ghost" disabled={busy === k} onClick={() => run(k, () => api("DELETE", `/api/alert-bots/${k}`))}>Unlink</button>
            </>
          ) : (
            <>
              <button className="btn sm primary" disabled={busy === k} onClick={() => run(k, async () => { const r = await api("POST", `/api/alert-bots/${k}/code`); window.open(r.deepLink, "_blank", "noopener"); })}>Link to my Telegram</button>
              <span className="small muted">or a channel:</span>
              <input className="input" placeholder="@yourchannel" value={ch[k] || ""} onChange={(e) => setCh((x) => ({ ...x, [k]: e.target.value }))} style={{ width: 150 }} />
              <button className="btn sm" disabled={!ch[k] || busy === k} onClick={() => run(k, () => api("POST", `/api/alert-bots/${k}/channel`, { channel: ch[k] }))}>Connect channel</button>
            </>
          )}
        </div>
      ))}
      <div className="small muted">Link opens the bot in Telegram: press Start and it is linked. For a channel, first add the bot to your channel as an admin, then type the channel’s @name here. Until a bot is linked, its alerts arrive in your GQ Telegram chat.</div>
    </div>
  );
}
