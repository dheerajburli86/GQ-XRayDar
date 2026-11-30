// "Send to chat" for any screen (Shankar Sir: share charts and everything while on the app). Takes a picture of
// what is on screen and posts it, with a link that opens the same view, to a room, group or person.
import { useEffect, useState } from "react";
import { api, SERVER_ON, SERVER_URL, authHeaders } from "../lib/server.js";
import { useAccount } from "./Account.jsx";
import { Modal, PeoplePicker } from "./Share.jsx";
import { uploadFile } from "../lib/community.js";
import { pagePicture } from "../lib/pagePicture.js";
import { navigate } from "../lib/router.js";

// Chart pages pass their own picture and a link carrying their exact state (comparison, style, period).
export function SendChartButton({ title, getBlob, link, className = "btn sm", label = "💬 Send to chat", tip }) {
  const acct = useAccount();
  const [open, setOpen] = useState(false);
  if (!SERVER_ON || !acct.me) return null;
  return (
    <>
      <button className={className} data-html2canvas-ignore onClick={() => setOpen(true)} title={tip || "Send this chart exactly as shown (comparison, indicators, drawings) to a chat"}>{label}</button>
      {open && <SendDialog title={title} getBlob={getBlob} link={link} onClose={() => setOpen(false)} />}
    </>
  );
}

export function SendToChatButton({ title }) {
  const acct = useAccount();
  const [open, setOpen] = useState(false);
  if (!SERVER_ON || !acct.me) return null;
  return (
    <>
      <button className="btn sm" data-html2canvas-ignore onClick={() => setOpen(true)} title="Send a picture of this screen, with a link to it, to a chat">💬 Send</button>
      {open && <SendDialog title={title} onClose={() => setOpen(false)} />}
    </>
  );
}

// The picture for a send: the page's own (chart pages) or a snapshot of the content area.
async function pictureFor(getBlob, title) {
  if (getBlob) return getBlob();
  const el = document.querySelector(".content");
  if (!el) return null;
  const canvas = await pagePicture(el, { title: title || "GQ XRayDar", subtitle: new Date().toLocaleString() });
  return new Promise((r) => canvas.toBlob(r, "image/png"));
}

// Telegram: the XRayDar share bot sends the picture and an "Open in XRayDar" button to the person's own Telegram.
function TelegramSend({ title, getBlob, link: fixedLink, onClose }) {
  const acct = useAccount();
  const me = acct.me || {};
  const [note, setNote] = useState("");
  const [withPic, setWithPic] = useState(true);
  const [code, setCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [ok, setOk] = useState(false);
  if (!me.shareBot) return <div className="note warn">The Telegram share bot is not switched on for this server yet.</div>;
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const link = (typeof fixedLink === "function" ? fixedLink() : fixedLink) || window.location.hash || "#/home";
      const blob = withPic ? await pictureFor(getBlob, title) : null;
      if (blob && blob.size > 10 * 1024 * 1024) throw new Error("The picture is over 10 MB.");
      const qs = `title=${encodeURIComponent(title || "GQ XRayDar")}&note=${encodeURIComponent(note)}&link=${encodeURIComponent(link)}`;
      const r = await fetch(`${SERVER_URL}/api/telegram/share?${qs}`, { method: "POST", headers: { ...(blob ? { "content-type": blob.type || "image/png" } : {}), ...(await authHeaders()) }, body: blob || undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (r.status === 409) acct.refreshMe(); throw new Error(j.error || `HTTP ${r.status}`); }
      setOk(true);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  if (ok) return <><div className="note">Sent to your Telegram.</div><div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Close</button></div></>;
  if (!me.shareLinked) {
    return (
      <div className="stack">
        <div className="small">Link your Telegram once. Then every chart can be sent to your Telegram chat with @{me.shareBot}.</div>
        {code && <div className="note">Open <a href={code.deepLink} target="_blank" rel="noreferrer">@{code.bot}</a>, press <b>Start</b>, then come back and press Refresh.<div className="small muted">Valid for 15 minutes.</div></div>}
        <div className="row"><button className="btn primary" onClick={async () => { setMsg(null); try { const c = await api("POST", "/api/telegram/share-code"); setCode(c); window.open(c.deepLink, "_blank", "noopener"); } catch (e) { setMsg(e.message); } }}>Link Telegram</button><button className="btn" onClick={() => acct.refreshMe()}>Refresh</button></div>
        {msg && <div className="note warn">{msg}</div>}
      </div>
    );
  }
  return (
    <div className="stack">
      <div className="small muted">To your Telegram{me.shareName ? ` (${me.shareName})` : ""} · @{me.shareBot}</div>
      <textarea rows={2} placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} />
      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={withPic} onChange={(e) => setWithPic(e.target.checked)} /> Include a picture</label>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button className="btn sm ghost" onClick={async () => { if (confirm("Stop sending to Telegram?")) { await api("POST", "/api/telegram/share-unlink").catch(() => {}); acct.refreshMe(); } }}>Unlink</button>
        <button className="btn primary" onClick={send} disabled={busy}>{busy ? "Sending…" : "Send to Telegram"}</button>
      </div>
      {msg && <div className="note warn">{msg}</div>}
    </div>
  );
}

function SendDialog({ title, onClose, getBlob, link: fixedLink }) {
  const acct = useAccount();
  const [dest, setDest] = useState("chat");
  const [rooms, setRooms] = useState(null);
  const [to, setTo] = useState(null); // room id
  const [person, setPerson] = useState([]);
  const [note, setNote] = useState("");
  const [withPic, setWithPic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [done, setDone] = useState(null);
  useEffect(() => { api("GET", "/api/rooms").then(setRooms).catch((e) => setMsg(e.message)); }, []);
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      let roomId = to;
      if (!roomId && person[0]) roomId = (await api("POST", "/api/rooms/dm", { userId: person[0].id })).id;
      if (!roomId) throw new Error("Choose where to send it.");
      const link = (typeof fixedLink === "function" ? fixedLink() : fixedLink) || window.location.hash || "#/home";
      const attachments = [{ type: "link", url: link, title: title || "Open this view" }];
      if (withPic) {
        const el = getBlob ? true : document.querySelector(".content");
        if (el) {
          let blob;
          if (getBlob) blob = await getBlob();
          else { const canvas = await pagePicture(el, { title: title || "GQ XRayDar", subtitle: new Date().toLocaleString() }); blob = await new Promise((r) => canvas.toBlob(r, "image/png")); }
          if (blob && blob.size <= 10 * 1024 * 1024) {
            const up = await uploadFile(roomId, blob, `${(title || "screen").replace(/[^\w.-]+/g, "_").slice(0, 60)}.png`);
            attachments.unshift({ type: "file", fileId: up.id, name: up.name, mime: up.mime, size: up.size });
          }
        }
      }
      await api("POST", `/api/rooms/${roomId}/messages`, { body: note, attachments });
      setDone(roomId);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  if (done) {
    return (
      <Modal title="Sent" onClose={onClose}>
        <div className="note">Sent.</div>
        <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}><button className="btn" onClick={onClose}>Stay here</button><button className="btn primary" onClick={() => { onClose(); navigate(`community/${done}`); }}>Open the chat</button></div>
      </Modal>
    );
  }
  const list = (rooms || []).filter((r) => r.kind !== "board");
  const tabs = (
    <div className="row" style={{ gap: 6 }}>
      <button className={`btn sm ${dest === "chat" ? "primary" : ""}`} onClick={() => setDest("chat")}>💬 Chat</button>
      {acct.me?.shareBot && <button className={`btn sm ${dest === "telegram" ? "primary" : ""}`} onClick={() => setDest("telegram")}>✈️ Telegram</button>}
    </div>
  );
  if (dest === "telegram") {
    return <Modal title={`Send: ${title || "this screen"}`} onClose={onClose}>{tabs}<TelegramSend title={title} getBlob={getBlob} link={fixedLink} onClose={onClose} /></Modal>;
  }
  return (
    <Modal title={`Send: ${title || "this screen"}`} onClose={onClose}>
      {tabs}
      <div className="small muted">To a conversation you are in</div>
      <div className="qt-list" style={{ maxHeight: 200 }}>
        {!rooms ? <div className="small muted" style={{ padding: 8 }}>Loading…</div> : !list.length ? <div className="small muted" style={{ padding: 8 }}>No conversations yet; choose a person below.</div>
          : list.map((r) => <div key={r.id} className={`it ${to === r.id ? "on" : ""}`} onMouseDown={() => { setTo(r.id); setPerson([]); }}><span>{r.name}</span><span className="small muted">{{ room: "room", group: "group", dm: "direct" }[r.kind]}</span></div>)}
      </div>
      <div className="small muted">…or to a person</div>
      <PeoplePicker value={person} onChange={(v) => { setPerson(v.slice(-1)); setTo(null); }} />
      <textarea rows={2} placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={8000} />
      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={withPic} onChange={(e) => setWithPic(e.target.checked)} /> Include a picture of the screen</label>
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" onClick={send} disabled={busy || (!to && !person[0])}>{busy ? "Sending…" : "Send"}</button></div>
      {msg && <div className="note warn">{msg}</div>}
    </Modal>
  );
}
