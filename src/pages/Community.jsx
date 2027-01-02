// Community and chat (Shankar Sir, 2026-11-24): public / private rooms, message boards with topics and replies,
// private group chats and direct messages. People can share charts, their own screens / watchlists / formulas
// (as a copy), files (images, PDFs, spreadsheets, documents up to 10 MB) and links. New messages arrive by
// polling (every 3 s while a conversation is open), so it works through any proxy.
import { Sticker, StickerPicker } from "../components/Stickers.jsx";
import { useChatLook, useNicknames, ChatLookDialog, NicknameDialog } from "../components/ChatLook.jsx";
import Film from "../components/Film.jsx";
import { FeatureList } from "../components/FeatureList.jsx";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, SERVER_ON, SERVER_URL } from "../lib/server.js";
import { useAccount } from "../components/Account.jsx";
import { useRoute, navigate, href } from "../lib/router.js";
import { PageHead, Tabs, Empty, Badge } from "../components/ui.jsx";
import { Modal, PeoplePicker } from "../components/Share.jsx";
import { TfPicker, InstrumentPicker } from "../components/pickers.jsx";
import { useData } from "../data/store.jsx";
import { loadInstrument, alignCurrency } from "../lib/series.js";
import { renderChartPicture } from "../lib/chartRender.js";
import { QuickTicker } from "../components/QuickTicker.jsx";
import { ItemPreview, SharedItems } from "./Library.jsx";
import { load } from "../lib/storage.js";
import { copyText } from "../lib/exporters.js";
import { TelegramIcon } from "../components/TelegramIcon.jsx";
import { TgPeoplePicker, TgHandlesInput, parseHandles, SentNote } from "../components/SendToChat.jsx";
import { startTelegramLink } from "../components/TelegramLink.jsx";
import { CHAT_ONLY, SS_CHAT, CHAT_NAME } from "../lib/chatOnly.js";
import { BotsInRoom, MyBots } from "../components/ExtBots.jsx";
import { SHARE_KINDS, uploadFile, fileUrl, downloadFile, downloadRecord, chartHref, saveCopy, fmtSize, bumpUnread, onNews } from "../lib/community.js";
import { confirmTwice } from "../lib/confirmTwice.js";
import { Ic } from "../components/Ic.jsx";
import { usePersistent } from "../lib/storage.js";
import * as Wx from "../chat/wx.jsx";
import { ALL, splitTags, tagsMe, typingTag } from "../../server/lib/mentions.mjs";
import { TakePhoto } from "../components/TakePhoto.jsx";
import { chatSound, ring } from "../chat/wxSound.js";
import { useNotify, useInstall, useLatePhone, clearNotes } from "../chat/ssApp.jsx";
import * as Calls from "../chat/calls.jsx";

const KIND_LABEL = { room: "Room", board: "Board", group: "Group", dm: "Direct" };
const POLL_MS = 3000;

// ---------------------------------------------------------------- message pieces
const URL_RE = /(https?:\/\/[^\s<>"']+)/g;
function Linkified({ text, tags, me }) {
  const parts = String(text || "").split(URL_RE), { name: nick } = useNicknames();
  const plain = (p) => (!tags?.length ? p : splitTags(p, tags).map((x, j) => (typeof x === "string" ? x : <b key={j} className={`wa-tagged ${x.tag.some((t) => t.id === me || t.id === ALL.id) ? "me" : ""}`}>@{x.tag.length === 1 && x.tag[0].id !== ALL.id ? nick(x.tag[0].id, x.text) : x.text}</b>)));
  return <>{parts.map((p, i) => (i % 2 ? <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow">{p}</a> : <span key={i}>{plain(p)}</span>))}</>;
}
function AuthedImage({ fileId, alt }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(false);
  const [go, setGo] = useState(0);
  useEffect(() => { // a phone on a weak line misses a picture now and then: it is asked for three times by itself, then by a press
    let on = true, t = null; const load = (n) => fileUrl(fileId).then((u) => on && setSrc(u)).catch(() => { if (!on) return; if (n < 2) t = setTimeout(() => load(n + 1), 1500 * (n + 1)); else setErr(true); });
    setErr(false); load(0); return () => { on = false; clearTimeout(t); };
  }, [fileId, go]);
  if (err) return <button type="button" className="btn sm" onClick={() => setGo(go + 1)}>Picture did not load. Tap to try again</button>;
  return src ? <img className="msg-img" src={src} alt={alt || ""} onClick={() => (SS_CHAT ? Wx.showPhoto(src, alt, fileId) : window.open(src, "_blank", "noopener"))} /> : <div className="small muted">Loading picture…</div>;
}
function Attachment({ a, onInfo, mine = false }) {
  if (a.type === "call") return <Calls.CallLine a={a} mine={mine} />;
  if (a.type === "chart") {
    return (
      <div className="att card">
        <div className="row between"><b><Ic n="chart" /> {a.title || "Chart"}</b><a className="btn sm" href={chartHref(a)}>Open chart</a></div>
        {a.fileId && <AuthedImage fileId={a.fileId} alt={a.title} />}
        <div className="small muted">{[a.screen && a.screen !== "chart" ? a.screen : "Chart lab", a.tf, a.cmp ? "with comparison" : null].filter(Boolean).join(" · ")}</div>
      </div>
    );
  }
  if (a.type === "file") {
    const img = /^image\//.test(a.mime);
    if (/^audio\//.test(a.mime)) return <Wx.VoicePlayer a={a} mine={mine} onInfo={onInfo} />;
    if (SS_CHAT && img) return <AuthedImage fileId={a.fileId} alt={a.name} />;
    if (SS_CHAT && /^video\//.test(a.mime)) return <Wx.VideoFile a={a} />;
    if (SS_CHAT) return <button type="button" className="wx-doc" title="Download" onClick={() => downloadFile(a.fileId, a.name).catch((e) => onInfo(e.message))}><Ic n="file" /><span><b>{a.name}</b><small>{[a.size ? fmtSize(a.size) : "", (a.name.split(".").pop() || "").toUpperCase()].filter(Boolean).join(" · ")}</small></span><Ic n="down" /></button>;
    return (
      <div className="att card">
        {img ? <AuthedImage fileId={a.fileId} alt={a.name} /> : null}
        <div className="row between"><span><Ic n="file" /> {a.name} <span className="small muted">{a.size ? fmtSize(a.size) : ""}</span></span><button className="btn sm" onClick={() => downloadFile(a.fileId, a.name).catch((e) => onInfo(e.message))}>Download</button></div>
      </div>
    );
  }
  if (a.type === "item") {
    return <ItemAttachment a={a} onInfo={onInfo} />;
  }
  if (a.type === "sticker") return <Sticker a={a} />;
  if (a.type === "share") return <div className="att card row between"><span>⇪ {a.title || "Shared item"}</span><a className="btn sm" href={href("community", { view: "shared" })}>Open shared items</a></div>;
  if (a.type === "link") return <div className="att"><a href={a.url} target={a.url.startsWith("#") ? undefined : "_blank"} rel="noopener noreferrer nofollow"><Ic n="link" /> {a.title || a.url}</a></div>;
  return null;
}
function ItemAttachment({ a, onInfo }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="att card">
      <div className="row between"><span><Badge>{a.kindLabel || SHARE_KINDS[a.kind]}</Badge> <b>{a.title}</b></span>
        <span className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => setOpen(true)}>View</button><button className="btn sm primary" onClick={() => { const n = saveCopy(a.kind, a.payload, "chat"); if (n) onInfo(n); }}>Save a copy</button></span></div>
      {open && <Modal title={`${a.kindLabel}: ${a.title}`} onClose={() => setOpen(false)} width={640}><ItemPreview kind={a.kind} payload={a.payload} /></Modal>}
    </div>
  );
}
// ---------------------------------------------------------------- WhatsApp-style pieces (Shankar Sir, 2026-11-29)
const AVATAR_COLORS = ["#14a44d", "#2563eb", "#d97706", "#db2777", "#7c3aed", "#0891b2", "#65a30d", "#dc2626", "#ca8a04", "#4f46e5"];
const hashOf = (s) => { let h = 0; for (const c of String(s || "")) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const colorOf = (s) => AVATAR_COLORS[hashOf(s) % AVATAR_COLORS.length];
/** Profile photo URL (null when the person has none). */
export const avatarUrl = (id, v) => (SERVER_URL && id && v ? `${SERVER_URL}/api/avatar/${id}?v=${v}` : null);
export function Avatar({ name, id, kind, bot, size = 40, photo }) {
  if (photo && !bot) return <img className="wa-avatar wa-photo" src={photo} alt="" width={size} height={size} style={{ width: size, height: size }} loading="lazy" />;
  const ini = bot ? "🤖" : kind === "group" ? "👥" : kind === "room" ? "#" : kind === "board" ? "📋"
    : String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  return <span className={`wa-avatar ${bot ? "bot" : ""}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: bot ? undefined : colorOf(id || name) }} aria-hidden>{ini}</span>;
}
const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const dayKey = (iso) => new Date(iso).toDateString();
function dayLabel(iso) {
  const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
  if (dayKey(d) === dayKey(now)) return "Today";
  if (dayKey(d) === dayKey(y)) return "Yesterday";
  if (now - d < 6 * 86400000) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" });
}
function listTime(iso) {
  if (!iso) return "";
  const l = dayLabel(iso);
  if (l === "Today") return timeOf(iso);
  if (l === "Yesterday") return "Yesterday";
  const d = new Date(iso);
  return new Date() - d < 6 * 86400000 ? d.toLocaleDateString([], { weekday: "short" }) : d.toLocaleDateString([], { day: "2-digit", month: "2-digit", year: "2-digit" });
}
const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "✅", "📈", "📉"];
const EMOJIS = ["😀", "😂", "🤣", "😊", "😍", "😎", "🤔", "😮", "😢", "😡", "👍", "👎", "👏", "🙏", "💪", "🤝", "🔥", "✅", "❌", "⚠️", "💯", "🎯", "🚀", "💰", "📈", "📉", "📊", "💹", "🏦", "🛢️", "🥇", "⏰", "☕", "🎉", "❤️", "👀", "🤞", "🙌", "😴", "🤯"];

/** GQ Bot writes markdown; rendered as React elements (never as HTML), links limited to https and in-app pages. */
function inlineNodes(text, keyBase) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https:\/\/|#\/)[^)\s]+\)|https:\/\/[^\s<>()]+)/g;
  let last = 0, m, k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<b key={`${keyBase}-${k++}`}>{t.slice(2, -2)}</b>);
    else if (t.startsWith("`")) out.push(<code key={`${keyBase}-${k++}`}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) { const [, label, url] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t) || []; out.push(<a key={`${keyBase}-${k++}`} href={url} {...(url?.startsWith("#") ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" })}>{label}</a>); }
    else {
      const own = t.startsWith(`${window.location.origin}/#/`);
      out.push(<a key={`${keyBase}-${k++}`} href={own ? t.slice(window.location.origin.length + 1) : t} {...(own ? {} : { target: "_blank", rel: "noopener noreferrer nofollow" })}>{t}</a>);
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
function BotText({ text }) {
  const lines = String(text || "").split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || "")) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line), rows = [];
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--;
      out.push(<div key={i} className="scroll-x"><table className="tbl small"><thead><tr>{head.map((h, j) => <th key={j}>{inlineNodes(h, `${i}h${j}`)}</th>)}</tr></thead><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, j) => <td key={j}>{inlineNodes(c, `${i}r${a}c${j}`)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line);
    const txt = h ? h[1] : line.replace(/^\s*[-*]\s+/, "• ");
    out.push(<div key={i} className={h ? "wa-h" : ""} style={!line.trim() ? { height: 6 } : undefined}>{inlineNodes(txt, String(i))}</div>);
  }
  return out;
}
function Ticks({ m, reads }) {
  if (SS_CHAT) return <Wx.Tick kind={!reads?.others ? "sent" : m.id <= reads.all ? "read" : m.id <= reads.some ? "some" : "sent"} />;
  if (!reads?.others) return <span className="wa-tick" title="Sent">✓</span>;
  if (m.id <= reads.all) return <span className="wa-tick read" title="Read by everyone">✓✓</span>;
  if (m.id <= reads.some) return <span className="wa-tick" title="Read by some">✓✓</span>;
  return <span className="wa-tick" title="Sent">✓</span>;
}
// WhatsApp-style delete: "Delete for me" hides it for this person only; "Delete for everyone" (own messages, or a
// chat manager moderating) leaves "This message was deleted" for all.
function DeleteDialog({ m, me, canManage, topic, onChoose, onClose }) {
  const mine = [m].flat().every((x) => !x.bot && x.author?.id === me);
  const everyone = mine || canManage;
  return (
    <Modal title={topic ? "Delete topic?" : Array.isArray(m) && m.length > 1 ? `Delete ${m.length} messages?` : "Delete message?"} onClose={onClose} width={380}>
      <div className="stack">
        {topic && <div className="small muted">A topic's replies go with it.</div>}
        {everyone && <button type="button" className="btn danger" onClick={() => onChoose("everyone")}>Delete for everyone</button>}
        <button type="button" className="btn" onClick={() => onChoose("me")}>Delete for me</button>
        {!everyone && <div className="small muted">Only the sender can delete it for everyone.</div>}
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
function Message({ m, me, onEdit, onDelete, onInfo, onOpenThread, compact, onReply, onReact, reads, showAuthor = true, onJump, first = true, onForward, star, sel = null }) {
  const mine = !m.bot && m.author.id === me;
  const { name: nick } = useNicknames();
  const onlySticker = !m.body && !m.title && m.attachments?.length > 0 && m.attachments.every((a) => a.type === "sticker");
  const [picker, setPicker] = useState(false);
  const [at, setAt] = useState(null), [drag, setDrag] = useState(0), swipe = useRef(null); // GQ Chat app: the menu of a message, and pulling it to the right to reply
  const hold = Wx.useHold(setAt), { ICONS: K } = Wx;
  const touch = !SS_CHAT || compact || m.deleted || sel?.on ? {} : { ...hold,
    onTouchStart: (e) => { hold.onTouchStart(e); swipe.current = [e.touches[0].clientX, e.touches[0].clientY, 0]; },
    onTouchMove: (e) => { hold.onTouchMove(e); const s = swipe.current; if (!s || !onReply) return; const dx = e.touches[0].clientX - s[0], dy = Math.abs(e.touches[0].clientY - s[1]); if (dy > 24 && !s[2]) { swipe.current = null; setDrag(0); return; } if (dx > 14 && dx > dy) { s[2] = Math.min(72, dx - 14); setDrag(s[2]); } },
    onTouchEnd: (e) => { hold.onTouchEnd(e); const d = swipe.current?.[2] || 0; swipe.current = null; setDrag(0); if (d > 52) onReply(m); } };
  const isCall = m.attachments?.[0]?.type === "call";
  const say = () => m.body || (isCall ? "Call" : m.attachments?.[0]?.type === "sticker" ? "Sticker" : /^audio/.test(m.attachments?.[0]?.mime) ? "Voice message" : m.attachments?.[0]?.name || "Attachment");
  if (compact) { // a board topic in the topic list
    if (m.deleted) return null;
    return (
      <div className="wa-topic" onClick={() => onOpenThread?.(m)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpenThread?.(m)}>
        <Avatar name={m.author.name} id={m.author.id} bot={m.bot} size={36} photo={avatarUrl(m.author.id, m.author.avatarV)} />
        <div className="mid">
          <div className="row between"><b>{m.title || "(no title)"}</b><span className="small muted">{listTime(m.lastReplyAt || m.createdAt)}</span></div>
          <div className="small muted ellipsis">{nick(m.author.id, m.author.name)}: {(m.body || "").slice(0, 160)}</div>
          <div className="small muted">{m.replies ?? 0} {m.replies === 1 ? "reply" : "replies"}</div>
        </div>
        <button className="wa-icon" title="Delete topic" onClick={(e) => { e.stopPropagation(); onDelete(m); }}><Ic n="trash" /></button>
      </div>
    );
  }
  if (m.deleted) return <div className={`wa-row ${mine ? "mine" : ""}`}><div className="wa-bubble deleted">{SS_CHAT ? "" : "🚫 "}{m.deletedBy === me ? "You deleted this message" : "This message was deleted"}</div></div>;
  return (
    <div className={`wa-row ${mine ? "mine" : ""} ${first ? "first" : ""} ${m.reactions?.length ? "reacted" : ""} ${at || sel?.has(m.id) ? "picked" : ""} ${sel?.on ? "picking" : ""}`} id={`msg-${m.id}`}
      {...(sel?.on ? { role: "checkbox", tabIndex: 0, "aria-checked": sel.has(m.id), onClickCapture: (e) => { e.preventDefault(); e.stopPropagation(); sel.toggle(m.id); }, onKeyDown: (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); sel.toggle(m.id); } } } : {})}>
      {drag > 0 && <span className="wx-swipe" style={{ opacity: Math.min(1, drag / 52) }}><Ic n="reply" /></span>}
      <div {...touch} style={drag ? { transform: `translateX(${drag}px)` } : undefined} className={`wa-bubble ${!mine && tagsMe(m, me) ? "tagsme" : ""} ${mine ? "mine" : m.bot ? "bot" : m.author?.ext ? "bot ext" : ""} ${onlySticker ? "sticker" : ""}`}>
        {!mine && (showAuthor || m.bot || m.author?.ext) && <div className="wa-author" style={m.bot ? undefined : { color: colorOf(m.author.botId || m.author.id || m.author.name) }}>{m.bot ? "GQ Bot" : m.author?.ext ? `🔌 ${m.author.name}` : nick(m.author.id, m.author.name)}{m.author?.ext && <span className="wa-botlabel">bot</span>}</div>}
        {m.replyTo && <button type="button" className="wa-quote" onClick={() => onJump?.(m.replyTo.id)}><b>{m.replyTo.bot ? "GQ Bot" : nick(m.replyTo.authorId, m.replyTo.author) || "Message"}</b><span>{m.replyTo.body}</span></button>}
        {m.title && <div className="msg-title">{m.title}</div>}
        {m.body && <div className="wa-text">{m.bot ? <BotText text={m.body} /> : <Linkified text={m.body} tags={m.mentions} me={me} />}</div>}
        {(m.attachments || []).map((a, i) => <Attachment key={i} a={a} onInfo={onInfo} mine={mine} />)}
        <span className="wa-meta">{star?.has(m.id) ? "★ " : ""}{m.editedAt ? (SS_CHAT ? "Edited " : "edited · ") : ""}{timeOf(m.createdAt)}{mine && <Ticks m={m} reads={reads} />}</span>
        {SS_CHAT ? <button type="button" className="wx-open" aria-label="Message options" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setAt({ x: b.left - 180, y: b.bottom }); }}><Wx.Chevron /></button> : <div className="wa-actions">
          {onReply && <button type="button" title="Reply" onClick={() => onReply(m)}>↩</button>}
          {onReact && <button type="button" title="React" onClick={() => setPicker(!picker)}>☺</button>}
          {m.body && <button type="button" title="Copy text" onClick={() => copyText(m.body).then((ok) => onInfo(ok ? "Copied." : "Could not copy."))}>⧉</button>}
          {mine && !onlySticker && <button type="button" title="Edit" onClick={() => onEdit(m)}><Ic n="pen" /></button>}
          <button type="button" title="Delete" onClick={() => onDelete(m)}><Ic n="trash" /></button>
        </div>}
        {at && <Wx.PopMenu at={at} onClose={() => setAt(null)} top={onReact && <div className="wx-quick">{REACTIONS.slice(0, 6).map((e) => <button type="button" key={e} onClick={() => { setAt(null); onReact(m, e); }}>{e}</button>)}</div>} items={[
          onReply && [K.Reply, "Reply", () => onReply(m)],
          m.body && [K.Copy, "Copy", () => copyText(m.body).then((ok) => onInfo(ok ? "Copied." : "Could not copy."))],
          onForward && !isCall && [K.Forward, "Forward", () => onForward(m)],
          star && (star.has(m.id) ? [K.StarOff, "Remove star", () => star.toggle(m)] : [K.Star, "Star", () => star.toggle({ ...m, by: mine ? "You" : nick(m.author.id, m.author.name), body: say() })]),
          sel && [K.CheckCheck, "Select", () => sel.toggle(m.id)],
          mine && m.body && [K.Pencil, "Edit", () => onEdit(m)],
          [K.Trash2, "Delete", () => onDelete(m), true]]} />}
        {picker && <div className="wa-react-pick" onMouseLeave={() => setPicker(false)}>{REACTIONS.map((e) => <button type="button" key={e} onClick={() => { setPicker(false); onReact(m, e); }}>{e}</button>)}</div>}
      </div>
      {m.reactions?.length > 0 && <div className="wa-reactions">{m.reactions.map((r) => <button type="button" key={r.emoji} className={r.mine ? "mine" : ""} onClick={() => onReact?.(m, r.emoji)} title={r.mine ? "Remove your reaction" : "Add the same reaction"}>{r.emoji}{r.count > 1 ? ` ${r.count}` : ""}</button>)}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- composer
function pickableItems() {
  const out = [];
  for (const kind of ["watchlists", "screens", "customIndicators", "notes", "alerts.rules", "customIndices", "workspaces", "deriv.screens"]) {
    const v = load(kind, null);
    if (Array.isArray(v)) v.forEach((x, i) => x && out.push({ kind, key: x.id || String(i), title: x.name || x.title || x.label || (x.text || "").slice(0, 40) || `${SHARE_KINDS[kind]} ${i + 1}`, payload: x }));
    else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => out.push({ kind, key: k, title: x?.name || k, payload: x }));
  }
  return out;
}
// Message people on Telegram straight from Community & chat (no conversation needed).
function TelegramDirectDialog({ onClose }) {
  const acct = useAccount();
  const me = acct.me || {};
  const [people, setPeople] = useState([]);
  const [toMe, setToMe] = useState(false);
  const [names, setNames] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [done, setDone] = useState(null);
  const ids = [...people.map((p) => p.id), ...(toMe && me.shareLinked && me.id ? [me.id] : [])];
  const handles = parseHandles(names);
  const targets = [...ids, ...handles];
  const send = async () => {
    setBusy(true); setMsg(null);
    try { setDone(await api("POST", `/api/telegram/share?title=${encodeURIComponent("Message")}&note=${encodeURIComponent(text)}&to=${encodeURIComponent(ids.join(","))}&handles=${encodeURIComponent(handles.join(","))}`)); }
    catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Message to Telegram" onClose={onClose}>
      {!me.shareBot ? <div className="note warn">The Telegram bot is not switched on for this server yet.</div> : done ? (
        <><SentNote res={done} /><div className="row" style={{ justifyContent: "flex-end" }}><button className="btn" onClick={onClose}>Close</button></div></>
      ) : (
        <div className="stack">
          {!me.shareLinked && <div className="row" style={{ gap: 8 }}><button className="btn sm" onClick={async () => { try { await startTelegramLink(); } catch (e) { setMsg(e.message); } }}><TelegramIcon size={14} /> Link my own Telegram</button><span className="small muted">Optional: to receive messages yourself.</span></div>}
          <div className="small muted">To (people who have linked Telegram)</div>
          <TgPeoplePicker value={people} onChange={setPeople} />
          <TgHandlesInput value={names} onChange={setNames} bot={me.shareBot} />
          {me.shareLinked && <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={toMe} onChange={(e) => setToMe(e.target.checked)} /> Also send to my own Telegram</label>}
          <textarea rows={4} autoFocus placeholder="Your message" value={text} onChange={(e) => setText(e.target.value)} maxLength={600} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={busy || !text.trim() || !targets.length} onClick={send}>{busy ? "Sending…" : "Send to Telegram"}</button></div>
          {msg && <div className="note warn">{msg}</div>}
        </div>
      )}
    </Modal>
  );
}
// Post a message in this conversation AND send it to every other member who has linked Telegram.
function TelegramRoomDialog({ roomId, initial, onClose, onSent, onInfo }) {
  const acct = useAccount();
  const [text, setText] = useState(initial || "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const send = async () => {
    setBusy(true); setMsg(null);
    try {
      const out = await api("POST", `/api/rooms/${roomId}/telegram`, { text });
      onInfo?.(`Sent to ${out.sent} of ${out.members} on Telegram${out.members - out.linked ? ` (${out.members - out.linked} have not linked it yet)` : ""}.`);
      onSent(out.message);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Message to Telegram" onClose={onClose}>
      <div className="small muted">It is posted here and sent to the other members of this conversation who have linked Telegram. Everyone sees that it was also sent there.</div>
      <textarea rows={4} autoFocus placeholder="Your message" value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} />
      {!acct.me?.shareLinked && <div className="row" style={{ gap: 8 }}><button className="btn sm" onClick={async () => { try { await startTelegramLink(); } catch (e) { setMsg(e.message); } }}><TelegramIcon size={14} /> Link my own Telegram too</button><span className="small muted">To receive messages like this yourself.</span></div>}
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={busy || !text.trim()} onClick={send}>{busy ? "Sending…" : "Send"}</button></div>
      {msg && <div className="note warn">{msg}</div>}
    </Modal>
  );
}
const DRAFTS = new Map();
function Composer({ roomId, isBoard, parentId, onSent, onInfo, replyTo, onCancelReply, botOn, people = null }) {
  const draft = `${roomId}:${parentId || ""}`, [text, setText] = useState(() => DRAFTS.get(draft) || ""); // what was being typed waits in its own chat
  useEffect(() => { if (text) DRAFTS.set(draft, text); else DRAFTS.delete(draft); }, [text, draft]);
  const [title, setTitle] = useState("");
  const [att, setAtt] = useState([]);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(null); // chart | item
  const [pop, setPop] = useState(null); // emoji | attach
  const [chart, setChart] = useState(null);
  const [tg, setTg] = useState(null); // Telegram dialog: { text }
  const acct = useAccount();
  const fileRef = useRef(null), taRef = useRef(null);
  const needTitle = isBoard && !parentId;
  const typing = Wx.useTyping(roomId), [etab, setEtab] = useState("emoji");
  const voice = Wx.useVoice(async (blob, name) => {
    setBusy(true);
    try { const up = await uploadFile(roomId, blob, name); onSent(await api("POST", `/api/rooms/${roomId}/messages`, { body: "", attachments: [{ type: "file", fileId: up.id, name: up.name, mime: up.mime, size: up.size }], parentId: parentId || undefined, replyTo: replyTo?.id || undefined })); onCancelReply?.(); }
    catch (e) { onInfo(`The voice message was not sent: ${e.message}`); } finally { setBusy(false); }
  }, onInfo);
  const { name: nick } = useNicknames();
  const [tag, setTag] = useState(null), picked = useRef([]), caret = useRef(null); // tagging: what is typed after "@", and who was chosen from the list
  const who = !tag || !people ? [] : [...(botOn ? [{ id: "bot", name: "GQBot", say: "GQ Bot" }] : []), ...people, ...(people.length > 1 ? [{ ...ALL, say: "Everyone in this chat" }] : [])]
    .filter((p) => !tag.q || [p.say, p.name, nick(p.id, p.name), p.username].some((n) => n && (` ${n.toLowerCase()}`).includes(` ${tag.q}`))).slice(0, 30);
  const look = (t) => setTag(people ? typingTag(t.value, t.selectionStart) : null);
  const pickTag = (p) => {
    const t = taRef.current, end = t.selectionStart ?? text.length, put = `@${p.name} `, next = text.slice(0, tag.from) + put + text.slice(end).replace(/^ /, ""), at = tag.from + put.length;
    picked.current.push(p.id); caret.current = at; setText(next); setTag(null); t.focus();
  };
  useLayoutEffect(() => { const t = taRef.current; if (t && caret.current != null) { t.selectionStart = t.selectionEnd = caret.current; caret.current = null; } }, [text]);
  const tagKey = (e) => { // the list is steered from the keyboard too; true = the key was used here
    if (!who.length || !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) return false; e.preventDefault();
    if (e.key === "Escape") setTag(null); else if (e.key === "Enter" || e.key === "Tab") pickTag(who[Math.min(tag.i || 0, who.length - 1)]); else setTag({ ...tag, i: (Math.min(tag.i || 0, who.length - 1) + (e.key === "ArrowDown" ? 1 : who.length - 1)) % who.length });
    return true;
  };
  const sendSticker = async (s) => { // one press sends it by itself; what is being typed stays
    if (busy) return; setPop(null); setBusy(true);
    try { onSent(await api("POST", `/api/rooms/${roomId}/messages`, { body: "", attachments: [s], parentId: parentId || undefined, replyTo: replyTo?.id || undefined })); onCancelReply?.(); }
    catch (e) { onInfo(e.message); } finally { setBusy(false); }
  };
  useEffect(() => { const t = taRef.current; if (t) { t.style.height = "auto"; t.style.height = `${Math.min(140, t.scrollHeight)}px`; } }, [text]);
  useEffect(() => { if (replyTo) taRef.current?.focus(); }, [replyTo]);
  const send = async () => {
    if (busy) return;
    if (!text.trim() && !att.length && !(needTitle && title.trim())) return;
    setBusy(true);
    try {
      const m = await api("POST", `/api/rooms/${roomId}/messages`, { body: text, attachments: att, parentId: parentId || undefined, title: needTitle ? title : undefined, replyTo: replyTo?.id || undefined, tags: picked.current.length ? picked.current : undefined });
      picked.current = []; setTag(null); setText(""); setTitle(""); setAtt([]); setPop(null); onSent(m);
    } catch (e) { onInfo(e.message); } finally { setBusy(false); }
  };
  const onFiles = async (files) => {
    const room = 10 - att.length, l = [...files]; if (l.length > room) onInfo("At most 10 files in one message: the others were left out.");
    for (const f of l.slice(0, Math.max(0, room))) {
      try { setBusy(true); const up = await uploadFile(roomId, f, f.name); setAtt((a) => [...a, { type: "file", fileId: up.id, name: up.name, mime: up.mime, size: up.size }]); }
      catch (e) { onInfo(`${f.name}: ${e.message}`); } finally { setBusy(false); }
    }
  };
  const data = useData();
  const attachChart = async () => {
    const c = chart; setBusy(true);
    try {
      const id = String(c.ref).replace(/^s:/, "");
      const bars = await data.api.bars(id);
      const cr = c.cmpRef;
      const title = `${c.title}${cr ? ` vs ${(cr.label || cr.symbol || cr.key || cr.id || "").split(" · ")[0]}` : ""} ${c.tf}`;
      let cmp = null;
      if (cr) {
        const [a, b] = await Promise.all([loadInstrument(data.api, { kind: "sec", id }, data), loadInstrument(data.api, cr, data)]);
        if (a && b) { const al = await alignCurrency(data.api, a, b); cmp = { time: b.time, close: al.b, label: cr.label || cr.symbol || cr.key }; }
        else onInfo("The comparison has no price history; the chart was drawn without it.");
      }
      const blob = bars && await renderChartPicture(bars, { tf: c.tf, screen: c.screen, title, cmp });
      const up = blob ? await uploadFile(roomId, blob, `${c.title.replace(/[^\w.-]+/g, "_").slice(0, 40)}_${c.tf}.png`) : null;
      const cmpKey = cr ? (cr.kind === "sec" ? `s:${cr.id}` : cr.kind === "index" ? `i:${cr.key}` : cr.kind === "x" ? `x:${cr.key}` : null) : null;
      const { cmpRef: _drop, ...rest } = c;
      setAtt((a) => [...a, { type: "chart", ...rest, cmp: cmpKey, title, fileId: up?.id }]);
      if (!up) onInfo("No price history to draw; the link was attached without a picture.");
      setChart(null); setPicking(null);
    } catch (e) { onInfo(`Could not draw the chart: ${e.message}`); } finally { setBusy(false); }
  };
  const insert = (s) => { const t = taRef.current; if (!t) { setText((x) => x + s); return; } const a = t.selectionStart ?? text.length, b = t.selectionEnd ?? text.length; setText(text.slice(0, a) + s + text.slice(b)); setTimeout(() => { if (!SS_CHAT) t.focus(); t.selectionStart = t.selectionEnd = a + s.length; }, 0); }; // there the emoji panel stays open
  return (
    <div className="wa-composer" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files); }}>
      {who.length > 0 && <div className="wa-taglist" role="listbox" aria-label="Tag someone">{who.map((p, i) => <button type="button" role="option" aria-selected={i === Math.min(tag.i || 0, who.length - 1)} key={p.id} ref={i === (tag.i || 0) ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined} onPointerDown={(e) => e.preventDefault()} onClick={() => pickTag(p)}>
        <Avatar name={p.say || nick(p.id, p.name)} id={p.id} bot={p.id === "bot"} kind={p.id === ALL.id ? "group" : null} size={32} photo={avatarUrl(p.id, p.avatarV)} /><span>{p.say || nick(p.id, p.name)}</span></button>)}</div>}
      {replyTo && <div className="wa-replybar"><div className="wa-quote"><b>{replyTo.bot ? "GQ Bot" : nick(replyTo.author.id, replyTo.author.name)}</b><span>{replyTo.body || (replyTo.attachments?.[0]?.type === "sticker" ? "Sticker" : /^audio/.test(replyTo.attachments?.[0]?.mime) ? "Voice message" : /^image/.test(replyTo.attachments?.[0]?.mime) ? "Photo" : replyTo.attachments?.[0]?.name || "Attachment")}</span></div><button className="wa-icon" onClick={onCancelReply} title="Cancel reply">✕</button></div>}
      {att.length > 0 && <div className="wa-atts">{att.map((a, i) => <span key={i} className="chip">{a.type === "file" ? `📄 ${a.name}` : a.type === "chart" ? `📈 ${a.title}` : `⇪ ${a.title}`}<button className="btn sm ghost" onClick={() => setAtt(att.filter((_, j) => j !== i))} aria-label="Remove">✕</button></span>)}</div>}
      {needTitle && <div className="wa-atts"><input placeholder="Topic title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} style={{ flex: 1 }} /></div>}
      {SS_CHAT ? <div className="wa-compose wx-compose">
        {voice.rec ? <Wx.RecordBar voice={voice} /> : <div className="wx-pill">
          <button type="button" className={`wa-icon ${pop === "panel" ? "on" : ""}`} title="Emoji, GIFs and stickers" aria-label="Emoji, GIFs and stickers" onClick={() => setPop(pop === "panel" ? null : "panel")}><Ic n="smile" /></button>
          <textarea ref={taRef} rows={1} placeholder={needTitle ? "What do you want to discuss?" : "Message"} aria-label="Message" value={text} onFocus={() => setPop(null)}
            onSelect={(e) => tag && look(e.target)} onChange={(e) => { setText(e.target.value); look(e.target); if (e.target.value) typing(); }} onKeyDown={(e) => { if (tagKey(e)) return; if (e.key === "Enter" && !e.shiftKey && !needTitle && !window.matchMedia("(pointer: coarse)").matches) { e.preventDefault(); send(); } if (e.key === "Escape") onCancelReply?.(); }}
            onPaste={(e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); onFiles(f); } }} maxLength={8000} />
          <button type="button" className="wa-icon" title="Attach" aria-label="Attach" onClick={() => setPop(pop === "attach" ? null : "attach")}><Ic n="clip" /></button>
          {!text && !needTitle && <Wx.CameraButton onFiles={onFiles} />}
        </div>}
        {text.trim() || att.length || needTitle || busy ? <button type="button" className="wa-send" onPointerDown={(e) => e.preventDefault()} onClick={send} disabled={busy} title="Send" aria-label="Send"><Ic n="send" /></button> : <Wx.MicButton voice={voice} />}
        {pop === "attach" && <Wx.AttachSheet onFiles={onFiles} onClose={() => setPop(null)} />}
        {pop === "panel" && <div className="wa-pop wx-panel">
          {etab === "emoji" ? <Wx.EmojiGrid onPick={insert} /> : <StickerPicker key={etab} only={etab} onPick={sendSticker} />}
          <div className="wx-ptabs">{[["emoji", "Emoji"], ...(needTitle ? [] : [["gif", "GIFs"], ["3d", "Stickers"], ["gq", "Market"]])].map(([k, l]) => <button key={k} type="button" className={etab === k ? "on" : ""} onClick={() => setEtab(k)}>{l}</button>)}</div></div>}
      </div> : <div className="wa-compose">
        <button type="button" className="wa-icon" title="Emoji" onClick={() => setPop(pop === "emoji" ? null : "emoji")}><Ic n="smile" /></button>
        {!needTitle && <button type="button" className={`wa-icon ${pop === "sticker" ? "on" : ""}`} title="Stickers and GIFs" onClick={() => setPop(pop === "sticker" ? null : "sticker")}><Ic n="sticker" /></button>}
        <button type="button" className="wa-icon" title="Attach" onClick={() => setPop(pop === "attach" ? null : "attach")}><Ic n="clip" /></button>
        <TakePhoto onFiles={onFiles} />
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ""; setPop(null); }} />
        <textarea ref={taRef} rows={1} placeholder={needTitle ? "What do you want to discuss?" : botOn ? "Type a message · @GQBot to ask the bot" : "Type a message"} value={text}
          onSelect={(e) => tag && look(e.target)} onChange={(e) => { setText(e.target.value); look(e.target); }} onKeyDown={(e) => { if (tagKey(e)) return; if (e.key === "Enter" && !e.shiftKey && !needTitle) { e.preventDefault(); send(); } if (e.key === "Escape") onCancelReply?.(); }}
          onPaste={(e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); onFiles(f); } }} maxLength={8000} />
        {botOn && !text.includes("@GQBot") && <button type="button" className="wa-icon" title="Ask GQ Bot" onClick={() => insert("@GQBot ")}><Ic n="bot" /></button>}
        {acct.me?.shareBot && !isBoard && <button type="button" className="wa-icon" title="Message to Telegram" onClick={() => setTg({ text })}><TelegramIcon size={20} /></button>}
        <button type="button" className="wa-send" onClick={send} disabled={busy} title={needTitle ? "Post topic" : "Send (Enter)"} aria-label="Send">{busy ? "…" : "➤"}</button>
        {pop === "emoji" && <div className="wa-pop"><div className="wa-emoji">{EMOJIS.map((e) => <button type="button" key={e} onClick={() => insert(e)}>{e}</button>)}</div></div>}
        {pop === "sticker" && <StickerPicker onPick={sendSticker} />}
        {pop === "attach" && (
          <div className="wa-pop wa-menu">
            <button type="button" onClick={() => fileRef.current?.click()}><Ic n="file" /> Document or picture <span className="small muted">(10 MB max)</span></button>
            {!CHAT_ONLY && <button type="button" onClick={() => { setPop(null); setPicking("chart"); }}><Ic n="chart" /> Chart</button>}
            {acct.me?.shareBot && !isBoard && <button type="button" onClick={() => { setPop(null); setTg({ text }); }}><TelegramIcon size={14} /> Message to Telegram <span className="small muted">(members who linked it)</span></button>}
            {!CHAT_ONLY && <button type="button" onClick={() => { setPop(null); setPicking("item"); }}>⇪ One of my items <span className="small muted">(watchlist, screen, formula…)</span></button>}
          </div>)}
      </div>}
      {picking === "chart" && !chart && <QuickTicker secOnly title="Which chart?" onClose={() => setPicking(null)} onPick={(r) => setChart({ ref: `s:${r.id}`, title: `${r.symbol || r.label || r.name || r.id}`, tf: "D", screen: "chart" })} />}
      {chart && (
        <Modal title={`Share chart: ${chart.title}`} onClose={() => { setChart(null); setPicking(null); }}>
          <label className="row" style={{ gap: 8 }}><span className="small muted">Screen</span><select value={chart.screen} onChange={(e) => setChart({ ...chart, screen: e.target.value })}>{[["chart", "Chart lab"], ["RSIMMA", "RSIMMA"], ["RSIACC", "RSIACC"], ["RSCMMA", "RSCMMA"], ["RSCACC", "RSCACC"], ["stock", "Stock page"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <label className="row" style={{ gap: 8 }}><span className="small muted">Period</span><TfPicker value={chart.tf} onChange={(tf) => setChart({ ...chart, tf })} /></label>
          <label className="row" style={{ gap: 8 }}><span className="small muted">Compare with</span><InstrumentPicker value={chart.cmpRef || null} onChange={(r) => setChart({ ...chart, cmpRef: r })} width={240} placeholder="Another stock or index (optional)" />{chart.cmpRef && <button className="btn sm ghost" onClick={() => setChart({ ...chart, cmpRef: null })}>✕</button>}</label>
          <div className="small muted">The chart is drawn as a picture in the chat. Pick any period, or choose Custom… and type one such as 18M, 3Y or 13W.</div>
          <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={busy} onClick={attachChart}>{busy ? "Drawing…" : "Attach"}</button></div>
        </Modal>
      )}
      {tg && <TelegramRoomDialog roomId={roomId} initial={tg.text} onClose={() => setTg(null)} onSent={(m) => { setTg(null); setText(""); onSent(m); }} onInfo={onInfo} />}
      {picking === "item" && <ItemPick onClose={() => setPicking(null)} onPick={(it) => { setAtt((a) => [...a, { type: "item", kind: it.kind, title: it.title, payload: it.payload }]); setPicking(null); }} />}
    </div>
  );
}
function ItemPick({ onClose, onPick }) {
  const items = useMemo(() => pickableItems(), []);
  const [q, setQ] = useState("");
  const shown = items.filter((i) => !q || `${i.title} ${SHARE_KINDS[i.kind]}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal title="Send a copy of one of your items" onClose={onClose}>
      <input placeholder="Search your items…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      <div className="qt-list">{shown.length ? shown.map((i) => <div key={i.kind + i.key} className="it" onMouseDown={() => onPick(i)}><span>{i.title}</span><span className="small muted">{SHARE_KINDS[i.kind]}</span></div>) : <div className="small muted" style={{ padding: 8 }}>You have no saved watchlists, screens, formulas or notes yet.</div>}</div>
      <div className="small muted">They receive a copy as it is now. To share something that stays up to date, use ⇪ Share next to the item instead.</div>
    </Modal>
  );
}

// ---------------------------------------------------------------- one conversation
function useMessages(roomId, { parent = null, threads = false, me = null } = {}) {
  const [msgs, setMsgs] = useState(null);
  const [err, setErr] = useState(null);
  const [more, setMore] = useState(true);
  const [meta, setMeta] = useState({ reads: null, botTyping: false }), [tags, setTags] = useState([]); // tags: unread messages that tag this person, when the chat was opened or while they read further up
  const last = useRef(0);
  const qs = `${parent ? `&parent=${parent}` : ""}${threads ? "&threads=1" : ""}`;
  const loadInitial = useCallback(async () => {
    setMsgs(null); setErr(null); last.current = 0;
    try { const r = await api("GET", `/api/rooms/${roomId}/messages?limit=60${qs}`); setMsgs(r.messages); setMore(r.messages.length >= 60); setMeta({ reads: r.reads || null, botTyping: !!r.botTyping, presence: r.presence || null }); setTags(r.tagged || []); last.current = Math.max(0, ...r.messages.map((m) => m.id)); return r; }
    catch (e) { setErr(e.message); return null; }
  }, [roomId, qs]);
  useEffect(() => { loadInitial(); }, [loadInitial]);
  useEffect(() => {
    if (threads) { const t = setInterval(() => api("GET", `/api/rooms/${roomId}/messages?limit=60${qs}`).then((r) => setMsgs(r.messages)).catch(() => {}), POLL_MS * 4); return () => clearInterval(t); }
    let n = 0, busy = false, again = false, quiet = false, dead = false; // quiet: what came while the app was away makes no sound when it is opened
    const look = async () => {
      if (document.hidden) { quiet = true; return; }
      if (busy) { again = true; return; } busy = true;
      try {
        // every 5th poll re-reads the latest page, so reactions, edits and read ticks on older messages refresh too
        const full = ++n % 5 === 0;
        const r = await api("GET", full ? `/api/rooms/${roomId}/messages?limit=60${qs}` : `/api/rooms/${roomId}/messages?after=${last.current}${qs}`);
        if (dead) return;
        setMeta({ reads: r.reads || null, botTyping: !!r.botTyping, presence: r.presence || null });
        const still = quiet; quiet = false;
        if (SS_CHAT && !still && last.current && r.messages.some((m) => m.id > last.current && (!Wx.isMuted(roomId) || tagsMe(m, me)) && m.kind !== "system" && (m.bot || m.author?.id !== me))) chatSound("in");
        const mine = r.messages.filter((m) => m.id > last.current && m.author?.id !== me && tagsMe(m, me)).map((m) => m.id); if (mine.length) setTags((l) => [...l, ...mine]);
        if (r.messages.length) { last.current = Math.max(last.current, ...r.messages.map((m) => m.id)); setMsgs((cur) => merge(cur, r.messages)); }
      } catch { /* the next tick retries */ }
      busy = false; if (again && !dead) { again = false; look(); }
    };
    const t = setInterval(look, POLL_MS), gone = () => { if (document.hidden) quiet = true; }; document.addEventListener("visibilitychange", gone);
    const off = SS_CHAT ? onNews(look) : null; return () => { dead = true; clearInterval(t); document.removeEventListener("visibilitychange", gone); off?.(); };
  }, [roomId, qs, threads, me]);
  const firstId = useRef(null); useEffect(() => { firstId.current = msgs?.[0]?.id; }, [msgs]);
  const older = async () => {
    const first = firstId.current; if (!first) return 0;
    const r = await api("GET", `/api/rooms/${roomId}/messages?before=${first}&limit=60${qs}`);
    setMsgs((cur) => merge(r.messages, cur || [])); setMore(r.messages.length >= 60); return r.messages.length;
  };
  const upsert = (m) => { last.current = Math.max(last.current, m.id); setMsgs((cur) => merge(cur, [m])); };
  const patch = (id, p) => setMsgs((cur) => (cur || []).map((m) => (m.id === id ? { ...m, ...p } : m)));
  const remove = (id) => patch(id, { deleted: true, deletedBy: me });
  const hide = (id) => setMsgs((cur) => (cur || []).filter((m) => m.id !== id));
  return { msgs, err, more, older, upsert, patch, remove, hide, reload: loadInitial, meta, tags, setTags };
}
const merge = (a, b) => { const map = new Map((a || []).map((m) => [m.id, m])); for (const m of b || []) map.set(m.id, m); return [...map.values()].sort((x, y) => x.id - y.id); };

function Conversation({ roomId, threadId, me, onChanged }) {
  const acct = useAccount();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState(null);
  const [panel, setPanel] = useState(null); // members | settings | bot
  const [renaming, setRenaming] = useState(null); // {id, name}
  const [presence, setPresence] = useState(null), prefs = Wx.useChatPrefs(), [jumpTo, setJumpTo] = useState(null);
  const [more, setMore] = useState(false); // on a phone the head buttons are a menu
  const { name: nick } = useNicknames();
  const [view, setView] = useState("chat"); // a group with a feature list: chat | features
  const reload = useCallback(async () => { try { setInfo(await api("GET", `/api/rooms/${roomId}`)); } catch (e) { setErr(e.message); } }, [roomId]);
  useEffect(() => { setInfo(null); setErr(null); reload(); }, [reload]);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 6000); return () => clearTimeout(t); }, [note]);
  const other = SS_CHAT && info?.kind === "dm" && info.with && !info.with.bot ? info.with : null;
  useEffect(() => { Calls.here.current = other ? { room: roomId, who: other } : null; return () => { Calls.here.current = null; }; }, [roomId, other]);
  if (err) return <div className="wa-empty"><div className="note warn">{err}</div></div>;
  if (!info) return <div className="wa-empty">Loading…</div>;
  const isBoard = info.kind === "board";
  const botBy = info.bot ? info.members.find((x) => x.id === info.bot.by)?.name || "a member" : null;
  const canBot = info.myRole && !isBoard && (info.kind !== "room" || info.canManage);
  const title = nick(info.with?.id, info.name);
  const sub = SS_CHAT ? Wx.presenceText(presence, info.kind === "dm") || (info.kind === "dm" ? (title !== info.name ? info.name : "") : info.members.map((x) => (x.id === me ? "You" : nick(x.id, x.name))).slice(0, 12).join(", ")) : info.kind === "dm" ? (title !== info.name ? info.name : "Direct message") : `${info.memberCount} ${info.memberCount === 1 ? "member" : "members"}${info.description ? ` · ${info.description}` : ""}`;
  return (
    <>
      <div className="wa-head">
        <a className="wa-icon wa-back" href={href("community")} title="All chats" aria-label="Back to all chats">{SS_CHAT ? <Wx.HeadBack /> : "←"}</a>
        <Avatar name={title} id={info.with?.id || info.id} kind={info.kind === "dm" ? null : info.kind} size={SS_CHAT ? 40 : 38} photo={info.kind === "dm" ? avatarUrl(info.with?.id, info.with?.avatarV) : null} />
        <div className="who" onClick={() => (SS_CHAT ? setPanel("info") : info.kind !== "dm" ? setPanel("members") : info.with && setRenaming(info.with))} title={SS_CHAT ? "Info" : info.kind === "dm" ? "Give a nickname" : "People in this chat"} role="button" tabIndex={0}>
          <b>{title}{info.bot && <span className="wa-botdot" title="GQ Bot is in this chat"> 🤖</span>}</b>
          {sub && <div className="sub">{sub}</div>}
        </div>
        {info.features && <div className="seg">{[["chat", "Chat"], ["features", "Feature list"]].map(([k, l]) => <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)}>{l}</button>)}</div>}
        {!info.myRole && info.visibility === "public" && <button className="btn sm primary" onClick={async () => { await api("POST", `/api/rooms/${roomId}/join`); await reload(); onChanged(); }}>Join</button>}
        {other && <Calls.CallButtons room={roomId} who={other} />}
        <button className="wa-icon wa-more" aria-label="More" aria-expanded={more} onClick={() => setMore(!more)}><Ic n="more" /></button>
        <span className={`wa-tools ${more ? "open" : ""}`} onClick={() => setMore(false)}>
          {!isBoard && !SS_CHAT && <button className={`wa-icon ${info.bot ? "on" : ""}`} onClick={() => setPanel("bot")} title={info.bot ? "GQ Bot is in this chat" : "Add GQ Bot to this chat"}><Ic n="bot" /></button>}
          {!isBoard && !SS_CHAT && <button className="wa-icon" onClick={() => setPanel("ext")} title="Connected bots in this chat (your own bots, e.g. a Grok bot)"><Ic n="plug" /></button>}
          {info.kind !== "dm" && !SS_CHAT && <button className="wa-icon" onClick={() => setPanel("members")} title="People"><Ic n="users" /></button>}
          {SS_CHAT && info.kind !== "dm" && info.myRole && (info.canManage || info.kind === "group") && <button className="wa-icon" onClick={() => setPanel("add")} title="Add people"><Wx.ICONS.UserRoundPlus size={20} aria-hidden /></button>}
          {SS_CHAT && <button className="wa-icon" onClick={() => setPanel("info")} title={info.kind === "dm" ? "Contact" : `${KIND_LABEL[info.kind] === "Group" ? "Group" : info.kind[0].toUpperCase() + info.kind.slice(1)} info`}><Wx.ICONS.Info size={20} aria-hidden /></button>}
          {SS_CHAT && info.myRole && <button className="wa-icon" onClick={() => downloadRecord(roomId, title).catch((e) => setNote(e.message))} title="Export chat"><Ic n="down" /></button>}
          {SS_CHAT && <><button className="wa-icon" title="Search" onClick={() => setPanel("search")}><Ic n="search" /></button><button className="wa-icon" title="Media and documents" onClick={() => setPanel("media")}><Ic n="file" /></button>
            <button className="wa-icon" title={prefs.muted.includes(roomId) ? "Unmute notifications" : "Mute notifications"} onClick={() => { setNote(prefs.muted.includes(roomId) ? "Notifications are on for this chat." : "Muted: this chat sends no notifications, except when somebody tags you."); prefs.toggle("muted", roomId); }}><Ic n="bell" /></button></>}
          <button className="wa-icon" onClick={() => setPanel("look")} title={SS_CHAT ? "Wallpaper" : "Wallpaper, letter size and typeface"}><Ic n="palette" /></button>
          {info.canManage && info.kind !== "dm" && (!SS_CHAT || info.kind !== "group") && <button className="wa-icon" onClick={() => setPanel("settings")} title="Settings"><Ic n="gear" /></button>}
        </span>
      </div>
      {note && <div className="wa-toast" role="status">{note}</div>}
      {info.features && view === "features" ? <FeatureList roomId={roomId} onInfo={setNote} /> : isBoard && !threadId ? <BoardTopics roomId={roomId} me={me} canManage={info.canManage} onInfo={setNote} />
        : <Thread key={`${roomId}:${threadId || ""}`} roomId={roomId} parent={isBoard ? threadId : null} isBoard={isBoard} me={me} canManage={info.canManage} onInfo={setNote}
            canPost={!!info.myRole || info.visibility === "public"} onRead={onChanged} groupish={info.kind !== "dm"} bot={info.bot} botBy={botBy} canReact={!!info.myRole} onPresence={setPresence} jumpTo={jumpTo} roomName={title} people={info.kind === "dm" ? null : info.members.filter((x) => x.id !== me)} />}
      {panel === "search" && <Wx.SearchChat roomId={roomId} onClose={() => setPanel(null)} onPick={(id) => setJumpTo({ id })} />}
      {panel === "media" && <Wx.MediaDialog roomId={roomId} onClose={() => setPanel(null)} onInfo={setNote} />}
      {(panel === "info" || panel === "add") && <Wx.ChatInfo key={panel} info={info} me={me} title={title} nick={nick} start={panel === "add" ? "add" : null} muted={prefs.muted.includes(roomId)}
        face={(m, size) => <Avatar name={m ? nick(m.id, m.name) : title} id={m?.id || info.id} kind={m ? null : info.kind} size={size} photo={m ? avatarUrl(m.id, m.avatarV) : null} />}
        onMute={() => prefs.toggle("muted", roomId)} onCall={other ? (video) => { setPanel(null); Calls.startCall(roomId, other, video); } : null} onSearch={() => setPanel("search")} onMedia={() => setPanel("media")} onRename={setRenaming} onClose={() => setPanel(null)} onChanged={reload} onLeft={() => { setPanel(null); navigate("community"); onChanged(); }} />}
      {panel === "look" && <ChatLookDialog roomId={roomId} roomName={title} onClose={() => setPanel(null)} />}
      {renaming && <NicknameDialog person={renaming} onClose={() => setRenaming(null)} />}
      {panel === "members" && <Members onRename={setRenaming} info={info} me={me} onClose={() => setPanel(null)} onChanged={async () => { await reload(); onChanged(); }} />}
      {panel === "settings" && <RoomSettings info={info} onClose={() => setPanel(null)} onChanged={async (deleted) => { if (deleted) { navigate("community"); onChanged(); return; } await reload(); onChanged(); }} />}
      {panel === "ext" && <BotsInRoom info={info} onClose={() => setPanel(null)} onInfo={setNote} />}
      {panel === "bot" && <BotPanel info={info} botBy={botBy} canBot={canBot} access={acct.me?.agentAccess} onClose={() => setPanel(null)} onChanged={async () => { await reload(); onChanged(); }} onInfo={setNote} />}
    </>
  );
}

/** Add GQ Bot to a chat, choose how it joins in, or ask it to analyse the chat. */
function BotPanel({ info, botBy, canBot, access, onClose, onChanged, onInfo }) {
  const [mode, setMode] = useState(info.bot?.mode || "mention");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [msg, setMsg] = useState(null);
  const hasAccess = !!access?.enabled && (access.sources || []).some((s) => s === "xraydar" || s === "web");
  const act = async (fn) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const save = (on) => act(async () => { await api("POST", `/api/rooms/${info.id}/bot`, { on, mode }); await onChanged(); onInfo(on ? "GQ Bot is in this chat." : "GQ Bot left the chat."); if (!on) onClose(); });
  const analyse = () => act(async () => { const r = await api("POST", `/api/rooms/${info.id}/bot/analyse`); if (r.posted) { onInfo("GQ Bot posted a summary in the chat."); onClose(); } else setResult(r.text); });
  return (
    <Modal title="GQ Bot in this chat" onClose={onClose} width={560}>
      <div className="small">{info.bot
        ? <>GQ Bot is in this chat, added by <b>{botBy}</b>. {info.bot.mode === "all" ? "It reads every message and joins in when it can help." : "It answers when someone writes @GQBot or replies to it."}</>
        : <>Add GQ Bot and it reads this chat: it answers questions about stocks, indices and markets with XRayDar's data and the web, checks figures people quote and can summarise the discussion.</>}</div>
      <div className="stack" style={{ gap: 6 }}>
        <label className="chk"><input type="radio" name="botmode" checked={mode === "mention"} onChange={() => setMode("mention")} disabled={!canBot} /> Answer only when someone writes <b>@GQBot</b> (or replies to it)</label>
        <label className="chk"><input type="radio" name="botmode" checked={mode === "all"} onChange={() => setMode("all")} disabled={!canBot} /> Read every message and join in when it can add something</label>
      </div>
      <div className="small muted">It works on the GQ Agent access of whoever adds it, limited to market data and the web in chats, so nothing from anyone's projects or files is brought into the conversation. Everyone in the chat sees its replies. It never gives buy or sell advice.</div>
      {!canBot && <div className="note small">{info.kind === "room" ? "In a room, only its owner or an admin can add or change GQ Bot." : "Join this conversation to add GQ Bot."}</div>}
      {canBot && !hasAccess && !info.bot && <div className="note small">Your account does not have GQ Agent access to market data or the web yet. Ask an admin to switch it on.</div>}
      <div className="row between wrap">
        <button className="btn" disabled={busy} onClick={analyse} title={info.bot ? "GQ Bot posts the summary in the chat" : "Only you see the summary"}><Ic n="board" /> Analyse this chat</button>
        <span className="row" style={{ gap: 6 }}>
          {info.bot && canBot && <button className="btn ghost" disabled={busy} onClick={() => save(false)}>Remove GQ Bot</button>}
          {canBot && <button className="btn primary" disabled={busy || (!hasAccess && !info.bot)} onClick={() => save(true)}>{info.bot ? "Save" : "Add GQ Bot"}</button>}
        </span>
      </div>
      {busy && <div className="small muted">Working… (an analysis can take up to a minute)</div>}
      {msg && <div className="note warn small">{msg}</div>}
      {result && <div className="card stack" style={{ gap: 4 }}><b className="small">Summary (only you see this)</b><div className="wa-text"><BotText text={result} /></div></div>}
    </Modal>
  );
}

function Thread({ roomId, parent, isBoard, me, canManage, onInfo, canPost, onRead, groupish = true, bot = null, botBy = null, canReact = true, onPresence, jumpTo = null, roomName = "", people = null }) {
  const { msgs, err, more, older, upsert, patch, remove, hide, meta, tags, setTags } = useMessages(roomId, { parent, me });
  const box = useRef(null);
  const stick = useRef(true);
  const [editing, setEditing] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [fwd, setFwd] = useState(null), starred = Wx.useStarred(), [away, setAway] = useState(false);
  const star = SS_CHAT ? { has: starred.has, toggle: (m) => starred.toggle({ id: m.id, room: roomId, roomName, by: m.by, body: String(m.body || "").slice(0, 300), at: m.createdAt || m.at }) } : null;
  useEffect(() => { onPresence?.(meta.presence || null); }, [meta.presence]); // eslint-disable-line react-hooks/exhaustive-deps
  const wanted = useRoute().query.m;
  const jump = (id) => { const el = document.getElementById(`msg-${id}`); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("wa-flash"); setTimeout(() => el.classList.remove("wa-flash"), 1600); } else onInfo("That message is further up: load older messages first."); };
  /** Goes to a message, reading older pages until it is there. */
  const find = async (id) => { for (let i = 0; i < 25; i++) { if (document.getElementById(`msg-${id}`)) return jump(id); if (!(await older())) break; await new Promise((ok) => setTimeout(ok, 60)); } return onInfo("That message could not be found."); };
  useEffect(() => { const id = jumpTo?.id || (wanted ? +wanted : null); if (id && msgs) { stick.current = false; find(id); if (wanted) navigate(`community/${roomId}`); } }, [jumpTo, wanted, !msgs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [msgs, meta.botTyping]);
  useEffect(() => {
    const lastId = msgs?.length ? msgs[msgs.length - 1].id : 0;
    if (lastId) api("POST", `/api/rooms/${roomId}/read`, { lastId }).then(() => { bumpUnread(); onRead?.(); }).catch(() => {});
  }, [msgs, roomId]); // eslint-disable-line react-hooks/exhaustive-deps
  // the "@" button counts the tags that have not been on the screen yet
  const seenTags = () => { const b = box.current?.getBoundingClientRect(); if (b && tags.length) { const l = tags.filter((id) => { const r = document.getElementById(`msg-${id}`)?.getBoundingClientRect(); return !r || r.bottom < b.top + 10 || r.top > b.bottom - 10; }); if (l.length !== tags.length) setTags(l); } };
  useEffect(() => { const t = setTimeout(seenTags, 400); return () => clearTimeout(t); }, [msgs, tags]); // eslint-disable-line react-hooks/exhaustive-deps
  const [delFor, setDelFor] = useState(null); // one message, or the selected ones
  const doDelete = async (scope) => { const l = [delFor].flat().filter(Boolean); setDelFor(null); setPicked(null); for (const m of l) try { await api("DELETE", `/api/messages/${m.id}?scope=${scope}`); if (scope === "me") hide(m.id); else remove(m.id); } catch (e) { onInfo(e.message); break; } };
  const del = (m) => setDelFor(m);
  const [picked, setPicked] = useState(null), chosen = picked ? (msgs || []).filter((m) => picked.includes(m.id) && !m.deleted) : []; // selecting messages: ids, or null
  const sel = SS_CHAT ? { on: !!picked, has: (id) => !!picked?.includes(id), toggle: (id) => setPicked((l) => { const n = l?.includes(id) ? l.filter((x) => x !== id) : [...(l || []), id]; return n.length ? n : null; }) } : null;
  const byOf = (m) => (m.bot ? "GQ Bot" : m.author?.id === me ? "You" : m.author?.name), done = () => setPicked(null);
  useEffect(() => { if (!picked) return undefined; const k = (e) => e.key === "Escape" && setPicked(null); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [picked]);
  const saveEdit = async () => { try { upsert(await api("PATCH", `/api/messages/${editing.id}`, { body: editing.body })); setEditing(null); } catch (e) { onInfo(e.message); } };
  const react = async (m, emoji) => { try { const r = await api("POST", `/api/messages/${m.id}/react`, { emoji }); patch(m.id, { reactions: r.reactions }); } catch (e) { onInfo(e.message); } };
  const rows = [];
  let lastDay = null, lastAuthor = null;
  for (const m of msgs || []) {
    const dk = dayKey(m.createdAt);
    if (dk !== lastDay) { rows.push(<div key={`d${m.id}`} className="wa-day">{dayLabel(m.createdAt)}</div>); lastDay = dk; lastAuthor = null; }
    const who = m.bot ? "bot" : m.author.id;
    rows.push(<Message key={m.id} m={m} me={me} canManage={canManage} reads={meta.reads} showAuthor={groupish && who !== lastAuthor} first={who !== lastAuthor} star={star} sel={sel} onForward={SS_CHAT ? (x) => setFwd([x]) : null} onJump={SS_CHAT ? find : jump}
      onEdit={(x) => setEditing({ id: x.id, body: x.body })} onDelete={del} onInfo={onInfo} onReply={canPost ? setReplyTo : null} onReact={canReact ? react : null} />);
    lastAuthor = who;
  }
  return (
    <>
      {isBoard && <a className="small wa-backlink" href={href(`community/${roomId}`)}>← All topics</a>}
      {delFor && <DeleteDialog m={delFor} me={me} canManage={canManage} onChoose={doDelete} onClose={() => setDelFor(null)} />}
      <div className="wa-msgs" ref={box} onLoadCapture={(e) => { if (stick.current) e.currentTarget.scrollTop = e.currentTarget.scrollHeight; }} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; if (away === stick.current) setAway(!stick.current); seenTags(); }}>
        {bot && <div className="wa-banner"><Ic n="bot" /> GQ Bot is in this chat (added by {botBy}). {bot.mode === "all" ? "It reads every message and joins in when it can help." : "Write @GQBot to ask it something."}</div>}
        <div className="wa-banner lock"><Ic n="lock" /> Only people in this conversation can read it{bot ? ", and GQ Bot" : ""}.</div>
        {err && <div className="note warn">{err}</div>}
        {!msgs ? <div className="wa-empty">Loading…</div> : !msgs.length ? <div className="wa-empty">No messages yet. Say hello 👋</div> : (
          <>
            {more && <div style={{ textAlign: "center" }}><button className="btn sm ghost" onClick={older}>Load older messages</button></div>}
            {rows}
          </>
        )}
        {meta.botTyping && <div className="wa-typing"><Ic n="bot" /> GQ Bot is typing…</div>}
      </div>
      {tags.length > 0 && <button type="button" className={`wa-tagjump ${SS_CHAT && away ? "up" : ""}`} aria-label="Go to the message where you are tagged" title="You are tagged" onClick={() => { stick.current = false; const id = tags[0]; setTags(tags.slice(1)); find(id); }}>@{tags.length > 1 && <span className="wa-badge">{tags.length}</span>}</button>}
      {SS_CHAT && away && <button type="button" className="wx-down" aria-label="Newest messages" onClick={() => { const b = box.current; b.scrollTo({ top: b.scrollHeight, behavior: "smooth" }); }}><Wx.Chevron /></button>}
      {fwd && <Wx.ForwardDialog list={fwd} onClose={() => setFwd(null)} onInfo={onInfo} onDone={done} />}
      {picked && <Wx.SelectBar n={chosen.length} onClose={done} acts={[
        canPost && chosen.length === 1 && [Wx.ICONS.Reply, "Reply", () => { setReplyTo(chosen[0]); done(); }],
        [Wx.ICONS.Star, "Star", () => { chosen.filter((m) => !star.has(m.id)).forEach((m) => star.toggle({ ...m, by: byOf(m), body: m.body || m.attachments?.[0]?.name || "Attachment" })); done(); onInfo("Starred."); }],
        [Wx.ICONS.Copy, "Copy", () => { const l = chosen.filter((m) => m.body); copyText(l.length === 1 ? l[0].body : l.map((m) => `${byOf(m)}: ${m.body}`).join("\n")).then((ok) => onInfo(ok && l.length ? "Copied." : "Nothing to copy.")); done(); }],
        chosen.every((m) => m.attachments?.[0]?.type !== "call") && [Wx.ICONS.Forward, "Forward", () => setFwd(chosen)], [Wx.ICONS.Trash2, "Delete", () => setDelFor(chosen)]]} />}
      {canPost && <Composer roomId={roomId} isBoard={isBoard} parentId={parent} onInfo={onInfo} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} botOn={!!bot} people={people}
        onSent={(m) => { if (SS_CHAT) chatSound("send"); stick.current = true; setReplyTo(null); upsert(m); }} />}
      {editing && (
        <Modal title="Edit message" onClose={() => setEditing(null)}>
          <textarea rows={4} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} maxLength={8000} />
          <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" onClick={saveEdit}>Save</button></div>
        </Modal>
      )}
    </>
  );
}

function BoardTopics({ roomId, me, canManage, onInfo }) {
  const { msgs, err, upsert, remove, hide } = useMessages(roomId, { threads: true, me });
  const [delFor, setDelFor] = useState(null);
  const [writing, setWriting] = useState(false);
  const doDelete = async (scope) => { const m = delFor; setDelFor(null); if (!m) return; try { await api("DELETE", `/api/messages/${m.id}?scope=${scope}`); if (scope === "me") hide(m.id); else remove(m.id); } catch (e) { onInfo(e.message); } };
  const del = (m) => setDelFor(m);
  return (
    <>
      <div className="row between"><span className="small muted">Topics, newest activity first</span><button className="btn sm primary" onClick={() => setWriting(!writing)}>{writing ? "Cancel" : "+ New topic"}</button></div>
      {delFor && <DeleteDialog m={delFor} me={me} canManage={canManage} topic onChoose={doDelete} onClose={() => setDelFor(null)} />}
      {writing && <Composer roomId={roomId} isBoard onInfo={onInfo} onSent={(m) => { setWriting(false); upsert({ ...m, replies: 0 }); navigate(`community/${roomId}/${m.id}`); }} />}
      {err && <div className="note warn">{err}</div>}
      <div className="msg-list topics">
        {!msgs ? <Empty>Loading…</Empty> : !msgs.filter((m) => !m.deleted).length ? <Empty>No topics yet. Start the first one.</Empty>
          : msgs.filter((m) => !m.deleted).map((m) => <Message key={m.id} m={m} me={me} canManage={canManage} compact onEdit={() => navigate(`community/${roomId}/${m.id}`)} onDelete={del} onInfo={onInfo} onOpenThread={(x) => navigate(`community/${roomId}/${x.id}`)} />)}
      </div>
    </>
  );
}

function Members({ info, me, onClose, onChanged, onRename }) {
  const { name: nick } = useNicknames();
  const [add, setAdd] = useState([]);
  const [msg, setMsg] = useState(null);
  const canAdd = info.canManage || (info.kind === "group" && info.myRole);
  const act = async (fn) => { try { await fn(); setMsg(null); await onChanged(); } catch (e) { setMsg(e.message); } };
  return (
    <Modal title={`People in ${info.name}`} onClose={onClose}>
      <div className="qt-list">{info.members.map((m) => (
        <div key={m.id} className="it">
          <span>{nick(m.id, m.name)}{nick(m.id, m.name) !== m.name && <span className="small muted"> ({m.name})</span>}{m.id === me ? " (you)" : ""} {m.role !== "member" && <Badge>{m.role}</Badge>}</span>
          <span className="row" style={{ gap: 4 }}>
            {info.myRole === "owner" && m.id !== me && m.role !== "owner" && <button className="btn sm ghost" onClick={() => act(() => api("PATCH", `/api/rooms/${info.id}/members/${m.id}`, { role: m.role === "admin" ? "member" : "admin" }))}>{m.role === "admin" ? "Remove admin" : "Make admin"}</button>}
            {info.canManage && m.id !== me && m.role !== "owner" && <button className="btn sm ghost" onClick={() => act(() => api("DELETE", `/api/rooms/${info.id}/members/${m.id}`))}>Remove</button>}
            {m.id !== me && <button className="btn sm ghost" onClick={() => onRename({ id: m.id, name: m.name })}>Nickname</button>}
            {m.id !== me && <button className="btn sm ghost" onClick={async () => { const r = await api("POST", "/api/rooms/dm", { userId: m.id }); onClose(); navigate(`community/${r.id}`); }}>Message</button>}
          </span>
        </div>
      ))}</div>
      {canAdd && <><div className="small muted">Add people</div><PeoplePicker value={add} onChange={setAdd} />{add.length > 0 && <button className="btn primary" onClick={() => act(async () => { await api("POST", `/api/rooms/${info.id}/members`, { userIds: add.map((p) => p.id) }); setAdd([]); })}>Add {add.length}</button>}</>}
      {info.myRole && <button className="btn sm ghost" onClick={() => { if (confirm(`Leave ${info.name}?`)) act(async () => { await api("DELETE", `/api/rooms/${info.id}/members/${me}`); onClose(); navigate("community"); }); }}>Leave</button>}
      {msg && <div className="note warn">{msg}</div>}
    </Modal>
  );
}

function RoomSettings({ info, onClose, onChanged }) {
  const [name, setName] = useState(info.name || "");
  const [desc, setDesc] = useState(info.description || "");
  const [vis, setVis] = useState(info.visibility);
  const [msg, setMsg] = useState(null);
  const save = async () => { try { await api("PATCH", `/api/rooms/${info.id}`, { name, description: desc, visibility: vis }); await onChanged(false); onClose(); } catch (e) { setMsg(e.message); } };
  const del = async () => { if (!confirmTwice(`Delete ${info.name} and every message in it? This cannot be undone.`)) return; try { await api("DELETE", `/api/rooms/${info.id}`); onClose(); await onChanged(true); } catch (e) { setMsg(e.message); } };
  return (
    <Modal title={`Settings: ${info.name}`} onClose={onClose}>
      <label className="stack" style={{ gap: 4 }}><span className="small muted">Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></label>
      <label className="stack" style={{ gap: 4 }}><span className="small muted">Description</span><textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} /></label>
      {info.kind !== "group" && <label className="row" style={{ gap: 8 }}><span className="small muted">Who can find and read it</span><select value={vis} onChange={(e) => setVis(e.target.value)}><option value="public">Everyone on {SS_CHAT ? CHAT_NAME : "XRayDar"}</option><option value="private">Only invited people</option></select></label>}
      <div className="row between"><button className="btn sm ghost" onClick={del} disabled={info.myRole !== "owner"} title={info.myRole !== "owner" ? "Only the owner can delete it" : ""}>Delete</button><button className="btn primary" onClick={save}>Save</button></div>
      {msg && <div className="note warn">{msg}</div>}
    </Modal>
  );
}

// ---------------------------------------------------------------- the page
function NewConversation({ kind, onClose, onCreated }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [vis, setVis] = useState("public");
  const [people, setPeople] = useState([]);
  const [msg, setMsg] = useState(null);
  const create = async () => {
    try {
      if (kind === "dm") { if (!people[0]) { setMsg("Choose a person."); return; } onCreated(await api("POST", "/api/rooms/dm", { userId: people[0].id })); return; }
      onCreated(await api("POST", "/api/rooms", { kind, name, description: desc, visibility: vis, members: people.map((p) => p.id) }));
    } catch (e) { setMsg(e.message); }
  };
  // GQ Chat: a press on a person opens the chat, nothing else to press
  const pick = (v) => { setPeople(kind === "dm" ? v.slice(-1) : v); if (SS_CHAT && kind === "dm" && v.length) api("POST", "/api/rooms/dm", { userId: v[v.length - 1].id }).then(onCreated).catch((e) => setMsg(e.message)); };
  const title = SS_CHAT && kind === "dm" ? "New message" : SS_CHAT && kind === "group" ? "New group" : { room: "New chat room", board: "New message board", group: "New group chat", dm: "New direct message" }[kind];
  return (
    <Modal title={title} onClose={onClose}>
      {kind !== "dm" && <label className="stack" style={{ gap: 4 }}><span className="small muted">Name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus /></label>}
      {(kind === "room" || kind === "board") && <>
        <label className="stack" style={{ gap: 4 }}><span className="small muted">What is it about? (optional)</span><input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} /></label>
        <label className="row" style={{ gap: 8 }}><span className="small muted">Who can find and read it</span><select value={vis} onChange={(e) => setVis(e.target.value)}><option value="public">Everyone on {SS_CHAT ? CHAT_NAME : "XRayDar"}</option><option value="private">Only invited people</option></select></label>
      </>}
      <div className="small muted">{kind === "dm" ? "Who do you want to message?" : SS_CHAT ? "Add people" : "Invite people (optional)"}</div>
      <PeoplePicker value={kind === "dm" ? people.slice(0, 1) : people} onChange={pick} />
      {!(SS_CHAT && kind === "dm") && <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" onClick={create}>{kind === "dm" ? "Open conversation" : "Create"}</button></div>}
      {msg && <div className="note warn">{msg}</div>}
    </Modal>
  );
}

/** Shrink a picked photo to a square JPEG of 256 px (about 25 KB; it also fills the screen of a call) before it is sent. */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const s = Math.min(img.width, img.height), x = (img.width - s) / 2, y = (img.height - s) / 2;
      c.getContext("2d").drawImage(img, x, y, s, s, 0, 0, 256, 256);
      URL.revokeObjectURL(img.src); resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("That file is not a picture."));
    img.src = URL.createObjectURL(file);
  });
}
/** Your GQ Chat profile: what others see (name, @username, photo) and a private phone number to be found by. */
function ProfileDialog({ me, profile, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ displayName: me.displayName || "", username: profile?.username || "", phone: profile?.phone || "", avatar: undefined }));
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const shown = f.avatar !== undefined ? f.avatar : avatarUrl(me.id, profile?.avatarV);
  const take = async (e) => { const file = e.target.files?.[0]; e.target.value = ""; if (!file) return; try { const avatar = await shrinkPhoto(file); setF((x) => ({ ...x, avatar })); } catch (er) { setMsg(er.message); } };
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const body = { displayName: f.displayName, username: f.username, phone: f.phone };
      if (f.avatar !== undefined) body.avatar = f.avatar;
      await api("PATCH", "/api/me", body); onSaved?.(); onClose();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Your profile" onClose={onClose}>
      <div className="row" style={{ gap: 12, alignItems: "center" }}>
        <Avatar name={f.displayName} id={me.id} size={72} photo={shown} />
        <span className="stack" style={{ gap: 4 }}>
          <label className="btn sm">Choose a photo<input type="file" accept="image/*" hidden onChange={take} /></label>
          {SS_CHAT && /android|iphone|ipad/i.test(navigator.userAgent) && <label className="btn sm">Take a selfie<input type="file" accept="image/*" capture="user" hidden onChange={take} /></label>}
          {shown && <button className="btn sm ghost" onClick={() => setF({ ...f, avatar: null })}>Remove photo</button>}
        </span>
      </div>
      <label className="stack" style={{ gap: 3 }}><span className="small muted">Name others see</span><input value={f.displayName} maxLength={40} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></label>
      <label className="stack" style={{ gap: 3 }}><span className="small muted">Username (unique, like Telegram: others can find you by @username without your email)</span>
        <span className="row" style={{ gap: 4 }}><span className="mono">@</span><input value={f.username} maxLength={32} placeholder="e.g. ravi_k" onChange={(e) => setF({ ...f, username: e.target.value.replace(/^@/, "") })} /></span></label>
      <label className="stack" style={{ gap: 3 }}><span className="small muted">{SS_CHAT ? "Number (optional, real or made up, never shown to anyone; people can find you by it)" : "Phone number (optional, private: never shown to anyone; someone who types your exact number can find you)"}</span><input value={f.phone} placeholder={SS_CHAT ? "e.g. +999 1234 5678" : "+91 98765 43210"} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      <div className="small muted">Your email is never shown to other people.</div>
      {msg && <div className="note warn">{msg}</div>}
      <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button></div>
    </Modal>
  );
}

const FILTERS = [["all", "All"], ["unread", "Unread"], ["dm", "Direct"], ["group", "Groups"], ["room", "Rooms"], ["board", "Boards"], ...(SS_CHAT ? [] : [["bot", "With GQ Bot"]])];
export default function Community() {
  const acct = useAccount();
  const route = useRoute();
  const roomId = route.args[0] || null;
  const threadId = route.args[1] ? Number(route.args[1]) : null;
  const browse = route.query.browse || null;
  const view = route.query.view === "shared" ? "shared" : "chat";
  const [rooms, setRooms] = useState(null);
  const [pub, setPub] = useState(null);
  const [err, setErr] = useState(null);
  const [creating, setCreating] = useState(null);
  const [newMenu, setNewMenu] = useState(false);
  const [tgOpen, setTgOpen] = useState(false);
  const [botsOpen, setBotsOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [chip, setChip] = useState("all");
  const [lookOpen, setLookOpen] = useState(false);
  const { style: lookCss } = useChatLook(roomId), { name: nick } = useNicknames();
  const [profileOpen, setProfileOpen] = useState(false);
  const [myProfile, setMyProfile] = useState(null);
  useEffect(() => { if (acct.me) api("GET", "/api/me/profile").then(setMyProfile).catch(() => {}); }, [acct.me, profileOpen]);
  const refresh = useCallback(() => api("GET", "/api/rooms").then(setRooms).catch((e) => setErr(e.message)), []);
  useEffect(() => { if (acct.me) { refresh(); const t = setInterval(() => { if (!document.hidden) refresh(); }, SS_CHAT ? 4_000 : 10_000), off = SS_CHAT ? onNews(refresh) : null; return () => { clearInterval(t); off?.(); }; } return undefined; }, [acct.me, refresh]);
  useEffect(() => { if (browse && acct.me) api("GET", `/api/rooms/public?kind=${browse}`).then(setPub).catch((e) => setErr(e.message)); }, [browse, acct.me]);

  if (!SERVER_ON || !acct.me) return <>{!CHAT_ONLY && <PageHead title={CHAT_NAME} />}<Empty>{SERVER_ON ? "Sign in to join rooms, boards and chats." : "Chat needs the GQ server, which is not connected on this copy of the app."}</Empty></>;
  const me = acct.me.id;
  const visible = (rooms || []).filter((r) => (!filter || `${r.name || ""} ${nick(r.with?.id, "")}`.toLowerCase().includes(filter.toLowerCase()))
    && (chip === "all" || (chip === "unread" ? r.unread > 0 : chip === "bot" ? !!r.bot : r.kind === chip)));
  if (SS_CHAT) return <PhoneApp {...{ acct, me, route, roomId, threadId, browse, rooms, pub, err, refresh, filter, setFilter, chip, setChip, lookCss, nick, myProfile, setProfileOpen, setCreating, setLookOpen }} dialogs={<>
    {lookOpen && <ChatLookDialog onClose={() => setLookOpen(false)} />}
    {profileOpen && <ProfileDialog me={acct.me} profile={myProfile} onClose={() => setProfileOpen(false)} onSaved={() => acct.refreshMe?.()} />}
    {creating && <NewConversation kind={creating} onClose={() => setCreating(null)} onCreated={(r) => { setCreating(null); refresh(); navigate(`community/${r.id}`); }} />}</>} />;
  const totalUnread = (rooms || []).reduce((a, r) => a + (r.unread || 0), 0);
  return (
    <>
      {!CHAT_ONLY && <PageHead title={CHAT_NAME} sub="Chat one-to-one or in groups, talk markets in rooms and on boards, share charts, screens, watchlists and files, and add GQ Bot or your own bots to any chat." />}
      {err && <div className="note warn">{err}</div>}
      {!CHAT_ONLY && <Tabs value={view} onChange={(v) => navigate("community", v === "shared" ? { view: "shared" } : {})} tabs={[{ value: "chat", label: `Chats${totalUnread ? ` (${totalUnread})` : ""}` }, { value: "shared", label: "Shared items" }]} />}
      {view === "shared" && !CHAT_ONLY ? <SharedItems /> : <div className={`wa ${roomId || browse ? "has-room" : ""}`}>
        <aside className="wa-side">
          <div className="wa-side-head">
            <span className="row" style={{ gap: 8 }}><button type="button" className="wa-me" onClick={() => setProfileOpen(true)} title="Your profile: name, @username, phone, photo"><Avatar name={acct.me.displayName || acct.me.name} id={me} size={34} photo={avatarUrl(me, myProfile?.avatarV)} /></button><b>Chats</b></span>
            <span className="row" style={{ gap: 2, position: "relative" }}>
              <a className="wa-icon" href={href("community", { browse: "room" })} title="Browse public rooms"><Ic n="globe" /></a>
              <a className="wa-icon" href={href("community", { browse: "board" })} title="Browse message boards"><Ic n="board" /></a>
              {!SS_CHAT && <button className="wa-icon" title="Message to Telegram" onClick={() => setTgOpen(true)}><TelegramIcon size={20} /></button>}
              {!SS_CHAT && <button className="wa-icon" title="My bots: connect your own bot (Grok or any other)" onClick={() => setBotsOpen(true)}><Ic n="plug" /></button>}
              <button className="wa-icon" title="Chat look: wallpaper, letter size and typeface" onClick={() => setLookOpen(true)}><Ic n="palette" /></button>
              <button className="wa-icon" title="New chat" onClick={() => setNewMenu(!newMenu)}><Ic n="pen" /></button>
              {newMenu && <div className="wa-pop wa-menu" style={{ top: 36, right: 0, left: "auto", bottom: "auto" }} onMouseLeave={() => setNewMenu(false)}>
                {[...(SS_CHAT ? [] : [["tg", "✈ Message to Telegram"]]), ["dm", "New message"], ["group", "New group"], ["room", "# New room"], ["board", "New board"]].map(([k, l]) => <button key={k} type="button" onClick={() => { setNewMenu(false); if (k === "tg") setTgOpen(true); else setCreating(k); }}>{k === "tg" ? <><TelegramIcon size={14} /> Message to Telegram</> : l}</button>)}
              </div>}
            </span>
          </div>
          <div className="wa-search"><span><Ic n="search" /></span><input placeholder="Search chats" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
          <div className="wa-chips">{FILTERS.map(([k, l]) => <button key={k} type="button" className={`wa-chip ${chip === k ? "on" : ""}`} onClick={() => setChip(k)}>{l}</button>)}</div>
          <div className="wa-list">
            {!rooms ? <div className="small muted" style={{ padding: 12 }}>Loading…</div> : visible.map((r) => (
              <a key={r.id} href={href(`community/${r.id}`)} className={`wa-item ${r.id === roomId ? "active" : ""}`}>
                <Avatar name={nick(r.with?.id, r.name)} id={r.with?.id || r.id} kind={r.kind === "dm" ? null : r.kind} size={46} photo={r.kind === "dm" ? avatarUrl(r.with?.id, r.with?.avatarV) : null} />
                <span className="mid">
                  <span className="top"><span className="name">{nick(r.with?.id, r.name)}{r.bot ? " 🤖" : ""}</span><span className={`time ${r.unread ? "new" : ""}`}>{listTime(r.last?.at || r.lastMsgAt)}</span></span>
                  <span className="prev"><span>{r.last ? `${r.last.mine ? "You: " : r.last.by && r.kind !== "dm" ? `${nick(r.last.byId, r.last.by)}: ` : r.last.bot ? "🤖 " : ""}${r.last.body}` : KIND_LABEL[r.kind]}</span>{r.tagged && <span className="wa-badge" title="You are tagged">@</span>}{r.unread > 0 && <span className="wa-badge">{r.unread > 99 ? "99+" : r.unread}</span>}</span>
                </span>
              </a>
            ))}
            {rooms && !visible.length && <div className="small muted" style={{ padding: 12 }}>{rooms.length ? "Nothing matches." : "No conversations yet. Press ✎ to start one, or browse public rooms 🌐 and boards 📋."}</div>}
          </div>
        </aside>
        <section className="wa-main" style={lookCss}>
          {browse && !roomId ? (
            <div className="stack" style={{ padding: 12, overflow: "auto" }}>
              <div className="row between"><b>Public {browse === "board" ? "boards" : "rooms"}</b><a className="btn sm ghost" href={href("community")}>Close</a></div>
              {!pub ? <Empty>Loading…</Empty> : !pub.length ? <Empty>None yet. Create the first one.</Empty> : pub.map((r) => (
                <div key={r.id} className="wa-item">
                  <Avatar name={r.name} id={r.id} kind={r.kind} size={42} />
                  <span className="mid"><b>{r.name}</b><span className="small muted">{r.members} {r.members === 1 ? "member" : "members"}{r.description ? ` · ${r.description}` : ""}</span></span>
                  <span className="row" style={{ gap: 4 }}><a className="btn sm" href={href(`community/${r.id}`)}>Open</a>{!r.myRole && <button className="btn sm primary" onClick={async () => { await api("POST", `/api/rooms/${r.id}/join`); refresh(); navigate(`community/${r.id}`); }}>Join</button>}</span>
                </div>
              ))}
            </div>
          ) : roomId ? <Conversation key={roomId} roomId={roomId} threadId={threadId} me={me} onChanged={refresh} />
            : <div className="wa-empty"><Film scene="chat" /><h2>{CHAT_ONLY ? CHAT_NAME : "GQ XRayDar chat"}</h2><div className="small">{SS_CHAT ? "Pick a chat on the left, or press the pen for a new message or group." : <>Pick a chat on the left, or press ✎ for a new message or group. Add 🤖 GQ Bot to any chat and it answers market questions, checks figures and summarises the discussion.</>}</div></div>}
        </section>
      </div>}
      {lookOpen && <ChatLookDialog onClose={() => setLookOpen(false)} />}
      {tgOpen && <TelegramDirectDialog onClose={() => setTgOpen(false)} />}
      {botsOpen && <MyBots onClose={() => setBotsOpen(false)} />}
      {profileOpen && <ProfileDialog me={acct.me} profile={myProfile} onClose={() => setProfileOpen(false)} onSaved={() => acct.refreshMe?.()} />}
      {creating && <NewConversation kind={creating} onClose={() => setCreating(null)} onCreated={(r) => { setCreating(null); refresh(); navigate(`community/${r.id}`); }} />}
    </>
  );
}

// ---------------------------------------------------------------- GQ Chat, the separate app: list, chat and settings as on a phone messenger
function ChatRow({ r, active, nick, prefs }) {
  const [at, setAt] = useState(null), hold = Wx.useHold(setAt), K = Wx.ICONS, dm = r.kind === "dm", on = (k) => prefs[k].includes(r.id);
  return <>
    <a {...hold} href={href(`community/${r.id}`)} className={`wa-item ${active ? "active" : ""}`}>
      <Avatar name={nick(r.with?.id, r.name)} id={r.with?.id || r.id} kind={dm ? null : r.kind} size={50} photo={dm ? avatarUrl(r.with?.id, r.with?.avatarV) : null} />
      <span className="mid">
        <span className="top"><span className="name">{nick(r.with?.id, r.name)}</span><span className={`time ${r.unread ? "new" : ""}`}>{listTime(r.last?.at || r.lastMsgAt)}</span></span>
        <span className="prev"><span>{r.last ? `${r.last.mine ? "You: " : r.last.by && !dm ? `${nick(r.last.byId, r.last.by)}: ` : ""}${r.last.body}` : KIND_LABEL[r.kind]}</span><span className="wx-marks">{on("muted") && <K.BellOff size={16} aria-label="Muted" />}{on("pinned") && <K.Pin size={16} aria-label="Pinned" />}{r.tagged && <span className="wa-badge" title="You are tagged" aria-label="You are tagged">@</span>}{r.unread > 0 && <span className="wa-badge">{r.unread > 99 ? "99+" : r.unread}</span>}</span></span>
      </span>
    </a>
    {at && <Wx.PopMenu at={at} onClose={() => setAt(null)} items={[
      [on("pinned") ? K.PinOff : K.Pin, on("pinned") ? "Unpin chat" : "Pin chat", () => prefs.toggle("pinned", r.id)],
      [on("muted") ? K.Bell : K.BellOff, on("muted") ? "Unmute" : "Mute notifications", () => prefs.toggle("muted", r.id)],
      [K.Archive, on("archived") ? "Move out of archive" : "Archive chat", () => prefs.toggle("archived", r.id)]]} />}
  </>;
}
function PhoneApp({ acct, me, route, roomId, threadId, browse, rooms, pub, err, refresh, filter, setFilter, chip, setChip, lookCss, nick, myProfile, setProfileOpen, setCreating, setLookOpen, dialogs }) {
  const prefs = Wx.useChatPrefs(), notify = useNotify(acct.me), inst = useInstall(), [menu, setMenu] = useState(null), [stars, setStars] = useState(false), [asked, setAsked] = usePersistent("chat.askedNotify", false);
  const all = rooms || [], kindOf = (id) => all.find((r) => r.id === id)?.kind, q = route.query.tab;
  const tab = q || (browse === "room" ? "rooms" : browse === "board" ? "boards" : roomId && window.innerWidth > 760 ? { room: "rooms", board: "boards" }[kindOf(roomId)] || "chats" : "chats");
  const want = { rooms: ["room"], boards: ["board"] }[tab] || ["dm", "group"], arch = tab === "archived", low = filter.trim().toLowerCase();
  const list = all.filter((r) => want.includes(r.kind) && prefs.archived.includes(r.id) === arch && (!low || `${r.name || ""} ${nick(r.with?.id, "")}`.toLowerCase().includes(low)) && (tab !== "chats" || chip === "all" || (chip === "unread" ? r.unread > 0 : r.kind === chip)))
    .sort((a, b) => prefs.pinned.includes(b.id) - prefs.pinned.includes(a.id));
  const archived = all.filter((r) => prefs.archived.includes(r.id)), open = all.filter((r) => r.unread > 0 && !prefs.archived.includes(r.id)), unread = { chats: open.filter((r) => r.kind === "dm" || r.kind === "group").length, rooms: open.filter((r) => r.kind === "room").length, boards: open.filter((r) => r.kind === "board").length };
  const late = useLatePhone(notify.on === true), [lateSeen, setLateSeen] = usePersistent("chat.lateSeen", false);
  useEffect(() => { if (rooms) clearNotes(rooms.filter((r) => r.unread > 0).map((r) => r.id)); }, [rooms]);
  const title = { chats: CHAT_NAME, rooms: "Rooms", boards: "Boards", settings: "Settings", archived: "Archived", calls: "Calls" }[tab] || CHAT_NAME, avatar = <Avatar name={acct.me.displayName || acct.me.name} id={me} size={58} photo={avatarUrl(me, myProfile?.avatarV)} />;
  const others = Wx.usePeople(tab === "chats" ? filter : "").filter((p) => !list.some((r) => r.with?.id === p.id));
  const talk = async (p) => { try { const r = await api("POST", "/api/rooms/dm", { userId: p.id }); setFilter(""); refresh(); navigate(`community/${r.id}`); } catch (e) { window.alert(e.message); } };
  const seen = useRef(null); // a message in another chat, while the app is open
  useEffect(() => { const f = () => { if (document.hidden) seen.current = null; }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []); // what came while the app was away was announced by the phone: no second sound on opening
  useEffect(() => { if (!rooms || document.hidden) return; const was = seen.current, now = new Map(rooms.map((r) => [r.id, r.unread || 0])); seen.current = now; if (was && !document.hidden && rooms.some((r) => r.id !== roomId && r.unread > (was.get(r.id) || 0) && (!Wx.isMuted(r.id) || r.tagged) && !r.last?.mine)) ring(); }, [rooms, roomId]);
  const K = Wx.ICONS, opens = (e) => { const b = e.currentTarget.getBoundingClientRect(); setMenu({ x: b.right - 210, y: b.bottom + 4 }); };
  return (
    <div className={`wa wx ${roomId || browse ? "has-room" : ""}`}>
      <Calls.CallCenter me={me} nick={nick} face={(p, size) => <Avatar name={nick(p.id, p.name)} id={p.id} size={size} photo={avatarUrl(p.id, p.avatarV)} />} />
      <Wx.WxNav tab={arch ? "chats" : tab} unread={unread} />
      <aside className="wa-side">
        <div className="wa-side-head"><span className="row" style={{ gap: 4 }}>{arch && <a className="wa-icon" href={href("community")} aria-label="Back"><Wx.HeadBack /></a>}<b className={tab === "chats" ? "wx-title" : ""}>{title}</b></span>
          {tab !== "settings" && <button className="wa-icon" aria-label="More" onClick={opens}><Ic n="more" /></button>}</div>
        {menu && <Wx.PopMenu at={menu} onClose={() => setMenu(null)} items={menu.plus ? [[K.MessageSquarePlus, "New message", () => setCreating("dm")], [K.UsersRound, "New group", () => setCreating("group")], [K.Hash, "New room", () => setCreating("room")]] : [[null, "New message", () => setCreating("dm")], [null, "New group", () => setCreating("group")], [null, "New room", () => setCreating("room")], [null, "New board", () => setCreating("board")], [null, "Starred messages", () => setStars(true)], [null, "Settings", () => navigate("community", { tab: "settings" })]]} />}
        {err && <div className="note warn">{err}</div>}
        {tab === "settings" ? <Wx.WxSettings acct={acct} avatar={avatar} notify={notify} install={inst.installed ? null : inst.ask ? inst.run : () => { window.location.href = "/install"; }} onProfile={() => setProfileOpen(true)} onLook={() => setLookOpen(true)} onStarred={() => setStars(true)} /> : tab === "calls" ? <Calls.CallsTab nick={nick} face={(p, size) => <Avatar name={nick(p.id, p.name)} id={p.id} size={size} photo={avatarUrl(p.id, p.avatarV)} />} /> : <>
          <div className="wa-search"><span><Ic n="search" /></span><input placeholder="Search chats and people" aria-label="Search chats and people" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
          {tab === "chats" && <div className="wa-chips">{[["all", "All"], ["unread", "Unread"], ["dm", "Direct"], ["group", "Groups"]].map(([k, l]) => <button key={k} type="button" className={`wa-chip ${chip === k ? "on" : ""}`} onClick={() => setChip(k)}>{l}</button>)}</div>}
          <div className="wa-list">
            {late && !lateSeen && tab === "chats" && <div className="wx-ask"><K.Bell size={24} aria-hidden /><span><b>Your phone delays the notifications</b><small>Open the phone&apos;s Settings, Apps, Chrome, Battery, and choose Unrestricted. Do the same for GQ Chat if it is in that list.</small></span><button type="button" className="btn primary sm" onClick={() => setLateSeen(true)}>Done</button></div>}
            {notify.on === false && !asked && tab === "chats" && <div className="wx-ask"><K.Bell size={24} aria-hidden /><span><b>Turn on notifications</b><small>See new messages at once, and an unread mark on the app&apos;s icon.</small></span><button type="button" className="btn primary sm" onClick={notify.toggle}>Turn on</button><button type="button" className="wa-icon" aria-label="Not now" onClick={() => setAsked(true)}>✕</button></div>}
            {(tab === "rooms" || tab === "boards") && <a className="wx-line" href={href("community", { tab, browse: tab === "rooms" ? "room" : "board" })}><Ic n="globe" /> Find public {tab}</a>}
            {tab === "chats" && archived.length > 0 && !low && <a className="wx-line" href={href("community", { tab: "archived" })}><K.Archive size={20} aria-hidden /> Archived <span>{archived.length}</span></a>}
            {!rooms ? <div className="muted" style={{ padding: 20 }}>Loading…</div> : list.map((r) => <ChatRow key={r.id} r={r} active={r.id === roomId} nick={nick} prefs={prefs} />)}
            {others.length > 0 && <><h3 className="wx-h3">People on {CHAT_NAME}</h3>{others.map((p) => <button key={p.id} type="button" className="wa-item wx-person" onClick={() => talk(p)}><Avatar name={nick(p.id, p.name)} id={p.id} size={50} photo={avatarUrl(p.id, p.avatarV)} /><span className="mid"><b className="name">{nick(p.id, p.name)}</b><span className="prev">Tap to message</span></span></button>)}</>}
            {rooms && !list.length && !others.length && <div className="wx-none">{low || chip !== "all" ? "No chats found." : arch ? "No archived chats." : tab === "chats" ? "No chats yet. Press the green button to start one." : `No ${tab} yet.`}</div>}
          </div>
          {!arch && <button type="button" className="wx-fab" aria-label="New chat" title="New chat" onClick={(e) => { if (tab !== "chats") return setCreating(tab === "rooms" ? "room" : "board"); const b = e.currentTarget.getBoundingClientRect(); return setMenu({ x: b.right - 210, y: b.top - 210, plus: true }); }}><Ic n="newchat" /></button>}
        </>}
      </aside>
      <section className="wa-main" style={lookCss}>
        {browse && !roomId ? <>
          <div className="wa-head"><a className="wa-icon" href={href("community", { tab })} aria-label="Back"><Wx.HeadBack /></a><div className="who"><b>Public {tab}</b></div></div>
          <div className="wx-pub">{!pub ? "Loading…" : !pub.length ? "None yet. Create the first one." : pub.map((r) => <div key={r.id} className="wa-item"><Avatar name={r.name} id={r.id} kind={r.kind} size={46} /><span className="mid"><b>{r.name}</b><span className="small muted">{r.members} {r.members === 1 ? "member" : "members"}{r.description ? ` · ${r.description}` : ""}</span></span>
            <button className="btn sm primary" onClick={async () => { if (!r.myRole) await api("POST", `/api/rooms/${r.id}/join`); refresh(); navigate(`community/${r.id}`); }}>{r.myRole ? "Open" : "Join"}</button></div>)}</div></>
          : roomId ? <Conversation key={roomId} roomId={roomId} threadId={threadId} me={me} onChanged={refresh} />
            : <div className="wa-empty"><img src="/icons/icon-192.png" width="84" height="84" alt="" /><h2>{CHAT_NAME}</h2><div>Pick a chat on the left to read it here.</div></div>}
      </section>
      <Wx.PhotoViewer />
      {stars && <Wx.StarredDialog onClose={() => setStars(false)} />}
      {notify.msg && <div className="wa-toast ss-toast" role="status">{notify.msg}</div>}
      {dialogs}
    </div>
  );
}
