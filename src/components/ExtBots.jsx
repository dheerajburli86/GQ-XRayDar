// Connect your own bot (a Grok bot or any program) to GQ Chat. "My bots" creates a bot and shows its token once;
// in a conversation, 🔌 adds one of your bots there. A bot then receives every message of that chat and can reply.
import { useCallback, useEffect, useState } from "react";
import { api, SERVER_URL } from "../lib/server.js";
import { Modal } from "./Share.jsx";
import { copyText } from "../lib/exporters.js";
import { Ic } from "./Ic.jsx";

const base = () => SERVER_URL;

function TokenBox({ token, secret }) {
  const [msg, setMsg] = useState("");
  const copy = async (t) => setMsg((await copyText(t)) ? "Copied." : "Could not copy.");
  return (
    <div className="note stack" style={{ gap: 6 }}>
      <b>Save this token now. It is shown only once.</b>
      <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}><code className="mono tokcode">{token}</code><button className="btn sm" onClick={() => copy(token)}>Copy</button></div>
      {secret && <div className="small">Webhook signing secret: <code className="mono">{secret}</code> <button className="btn sm ghost" onClick={() => copy(secret)}>Copy</button></div>}
      {msg && <span className="small muted">{msg}</span>}
    </div>
  );
}

export function BotApiHelp() {
  const b = base() || "https://<server>";
  return (
    <details className="bot-help">
      <summary>How a bot connects (for whoever runs the bot)</summary>
      <div className="small stack" style={{ gap: 6, marginTop: 6 }}>
        <div>Every call sends the header <code>Authorization: Bot gqb_…</code>.</div>
        <pre className="mono bot-pre">{`# what's new in every chat the bot was added to (waits up to 25 s)
GET  ${b}/api/bot/v1/updates?after=<last id>&wait=25

# reply in a chat
POST ${b}/api/bot/v1/rooms/<room id>/messages   {"text": "...", "replyTo": <message id>}

# the chats it is in, and the history of one (also what was said before it joined)
GET  ${b}/api/bot/v1/rooms
GET  ${b}/api/bot/v1/rooms/<room id>/messages?before=<id>&limit=100`}</pre>
        <div>Or give the bot a webhook address: every new message is POSTed to it as JSON, signed with <code>X-GQ-Signature: sha256=HMAC(secret, body)</code>.</div>
        <div className="muted">A bot sees only the chats it was added to. Everyone in a chat is told when a bot joins or leaves, and the chat's owner or admins can remove it.</div>
      </div>
    </details>
  );
}

export function MyBots({ onClose }) {
  const [bots, setBots] = useState(null);
  const [err, setErr] = useState(null);
  const [form, setForm] = useState({ name: "", description: "", webhookUrl: "", phone: "", discoverable: false });
  const [fresh, setFresh] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api("GET", "/api/bots").then(setBots).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const act = async (fn) => { setBusy(true); setErr(null); try { await fn(); await load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const create = () => act(async () => { const r = await api("POST", "/api/bots", form); setFresh({ id: r.bot.id, token: r.token, secret: r.webhookSecret }); setForm({ name: "", description: "", webhookUrl: "", phone: "", discoverable: false }); });
  return (
    <Modal title="My bots" onClose={onClose} width={640}>
      <div className="small muted">Connect your own bot, for example a Grok bot, so it sits in your chats, reads everything that is said and can reply. Create it here, then open a chat and press 🔌 to add it there.</div>
      {err && <div className="note warn small">{err}</div>}
      {!bots ? <div className="small muted">Loading…</div> : bots.length === 0 ? <div className="small muted">No bots yet.</div> : (
        <div className="stack" style={{ gap: 8 }}>
          {bots.map((b) => (
            <div key={b.id} className="bot-card">
              <div className="row between">
                <span className="row" style={{ gap: 8 }}><span className="wa-avatar bot" style={{ width: 32, height: 32, fontSize: 14 }}><Ic n="plug" /></span><span><b>{b.name}</b><div className="small muted">{b.description || "—"}</div></span></span>
                <span className="row" style={{ gap: 4 }}>
                  <button className="btn sm" disabled={busy} title="Make a new token; the old one stops working" onClick={() => act(async () => { const r = await api("POST", `/api/bots/${b.id}/token`); setFresh({ id: b.id, token: r.token, secret: r.webhookSecret }); })}>New token</button>
                  <button className="btn sm ghost" disabled={busy} onClick={() => confirm(`Disconnect ${b.name}? It leaves every chat at once.`) && act(() => api("DELETE", `/api/bots/${b.id}`))}>Remove</button>
                </span>
              </div>
              <div className="row wrap small" style={{ gap: 6, alignItems: "center" }}>
                <span>Phone number: <b>{b.phone || "none"}</b></span>
                <button className="btn sm ghost" disabled={busy} onClick={() => { const v = prompt("Phone number for this bot, with country code (empty to remove it):", b.phone || ""); if (v !== null) act(() => api("PATCH", `/api/bots/${b.id}`, { phone: v.trim() })); }}>{b.phone ? "Change" : "Add"}</button>
                {b.phone && <label className="chk"><input type="checkbox" checked={b.discoverable} disabled={busy} onChange={(e) => act(() => api("PATCH", `/api/bots/${b.id}`, { discoverable: e.target.checked }))} /> Anyone can find it by this number</label>}
              </div>
              <div className="small muted">Token {b.tokenHint} · {b.lastSeenAt ? `last call ${new Date(b.lastSeenAt).toLocaleString()}` : "never called yet"}{b.webhookUrl ? ` · webhook ${b.webhookUrl}` : ""}{b.lastWebhookError ? ` · last webhook error: ${b.lastWebhookError}` : ""}</div>
              <div className="small">In: {b.rooms.length ? b.rooms.map((r) => r.name || "direct message").join(", ") : <span className="muted">no chats yet</span>}</div>
              {fresh?.id === b.id && <TokenBox token={fresh.token} secret={fresh.secret} />}
            </div>))}
        </div>)}
      <div className="card stack" style={{ gap: 6 }}>
        <b>Connect a new bot</b>
        <input placeholder="Name shown in chats, e.g. Grok Research" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={40} />
        <input placeholder="What it does (optional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={300} />
        <input placeholder="Webhook https:// address (optional; leave empty if the bot polls)" value={form.webhookUrl} onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} />
        <input placeholder="Phone number of the bot, with country code (optional), e.g. +1 415 555 0100" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        {form.phone.trim() && <label className="chk small"><input type="checkbox" checked={form.discoverable} onChange={(e) => setForm({ ...form, discoverable: e.target.checked })} /> Let anyone find this bot by typing that number, and add it to a chat they manage</label>}
        <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={busy || form.name.trim().length < 2} onClick={create}>Create bot</button></div>
      </div>
      <BotApiHelp />
    </Modal>
  );
}

export function BotsInRoom({ info, onClose, onInfo }) {
  const [inRoom, setInRoom] = useState(null);
  const [mine, setMine] = useState([]);
  const [err, setErr] = useState(null);
  const [manage, setManage] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  const load = useCallback(() => Promise.all([api("GET", `/api/rooms/${info.id}/bots`), api("GET", "/api/bots")]).then(([a, b]) => { setInRoom(a); setMine(b); }).catch((e) => setErr(e.message)), [info.id]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, note) => { setErr(null); try { await fn(); await load(); if (note) onInfo(note); } catch (e) { setErr(e.message); } };
  const search = async () => { setErr(null); try { setFound((await api("GET", `/api/bots/find?q=${encodeURIComponent(q)}`)).filter((b) => !(inRoom || []).some((x) => x.id === b.id))); } catch (e) { setErr(e.message); } };
  const canAdd = info.myRole && (info.kind !== "room" || info.canManage);
  const addable = mine.filter((b) => !(inRoom || []).some((x) => x.id === b.id));
  return (
    <Modal title="Bots in this chat" onClose={onClose} width={540}>
      <div className="small muted">A bot added here receives every message in this chat from then on and can reply. Everyone sees when it joins or leaves.</div>
      {err && <div className="note warn small">{err}</div>}
      {!inRoom ? <div className="small muted">Loading…</div> : inRoom.length === 0 ? <div className="small muted">No bots in this chat.</div> : inRoom.map((b) => (
        <div key={b.id} className="row between bot-card">
          <span><b><Ic n="plug" /> {b.name}</b><div className="small muted">{b.mine ? "your bot" : `${b.owner.name}'s bot`}{b.description ? ` · ${b.description}` : ""}</div></span>
          {(b.mine || info.canManage) && <button className="btn sm ghost" onClick={() => act(() => api("DELETE", `/api/rooms/${info.id}/bots/${b.id}`), `${b.name} left the chat.`)}>Remove</button>}
        </div>))}
      {canAdd ? (addable.length ? (
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="small muted">Add one of your bots:</span>
          {addable.map((b) => <button key={b.id} className="btn sm primary" onClick={() => act(() => api("POST", `/api/rooms/${info.id}/bots`, { botId: b.id }), `${b.name} joined the chat.`)}>+ {b.name}</button>)}
        </div>) : <div className="small">You have no other bots to add. <a href="#" onClick={(e) => { e.preventDefault(); setManage(true); }}>Connect a bot</a>.</div>)
        : <div className="note small">{info.kind === "room" ? "In a room, only its owner or an admin can add a bot." : "Join this chat to add a bot."}</div>}
      {canAdd && <div className="stack" style={{ gap: 6 }}>
        <div className="small muted">Find a bot by its phone number (type the whole number; only bots whose owner allowed it show up):</div>
        <div className="row" style={{ gap: 6 }}><input placeholder="+1 415 555 0100" value={q} onChange={(e) => { setQ(e.target.value); setFound(null); }} onKeyDown={(e) => e.key === "Enter" && search()} /><button className="btn sm" onClick={search} disabled={q.trim().length < 8}>Find</button></div>
        {found && (found.length ? found.map((b) => <div key={b.id} className="row between bot-card"><span><b><Ic n="plug" /> {b.name}</b><div className="small muted">{b.mine ? "your bot" : `${b.owner}'s bot`}{b.description ? ` · ${b.description}` : ""}</div></span><button className="btn sm primary" onClick={() => act(() => api("POST", `/api/rooms/${info.id}/bots`, { botId: b.id }), `${b.name} joined the chat.`)}>+ Add</button></div>) : <div className="small muted">No bot with that number.</div>)}
      </div>}
      {manage && <MyBots onClose={() => { setManage(false); load(); }} />}
    </Modal>
  );
}
