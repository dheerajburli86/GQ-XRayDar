// "Send to chat" for any screen (Shankar Sir: share charts and everything while on the app). Takes a picture of
// what is on screen and posts it, with a link that opens the same view, to a room, group or person.
import { useEffect, useState } from "react";
import { api, SERVER_ON, SERVER_URL, authHeaders } from "../lib/server.js";
import { useAccount } from "./Account.jsx";
import { Modal, PeoplePicker } from "./Share.jsx";
import { uploadFile } from "../lib/community.js";
import { pagePicture } from "../lib/pagePicture.js";
import { navigate } from "../lib/router.js";
import { TelegramIcon } from "./TelegramIcon.jsx";
import { startTelegramLink } from "./TelegramLink.jsx";
import { Ic } from "./Ic.jsx";

// Chart pages pass their own picture and a link carrying their exact state (comparison, style, period).
export function SendChartButton({ title, getBlob, link, className = "btn sm", label = "Send to chat", tip }) {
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
      <button className="btn sm" data-html2canvas-ignore onClick={() => setOpen(true)} title="Share a picture of this page, with a link to it: by email, in GQ Chat, in XRD Chat or on Telegram"><Ic n="share" /> Share</button>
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

// Search people to send to on Telegram: names only; those who have not linked the bot are shown but cannot be picked.
export function TgPeoplePicker({ value, onChange }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (text.trim().length < 2) { setFound([]); return undefined; }
    let live = true;
    const t = setTimeout(() => api("GET", `/api/telegram/people?q=${encodeURIComponent(text.trim())}`).then((r) => live && setFound(r)).catch(() => live && setFound([])), 250);
    return () => { live = false; clearTimeout(t); };
  }, [text]);
  return (
    <div className="stack" style={{ gap: 4 }}>
      {value.length > 0 && <div className="row" style={{ flexWrap: "wrap", gap: 4 }}>{value.map((p) => <span key={p.id} className="chip">{p.name}<button className="btn sm ghost" onClick={() => onChange(value.filter((x) => x.id !== p.id))} aria-label={`Remove ${p.name}`}>✕</button></span>)}</div>}
      <input placeholder="Find a person by name (or exact email)" value={text} onChange={(e) => setText(e.target.value)} />
      {found.length > 0 && (
        <div className="qt-list" style={{ maxHeight: 150 }}>
          {found.map((p) => (
            <div key={p.id} className={`it ${p.linked ? "" : "muted"}`} onMouseDown={() => { if (p.linked && !value.some((x) => x.id === p.id) && value.length < 10) onChange([...value, { id: p.id, name: p.name }]); setText(""); }}>
              <span>{p.name}</span><span className="small muted">{p.linked ? "on Telegram" : "has not linked Telegram yet"}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Telegram usernames typed by hand: works for anyone who has pressed Start on the bot (Telegram bots cannot message anyone else).
export function TgHandlesInput({ value, onChange, bot }) {
  return (
    <div className="stack" style={{ gap: 2 }}>
      <input placeholder="…or type Telegram usernames, e.g. @alok_kumar, @ann_b" value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="small muted">They must have opened @{bot} and pressed Start once; otherwise Telegram does not allow it. If not, you get a link to send them.</div>
    </div>
  );
}
export const parseHandles = (t) => [...new Set(String(t || "").split(/[\s,;]+/).map((x) => x.replace(/^@/, "").trim()).filter(Boolean))];
export function SentNote({ res }) {
  return (
    <>
      {res.sent?.length > 0 && <div className="note">Sent to {res.sent.join(", ")}.{res.failed?.length ? ` Could not reach: ${res.failed.join(", ")}.` : ""}</div>}
      {res.notFound?.length > 0 && <div className="note warn">{res.notFound.map((h) => "@" + h).join(", ")} {res.notFound.length > 1 ? "have" : "has"} not started the bot yet. Send them this link, ask them to press Start, then send again: <a href={res.invite} target="_blank" rel="noreferrer">{res.invite}</a></div>}
    </>
  );
}

// Telegram: the XRayDar share bot sends the picture and an "Open in XRayDar" button to Telegram, to yourself and / or other people.
function TelegramSend({ title, getBlob, link: fixedLink, onClose }) {
  const acct = useAccount();
  const me = acct.me || {};
  const [note, setNote] = useState("");
  const [withPic, setWithPic] = useState(true);
  const [people, setPeople] = useState([]);
  const [names, setNames] = useState("");
  const [toMe, setToMe] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [res, setRes] = useState(null);
  if (!me.shareBot) return <div className="note warn">The Telegram share bot is not switched on for this server yet.</div>;
  const ids = [...people.map((p) => p.id), ...(me.shareLinked && toMe && me.id ? [me.id] : [])];
  const handles = parseHandles(names);
  const targets = [...ids, ...handles];
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const link = (typeof fixedLink === "function" ? fixedLink() : fixedLink) || window.location.hash || "#/home";
      const blob = withPic ? await pictureFor(getBlob, title) : null;
      if (blob && blob.size > 10 * 1024 * 1024) throw new Error("The picture is over 10 MB.");
      const qs = `title=${encodeURIComponent(title || "GQ XRayDar")}&note=${encodeURIComponent(note)}&link=${encodeURIComponent(link)}&to=${encodeURIComponent(ids.join(","))}&handles=${encodeURIComponent(handles.join(","))}`;
      const r = await fetch(`${SERVER_URL}/api/telegram/share?${qs}`, { method: "POST", headers: { ...(blob ? { "content-type": blob.type || "image/png" } : {}), ...(await authHeaders()) }, body: blob || undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { if (r.status === 409) acct.refreshMe(); throw new Error(j.error || `HTTP ${r.status}`); }
      setRes(j);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  if (res) return <><SentNote res={res} /><div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Close</button></div></>;
  return (
    <div className="stack">
      {me.shareLinked
        ? <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={toMe} onChange={(e) => setToMe(e.target.checked)} /> Send to my own Telegram{me.shareName ? ` (${me.shareName})` : ""}</label>
        : <div className="row" style={{ gap: 8 }}><button className="btn primary" onClick={async () => { setMsg(null); try { await startTelegramLink(); } catch (e) { setMsg(e.message); } }}><TelegramIcon size={16} /> Link my Telegram</button><span className="small muted">One tap: Telegram opens, press Start, come back.</span></div>}
      <div className="small muted">…and / or to other people</div>
      <TgPeoplePicker value={people} onChange={setPeople} />
      <TgHandlesInput value={names} onChange={setNames} bot={me.shareBot} />
      <textarea rows={2} placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} />
      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={withPic} onChange={(e) => setWithPic(e.target.checked)} /> Include a picture</label>
      <div className="row" style={{ justifyContent: "space-between" }}>
        {me.shareLinked ? <button className="btn sm ghost" onClick={async () => { if (confirm("Stop receiving on Telegram?")) { await api("POST", "/api/telegram/share-unlink").catch(() => {}); acct.refreshMe(); } }}>Unlink mine</button> : <span />}
        <button className="btn primary" onClick={send} disabled={busy || !targets.length}>{busy ? "Sending…" : `Send to Telegram${targets.length > 1 ? ` (${targets.length})` : ""}`}</button>
      </div>
      {msg && <div className="note warn">{msg}</div>}
    </div>
  );
}

const base64 = (blob) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1] || ""); f.onerror = () => no(new Error("The picture could not be read.")); f.readAsDataURL(blob); });
/** By email, or to GQ Chat (the separate app): the server sends the email; for GQ Chat it keeps the picture for 30 minutes and answers the address that opens it there. */
function OutSend({ kind, title, getBlob, link, onClose }) {
  const mail = kind === "email", [to, setTo] = useState(""), [note, setNote] = useState(""), [withPic, setWithPic] = useState(true), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null), [res, setRes] = useState(null);
  const go = async (e) => {
    e?.preventDefault(); setBusy(true); setMsg(null);
    try {
      const at = (typeof link === "function" ? link() : link) || window.location.hash || "#/home", blob = withPic ? await pictureFor(getBlob, title) : null;
      const file = blob ? { name: `${title || "XRayDar"}.png`, mime: blob.type || "image/png", data: await base64(blob) } : null;
      setRes(await api("POST", mail ? "/api/share/email" : "/api/share/chat", { title: title || "GQ XRayDar", link: at, file, ...(mail ? { to, note } : {}) }));
    } catch (er) { setMsg(er.message); } finally { setBusy(false); }
  };
  if (res) return mail ? <><div className="note">Sent to {res.sent.join(", ")}.{res.failed.length > 0 && ` Not sent to ${res.failed.join(", ")}.`}</div><div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Close</button></div></>
    : <><div className="note">Ready. Open GQ Chat and choose who gets it. It waits for 30 minutes.</div><div className="row" style={{ justifyContent: "flex-end" }}><a className="btn primary" href={res.url} target="_blank" rel="noreferrer" onClick={onClose}>Open GQ Chat</a></div></>;
  return (
    <form className="stack" onSubmit={go}>
      {mail ? <><label className="stack" style={{ gap: 4 }}>Email address<input type="text" inputMode="email" autoComplete="email" placeholder="name@example.com" value={to} onChange={(e) => setTo(e.target.value)} required /></label><div className="small muted">For several people, put a comma between the addresses (at most 5).</div>
        <textarea rows={2} placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} /></> : <div className="small muted">GQ Chat opens, and you choose the person or group there.</div>}
      <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={withPic} onChange={(e) => setWithPic(e.target.checked)} /> Include a picture of the screen</label>
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={busy}>{busy ? (mail ? "Sending…" : "Preparing…") : mail ? "Send email" : "Continue"}</button></div>
      {msg && <div className="note warn" role="alert">{msg}</div>}
    </form>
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
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <button className={`btn sm ${dest === "chat" ? "primary" : ""}`} onClick={() => setDest("chat")}><Ic n="chat" /> XRD Chat</button>
      <button className={`btn sm ${dest === "gqchat" ? "primary" : ""}`} onClick={() => setDest("gqchat")}><Ic n="chat" /> GQ Chat</button>
      <button className={`btn sm ${dest === "email" ? "primary" : ""}`} onClick={() => setDest("email")}><Ic n="mail" /> Email</button>
      {acct.me?.shareBot && <button className={`btn sm ${dest === "telegram" ? "primary" : ""}`} onClick={() => setDest("telegram")}><TelegramIcon size={14} /> Telegram</button>}
    </div>
  );
  if (dest === "email" || dest === "gqchat") return <Modal title={`Send: ${title || "this screen"}`} onClose={onClose}>{tabs}<OutSend key={dest} kind={dest} title={title} getBlob={getBlob} link={fixedLink} onClose={onClose} /></Modal>;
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
