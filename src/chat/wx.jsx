// GQ Chat, the separate app (Shankar Sir, 30 Dec 2026): everything where people who use a phone messenger look for it. The chat itself is Community.jsx;
// here are the parts only this app has: the bar at the bottom, Settings, voice messages, the attachment sheet, the menu of a message, forwarding.
// The name, the icon, the drawings of the wallpaper and the symbols are our own: it works like the messengers people know, and is not made to pass for one.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Archive, ArrowLeft, Eye, EyeOff, Bell, BellOff, Camera, ChevronDown, ChevronRight, Copy, Download, FileText, Forward, Hash, Image as Picture, KeyRound, LogOut, Phone, Video, MessageSquareText, Mic, Moon, Pause, Pencil, Pin, PinOff, Play, Reply, Search, SendHorizontal, Settings as Gear, Star, StarOff, Trash2, Volume2, UserRoundPlus, UsersRound, UserRoundMinus, ShieldCheck, ShieldOff, MessageSquarePlus, Info,  ClipboardList, Type, UserRound, Check, CheckCheck, Smartphone, Music2, BellRing, ListChecks, X as Close } from "lucide-react";
import { api, auth } from "../lib/server.js";
import { fileUrl, downloadFile } from "../lib/community.js";
import { usePersistent } from "../lib/storage.js";
import { FONT_SIZES, getFontSize, setFontSize } from "../lib/fontSize.js";
import { navigate } from "../lib/router.js";
import { Modal, PeoplePicker } from "../components/Share.jsx";
import { chatSound, TONES, tryTone } from "./wxSound.js";
import { RINGTONES, saveOwn, startRing, stopRing } from "./ringtone.js";
import { THEME_KEY } from "../lib/chatOnly.js";

const I = ({ i, s = 24, w = 1.9 }) => { const X = i; return <X size={s} strokeWidth={w} aria-hidden />; };
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// ---------------------------------------------------------------- pinned, muted, archived chats; starred messages
const EMPTY = { pinned: [], muted: [], archived: [] };
export const isMuted = (id) => { try { return !!JSON.parse(localStorage.getItem("gqta.v1.chat.prefs") || "{}")?.muted?.includes(id); } catch { return false; } };
export function useChatPrefs() {
  const [p, setP] = usePersistent("chat.prefs", EMPTY), v = { ...EMPTY, ...(p || {}) };
  const toggle = (k, id) => setP((x) => { const o = { ...EMPTY, ...(x || {}) }, on = o[k].includes(id); return { ...o, [k]: on ? o[k].filter((i) => i !== id) : [id, ...o[k]], ...(k === "archived" && !on ? { pinned: o.pinned.filter((i) => i !== id) } : {}) }; });
  return { ...v, toggle };
}
export function useStarred() {
  const [l, setL] = usePersistent("chat.starred", []), list = Array.isArray(l) ? l : [];
  return { list, has: (id) => list.some((x) => x.id === id), toggle: (m) => setL((x) => { const a = Array.isArray(x) ? x : []; return a.some((y) => y.id === m.id) ? a.filter((y) => y.id !== m.id) : [m, ...a].slice(0, 500); }) };
}

/** The phone's Back closes what is open on top (a photo, the info page, a selection) and not the chat below it. */
export function useBack(onClose) {
  const f = useRef(onClose); useEffect(() => { f.current = onClose; });
  useEffect(() => {
    let popped = false; const id = `wx${Date.now()}${Math.random()}`; window.history.pushState({ wx: id }, "", window.location.href);
    const pop = () => { if (window.history.state?.wx === id) return; popped = true; f.current(); }; window.addEventListener("popstate", pop);
    return () => { window.removeEventListener("popstate", pop); if (!popped && window.history.state?.wx === id) window.history.back(); };
  }, []);
}
/** A photo on the whole screen. An installed app cannot open it in a new tab. */
export const showPhoto = (src, name, fileId) => window.dispatchEvent(new CustomEvent("wx-photo", { detail: { src, name, fileId } }));
export function PhotoViewer() {
  const [p, setP] = useState(null);
  useEffect(() => { const on = (e) => setP(e.detail); window.addEventListener("wx-photo", on); return () => window.removeEventListener("wx-photo", on); }, []);
  return p ? <Photo p={p} onClose={() => setP(null)} /> : null;
}
function Photo({ p, onClose }) {
  const [big, setBig] = useState(false); useBack(onClose);
  useEffect(() => { const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return createPortal(<div className="wx-photo" role="dialog" aria-label="Photo"><div><button type="button" className="wa-icon" aria-label="Close" onClick={onClose}><I i={ArrowLeft} /></button><b>{p.name}</b><button type="button" className="wa-icon" title="Save" aria-label="Save" onClick={() => downloadFile(p.fileId, p.name).catch(() => {})}><I i={Download} /></button></div>
    <span className={big ? "big" : ""} onClick={(e) => e.target === e.currentTarget && onClose()}><img src={p.src} alt={p.name || ""} onClick={() => setBig(!big)} /></span></div>, document.body);
}

/** Press and hold (or the right mouse button) opens a menu; a short press stays a press. */
export function useHold(open) {
  const t = useRef(null), at = useRef(null), fired = useRef(false);
  const end = () => { clearTimeout(t.current); t.current = null; };
  useEffect(() => end, []);
  return {
    onTouchStart: (e) => { fired.current = false; const p = e.touches[0]; at.current = [p.clientX, p.clientY]; end(); t.current = setTimeout(() => { fired.current = true; navigator.vibrate?.(12); open({ x: p.clientX, y: p.clientY }); }, 430); },
    onTouchMove: (e) => { const p = e.touches[0]; if (at.current && Math.hypot(p.clientX - at.current[0], p.clientY - at.current[1]) > 9) end(); },
    onTouchEnd: (e) => { end(); if (fired.current) e.preventDefault(); },
    onContextMenu: (e) => { e.preventDefault(); end(); if (!fired.current) open({ x: e.clientX, y: e.clientY }); },
  };
}
/** A menu at a point of the screen, kept inside it. items: [icon, label, onPick, danger] */
export function PopMenu({ at, items, onClose, top = null }) {
  const ref = useRef(null), [pos, setPos] = useState(null), born = useRef(0);
  useEffect(() => { born.current = Date.now(); }, []);
  // the finger that opened the menu is still down: the phone's own long-press comes a moment later and must not close it (seen on Android, 30 Dec 2026)
  const outside = () => { if (Date.now() - born.current > 700) onClose(); };
  useEffect(() => { const b = ref.current.getBoundingClientRect(); setPos({ left: Math.max(8, Math.min(at.x, window.innerWidth - b.width - 8)), top: Math.max(8, Math.min(at.y, window.innerHeight - b.height - 8)) }); const k = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [at, onClose]);
  return createPortal(<div className="wx-veil" onMouseDown={(e) => e.target === e.currentTarget && outside()} onContextMenu={(e) => { e.preventDefault(); outside(); }}>
    <div className="wx-popwrap" ref={ref} style={pos || { left: 0, top: 0, visibility: "hidden" }}>
      {top}
      <div className="wx-pop" role="menu">{items.filter(Boolean).map(([ic, label, run, danger]) => <button key={label} type="button" role="menuitem" className={danger ? "danger" : ""} onClick={() => { onClose(); run(); }}><span>{label}</span>{ic && <I i={ic} s={20} />}</button>)}</div>
    </div></div>, document.body);
}
export const ICONS = { UsersRound, MessageSquarePlus, Hash, ClipboardList, Info, UserRoundPlus, Archive, Bell, BellOff, Pin, PinOff, Reply, Forward, Copy, Star, StarOff, Pencil, Trash2, Download, Search, CheckCheck: ListChecks };
export const Tick = ({ kind }) => <span className={`wa-tick ${kind === "read" ? "read" : ""}`} title={kind === "read" ? "Read" : kind === "some" ? "Read by some" : "Sent"}>{kind === "sent" ? <Check size={16} strokeWidth={2.2} /> : <CheckCheck size={17} strokeWidth={2.2} />}</span>;
export const HeadBack = () => <I i={ArrowLeft} />;
export const Chevron = () => <I i={ChevronDown} s={20} />;

// ---------------------------------------------------------------- voice messages
const KINDS = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
/** Recording: press and hold and let go to send, or press once, speak, and press send. Sliding left throws it away. */
export function useVoice(onDone, onError) {
  const [st, setSt] = useState(null); // {t0, secs, bars}
  const r = useRef(null), cancel = useRef(false);
  const cleanup = () => { const x = r.current; r.current = null; if (!x) return; clearInterval(x.timer); x.stream.getTracks().forEach((t) => t.stop()); x.ctx?.close().catch(() => {}); setSt(null); };
  useEffect(() => () => { cancel.current = true; try { r.current?.rec.stop(); } catch { /* already */ } cleanup(); }, []);
  const start = async () => {
    if (r.current) return false;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { onError("This browser cannot record sound."); return false; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = KINDS.find((k) => MediaRecorder.isTypeSupported(k)), rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 }), parts = [], t0 = Date.now(), bars = [];
      let ctx = null, an = null; try { ctx = new AudioContext(); an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(stream).connect(an); } catch { /* no level bars */ }
      cancel.current = false; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      rec.onstop = () => { const secs = (Date.now() - t0) / 1000, type = (rec.mimeType || mime || "audio/webm").split(";")[0], drop = cancel.current; cleanup(); if (drop) return; if (secs < 0.8 || !parts.length) { onError("Hold to record, or press once and speak."); return; }
        onDone(new Blob(parts, { type }), `voice-${Math.max(1, Math.round(secs))}s.${type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm"}`); };
      const buf = new Uint8Array(512);
      const timer = setInterval(() => { let v = 0.1; if (an) { an.getByteTimeDomainData(buf); v = Math.min(1, buf.reduce((a, x) => Math.max(a, Math.abs(x - 128)), 0) / 60); } bars.push(v); const secs = (Date.now() - t0) / 1000; setSt({ secs, bars: bars.slice(-34) }); if (secs > 900) rec.stop(); }, 100);
      r.current = { rec, stream, timer, ctx }; rec.start(1000); setSt({ secs: 0, bars: [] }); return true;
    } catch (e) { cleanup(); onError(/denied|notallowed/i.test(`${e.name}${e.message}`) ? "The microphone is blocked. Allow it for GQ Chat in the browser's or the phone's settings." : "The microphone could not be opened."); return false; }
  };
  const stop = (drop = false) => { cancel.current = drop; try { r.current?.rec.stop(); } catch { cleanup(); } };
  return { rec: st, start, stop };
}
export function MicButton({ voice }) {
  const down = useRef(0), x0 = useRef(0), heldRef = useRef(false), [isHeld, setHeld] = useState(false);
  const hold = (v) => { heldRef.current = v; setHeld(v); };
  if (voice.rec && !isHeld) return <button type="button" className="wa-send" title="Send voice message" aria-label="Send voice message" onClick={() => voice.stop()}><I i={SendHorizontal} s={22} /></button>;
  return <button type="button" className={`wa-send mic ${voice.rec ? "live" : ""}`} title="Voice message: hold to record, or press once" aria-label="Record a voice message"
    onPointerDown={(e) => { e.preventDefault(); down.current = Date.now(); x0.current = e.clientX; hold(true); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* fine */ } voice.start().then((ok) => { if (!ok) hold(false); }); }}
    onPointerMove={(e) => { if (heldRef.current && voice.rec && x0.current - e.clientX > 110) { hold(false); voice.stop(true); } }}
    onPointerUp={() => { const long = Date.now() - down.current > 650; if (heldRef.current && voice.rec && long) voice.stop(); hold(false); }} onPointerCancel={() => hold(false)}
    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (voice.rec) voice.stop(); else voice.start(); } }}><I i={Mic} s={23} /></button>;
}
export const RecordBar = ({ voice }) => <div className="wx-rec"><button type="button" className="wa-icon" title="Throw away" aria-label="Throw the recording away" onClick={() => voice.stop(true)}><I i={Trash2} s={22} /></button><i className="wx-dot" /><b>{clock(voice.rec.secs)}</b><span className="wx-bars">{voice.rec.bars.map((v, i) => <i key={i} style={{ height: `${Math.max(8, v * 100)}%` }} />)}</span></div>;

let playing = null;
export function VoicePlayer({ a, mine, onInfo }) {
  const el = useRef(null), known = +(/-(\d+)s\./.exec(a.name)?.[1] || 0), [on, setOn] = useState(false), [t, setT] = useState(0), [d, setD] = useState(known), [fast, setFast] = useState(1);
  const bars = useMemo(() => { let h = 7; for (const c of String(a.fileId)) h = (h * 33 + c.charCodeAt(0)) >>> 0; const out = []; for (let i = 0; i < 36; i++) { h = (Math.imul(h, 1103515245) + 12345) >>> 0; out.push(22 + (h >>> 16) % 70); } return out; }, [a.fileId]);
  useEffect(() => () => { if (playing === el.current) playing = null; el.current?.pause(); }, []);
  const go = async () => {
    try {
      if (!el.current) { const x = new Audio(await fileUrl(a.fileId)); el.current = x; x.ontimeupdate = () => setT(x.currentTime); x.onended = () => { setOn(false); setT(0); }; x.onpause = () => setOn(false); x.onplay = () => setOn(true); x.onloadedmetadata = () => { if (Number.isFinite(x.duration)) setD(x.duration); }; }
      const x = el.current; if (!x.paused) { x.pause(); return; } if (playing && playing !== x) playing.pause(); playing = x; x.playbackRate = fast; await x.play();
    } catch { onInfo?.("This voice message could not be played here."); }
  };
  const k = d ? Math.min(1, t / d) : 0;
  return <div className={`wx-voice ${mine ? "mine" : ""}`}>
    <button type="button" className="wx-play" onClick={go} aria-label={on ? "Pause" : "Play voice message"}><I i={on ? Pause : Play} s={26} /></button>
    <span className="wx-wave" role="slider" tabIndex={0} aria-label="Position" aria-valuemin={0} aria-valuemax={Math.round(d)} aria-valuenow={Math.round(t)} onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); if (el.current && d) { el.current.currentTime = ((e.clientX - b.left) / b.width) * d; } }} onKeyDown={(e) => { if (el.current && /Arrow(Left|Right)/.test(e.key)) el.current.currentTime += e.key === "ArrowRight" ? 5 : -5; }}>{bars.map((h, i) => <i key={i} className={i / 36 < k ? "on" : ""} style={{ height: `${h}%` }} />)}</span>
    {on || t > 0 ? <button type="button" className="wx-fast" onClick={() => { const n = fast === 1 ? 1.5 : fast === 1.5 ? 2 : 1; setFast(n); if (el.current) el.current.playbackRate = n; }}>{fast}×</button> : <span className="wx-mic"><I i={Mic} s={18} /></span>}
    <small>{clock(on || t ? t : d)}</small>
  </div>;
}
export function VideoFile({ a }) {
  const [u, setU] = useState(null), [bad, setBad] = useState(false);
  if (u) return <video className="msg-img" src={u} controls autoPlay playsInline />;
  return <button type="button" className="wx-video" onClick={() => fileUrl(a.fileId).then(setU).catch(() => setBad(true))}><I i={Play} s={34} /><span>{bad ? "Not available" : "Play video"}</span></button>;
}

// ---------------------------------------------------------------- pictures are made smaller before they go, as on every phone messenger
export async function smaller(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400_000) return file;
  try { const b = await createImageBitmap(file), k = Math.min(1, 1920 / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); const out = await new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.84)); return out && out.size < file.size ? new File([out], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file; } catch { return file; }
}
/** The paper clip: gallery, camera, document. */
export function AttachSheet({ onFiles, onClose }) {
  const g = useRef(null), c = useRef(null), d = useRef(null);
  const pick = (small) => async (e) => { const l = [...e.target.files]; e.target.value = ""; onClose(); if (l.length) onFiles(small ? await Promise.all(l.map(smaller)) : l); };
  return <div className="wa-pop wx-attach">
    {[[g, Picture, "Gallery", "#7f66ff", { accept: "image/*,video/*", multiple: true }, true], [c, Camera, "Camera", "#e5447a", { accept: "image/*", capture: "environment" }, true], [d, FileText, "Document", "#6b5bd6", { multiple: true }, false]].map(([ref, ic, label, col, p, small]) =>
      <button key={label} type="button" onClick={() => ref.current.click()}><i style={{ background: col }}><I i={ic} s={24} /></i>{label}<input ref={ref} type="file" hidden {...p} onClick={(e) => e.stopPropagation()} onChange={pick(small)} /></button>)}
  </div>;
}
export function CameraButton({ onFiles }) {
  const c = useRef(null);
  return <button type="button" className="wa-icon" title="Camera" aria-label="Camera" onClick={() => c.current.click()}><I i={Camera} s={23} /><input ref={c} type="file" accept="image/*" capture="environment" hidden onClick={(e) => e.stopPropagation()} onChange={async (e) => { const l = [...e.target.files]; e.target.value = ""; if (l.length) onFiles(await Promise.all(l.map(smaller))); }} /></button>;
}

// ---------------------------------------------------------------- emoji by group
const range = (...r) => r.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i))).filter((c) => /\p{Extended_Pictographic}/u.test(c)).map((c) => (/\p{Emoji_Presentation}/u.test(c) ? c : `${c}\uFE0F`));
const flags = "IN US GB AE SG HK JP CN KR DE FR CH NL ES IT IE SE NO DK FI PL TR SA QA KW ZA NG EG KE BR MX AR CA AU NZ ID MY TH VN PH LK NP BD PK RU UA IL GR PT AT BE".split(" ").map((c) => String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))));
let groups = null;
const emoji = () => (groups ||= [["😀", [...range([0x1f600, 0x1f64f], [0x1f910, 0x1f92f], [0x1f970, 0x1f97a], [0x1fae0, 0x1fae8]), "💀", "👻", "🤡", "💩"]], ["👋", [...range([0x1f440, 0x1f450], [0x1f590, 0x1f596], [0x1f918, 0x1f91f], [0x1f926, 0x1f926], [0x1f930, 0x1f93e], [0x1f9d0, 0x1f9df], [0x1f464, 0x1f487], [0x1faf0, 0x1faf8]), "💪", "🧠", "👑"]], ["❤️", [...range([0x1f493, 0x1f49f]), "❤️", "🧡", "🤍", "🤎", "💋", "💌", "💯", "💢", "💥", "💫", "💬", "💤", "✅", "❌", "⭕", "❗", "❓", "⚠️", "🔔", "🔕", "🎵", "♻️", "🚫", "🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "⚫", "⚪"]],
  ["🐶", range([0x1f400, 0x1f43f], [0x1f980, 0x1f9ae], [0x1f331, 0x1f343], [0x1f300, 0x1f320])], ["🍔", range([0x1f345, 0x1f37f], [0x1f950, 0x1f96f], [0x1f9c0, 0x1f9cb])], ["⚽", range([0x1f380, 0x1f3ca], [0x1f3cf, 0x1f3d3], [0x1f947, 0x1f94f])], ["🚗", range([0x1f680, 0x1f6c5], [0x1f3d4, 0x1f3f0], [0x1f6e0, 0x1f6ec], [0x1f6f0, 0x1f6fc])], ["💡", range([0x1f4a0, 0x1f4ff], [0x1f50a, 0x1f53d], [0x1f550, 0x1f567], [0x1f5a5, 0x1f5fa], [0x1f9e0, 0x1f9ff])], ["🏳️", ["🏁", "🚩", "🏳️", "🏴", ...flags]]]);
export function EmojiGrid({ onPick }) {
  const [n, setN] = useState(0), g = emoji();
  return <><div className="wx-etabs">{g.map(([c], i) => <button key={c} type="button" className={i === n ? "on" : ""} onClick={() => setN(i)}>{c}</button>)}</div><div className="wa-emoji">{[...new Set(g[n][1])].map((e) => <button type="button" key={e} onClick={() => onPick(e)}>{e}</button>)}</div></>;
}

// ---------------------------------------------------------------- forward, search in a chat, files of a chat, starred
/** The bar over the chat while messages are selected. acts: [icon, label, run] */
export const SelectBar = (p) => { useBack(p.onClose); return <SelectRow {...p} />; };
const SelectRow = ({ n, acts, onClose }) => <div className="wx-selbar" role="toolbar" aria-label="Selected messages"><button type="button" className="wa-icon" aria-label="Stop selecting" onClick={onClose}><I i={Close} /></button><b>{n}</b><span />{acts.filter(Boolean).map(([ic, l, run]) => <button key={l} type="button" className="wa-icon" title={l} aria-label={l} disabled={!n} onClick={run}><I i={ic} s={22} /></button>)}</div>;
export function ForwardDialog({ list, shared = null, onClose, onInfo, onDone }) {
  const [all, setAll] = useState(null), [to, setTo] = useState([]), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState(""), [err, setErr] = useState(null);
  // the chats, then everybody one has not written to yet (a new person has no chat to choose)
  useEffect(() => { Promise.all([api("GET", "/api/rooms"), api("GET", "/api/people?q=").catch(() => [])]).then(([rooms, people]) => { const known = new Set(rooms.map((r) => r.with?.id).filter(Boolean)); setAll([...rooms.filter((r) => r.kind !== "board").map((r) => ({ id: r.id, name: r.name })), ...people.filter((p) => !known.has(p.id)).map((p) => ({ id: p.id, name: p.name, person: true }))]); }).catch((e) => { onInfo(e.message); onClose(); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    setBusy(true); let ok = 0, bad = null;
    if (shared) { // from XRayDar or XRDinvesting: GQ Chat's server fetches it and puts it in each chat
      try { const rooms = []; for (const x of to) rooms.push(x.person ? (await api("POST", "/api/rooms/dm", { userId: x.id })).id : x.id); await api("POST", `/api/shared/${shared.key}/send`, { rooms, note }); onDone?.(rooms); onClose(); } catch (e) { setErr(e.message); setBusy(false); } return;
    }
    for (const x of to) try { const id = x.person ? (await api("POST", "/api/rooms/dm", { userId: x.id })).id : x.id; for (const m of list) await api("POST", `/api/rooms/${id}/messages`, { body: m.body || "", attachments: m.attachments || [] }); ok++; } catch (e) { bad = `Not sent to ${x.name}: ${e.message}`; } // the server copies the files
    onClose(); if (ok) onDone?.(); onInfo(bad || (ok === 1 ? "Forwarded." : `Forwarded to ${ok} chats.`));
  };
  const hit = (all || []).filter((r) => String(r.name).toLowerCase().includes(q.trim().toLowerCase())), has = (r) => to.some((x) => x.id === r.id);
  return <Modal title={shared ? "Send to" : "Forward to"} onClose={onClose}>{shared && <div className="wx-shared"><I i={FileText} s={22} /><b>{shared.file || shared.title}</b></div>}<input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="wx-pick">{!all ? "Loading…" : !hit.length ? "Nobody by that name." : hit.map((r) => <label key={r.id}><input type="checkbox" checked={has(r)} onChange={() => setTo((l) => (has(r) ? l.filter((x) => x.id !== r.id) : [...l, r].slice(-5)))} /><span>{r.name}</span></label>)}</div>
    {shared && <input placeholder="Add a message (optional)" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />}{err && <div className="note warn" role="alert">{err}</div>}
    <div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" disabled={!to.length || busy} onClick={send}>{busy ? "Sending…" : "Send"}</button></div></Modal>;
}
/** Something shared from XRayDar or XRDinvesting: the address carries its name (#take=...), kept until the person has signed in. */
const TAKE = "gq.take", noteTake = () => { try { const m = /^#take=([\w-]{43})$/.exec(window.location.hash); if (!m) return false; localStorage.setItem(TAKE, JSON.stringify({ key: m[1], at: Date.now() })); window.history.replaceState(null, "", `${window.location.pathname}#/community`); return true; } catch { return false; } };
if (window.__SS_CHAT) noteTake();
export function Shared() {
  const [key, setKey] = useState(() => { try { const x = JSON.parse(localStorage.getItem(TAKE)); return x && Date.now() - x.at < 30 * 60_000 ? x.key : null; } catch { return null; } }), [what, setWhat] = useState(null), [msg, setMsg] = useState(null);
  const end = () => { try { localStorage.removeItem(TAKE); } catch { /* fine */ } setKey(null); setWhat(null); };
  useEffect(() => { const f = () => { if (noteTake()) { setMsg(null); setKey(JSON.parse(localStorage.getItem(TAKE)).key); } }; window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  useEffect(() => { if (!key) return; api("GET", `/api/shared/${key}`).then((x) => setWhat({ ...x, key })).catch((e) => { setMsg(e.message); end(); }); }, [key]);
  if (msg) return <Modal title="Shared with GQ Chat" onClose={() => setMsg(null)}><p>{msg}</p><div className="row" style={{ justifyContent: "flex-end" }}><button className="btn primary" onClick={() => setMsg(null)}>OK</button></div></Modal>;
  return what && <ForwardDialog shared={what} onClose={end} onInfo={setMsg} onDone={(rooms) => { if (rooms.length === 1) window.location.hash = `#/community/${rooms[0]}`; else setMsg(`Sent to ${rooms.length} chats.`); }} />;
}
const when = (d) => new Date(d).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
export function SearchChat({ roomId, onPick, onClose }) {
  const [q, setQ] = useState(""), [l, setL] = useState(null);
  useEffect(() => { if (q.trim().length < 2) { setL(null); return undefined; } const t = setTimeout(() => api("GET", `/api/rooms/${roomId}/search?q=${encodeURIComponent(q.trim())}`).then(setL).catch(() => setL([])), 300); return () => clearTimeout(t); }, [q, roomId]);
  return <Modal title="Search" onClose={onClose}><input autoFocus placeholder="Search in this chat" value={q} onChange={(e) => setQ(e.target.value)} /><div className="wx-hits">{l && !l.length && <span className="muted">No messages found.</span>}{(l || []).map((m) => <button key={m.id} type="button" onClick={() => { onClose(); onPick(m.id); }}><span className="muted small">{m.by} · {when(m.at)}</span><span>{m.body}</span></button>)}</div></Modal>;
}
function Thumb({ id, name }) { const [u, setU] = useState(null); useEffect(() => { let on = true; fileUrl(id).then((x) => on && setU(x)).catch(() => {}); return () => { on = false; }; }, [id]); return <button type="button" className="wx-thumb" title={name} onClick={() => u && showPhoto(u, name, id)}>{u && <img src={u} alt={name} />}</button>; }
export function MediaDialog({ roomId, onClose, onInfo }) {
  const [l, setL] = useState(null); useEffect(() => { api("GET", `/api/rooms/${roomId}/media`).then(setL).catch(() => setL([])); }, [roomId]);
  const pics = (l || []).filter((x) => /^image\//.test(x.file.mime)), rest = (l || []).filter((x) => !/^image\//.test(x.file.mime));
  return <Modal title="Media and documents" onClose={onClose}>{!l ? "Loading…" : !l.length ? <span className="muted">Nothing has been shared in this chat yet.</span> : <><div className="wx-thumbs">{pics.map((x) => <Thumb key={`${x.id}${x.file.fileId}`} id={x.file.fileId} name={x.file.name} />)}</div><div className="wx-hits">{rest.map((x) => <button key={`${x.id}${x.file.fileId}`} type="button" onClick={() => downloadFile(x.file.fileId, x.file.name).catch((e) => onInfo(e.message))}><span>{/^audio/.test(x.file.mime) ? "Voice message" : x.file.name}</span><span className="muted small">{when(x.at)}</span></button>)}</div></>}</Modal>;
}

/** Everybody on GQ Chat whose name starts with what is typed in the search box of the chat list. */
export function usePeople(text) {
  const [r, setR] = useState({ for: "", list: [] }), t = text.trim();
  useEffect(() => { if (!t) return undefined; const w = setTimeout(() => api("GET", `/api/people?q=${encodeURIComponent(t)}`).then((list) => setR({ for: t, list })).catch(() => {}), 150); return () => clearTimeout(w); }, [t]);
  return t ? r.list : [];
}
// ---------------------------------------------------------------- tapping the name at the top of a chat
const Do = ({ ic, l, run }) => <button type="button" onClick={run}><I i={ic} /><span>{l}</span></button>;
/** Who is in the chat and what can be done: add, remove, make admin, message, leave. `info` = the chat as the server describes it. */
export function ChatInfo({ info, me, title, face, nick, muted, start = null, onCall = null, onMute, onSearch, onMedia, onRename, onClose, onChanged, onLeft }) {
  const dm = info.kind === "dm", what = { group: "Group", room: "Room", board: "Board" }[info.kind], low = what?.toLowerCase();
  const [adding, setAdding] = useState(start === "add"), [picked, setPicked] = useState([]), [menu, setMenu] = useState(null), [edit, setEdit] = useState(null), [msg, setMsg] = useState(null), [busy, setBusy] = useState(false);
  useBack(() => (adding && start !== "add" ? setAdding(false) : onClose()));
  const admin = info.canManage, canAdd = !dm && (admin || (info.kind === "group" && info.myRole));
  const act = async (fn, done) => { setBusy(true); setMsg(null); try { await fn(); await onChanged(); done?.(); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const at = (m) => `/api/rooms/${info.id}/members/${m.id}`, name = (m) => (m.id === me ? "You" : nick(m.id, m.name));
  const message = async (m) => { try { const r = await api("POST", "/api/rooms/dm", { userId: m.id }); onClose(); navigate(`community/${r.id}`); } catch (e) { setMsg(e.message); } };
  const press = (m, e) => { if (m.id === me) return; const b = e.currentTarget.getBoundingClientRect(); setMenu({ at: { x: b.left + b.width / 2 - 60, y: b.bottom - 8 }, items: [
    [MessageSquareText, `Message ${name(m)}`, () => message(m)],
    admin && m.role === "member" && [ShieldCheck, "Make admin", () => act(() => api("PATCH", at(m), { role: "admin" }))],
    admin && m.role === "admin" && [ShieldOff, "Remove as admin", () => act(() => api("PATCH", at(m), { role: "member" }))],
    [Pencil, "Change the name only you see", () => onRename({ id: m.id, name: m.name })],
    admin && m.role !== "owner" && [UserRoundMinus, `Remove from ${low}`, () => window.confirm(`Remove ${name(m)} from ${title}?`) && act(() => api("DELETE", at(m))), true]] }); };
  const leave = () => window.confirm(`Leave ${title}?`) && act(async () => { await api("DELETE", at({ id: me })); }, onLeft), wipe = () => window.confirm(`Delete ${title} for everyone, with all its messages? This cannot be undone.`) && act(async () => { await api("DELETE", `/api/rooms/${info.id}`); }, onLeft);
  if (adding) return <div className="wx-info"><div className="wa-head"><button type="button" className="wa-icon" aria-label="Back" onClick={() => (start === "add" ? onClose() : setAdding(false))}><I i={ArrowLeft} /></button><div className="who"><b>Add people</b><div className="sub">to {title}</div></div></div>
    <div className="wx-addbox"><PeoplePicker value={picked} onChange={setPicked} exclude={info.members.map((m) => m.id)} placeholder="Search a name or number" />
      {msg && <div className="note warn">{msg}</div>}
      <button type="button" className="btn primary" disabled={!picked.length || busy} onClick={() => act(() => api("POST", `/api/rooms/${info.id}/members`, { userIds: picked.map((p) => p.id) }), () => { setPicked([]); setAdding(false); })}>{picked.length > 1 ? `Add ${picked.length} people` : picked.length ? `Add ${picked[0].name}` : "Add"}</button></div></div>;
  return <div className="wx-info">
    <div className="wa-head"><button type="button" className="wa-icon" aria-label="Back" onClick={onClose}><I i={ArrowLeft} /></button><div className="who"><b>{dm ? "Contact" : `${what} info`}</b></div></div>
    <div className="wx-infobody">
      <div className="wx-infotop">{face(dm ? info.with : null, 96)}
        {edit === null ? <h2>{title}{admin && !dm && <button type="button" className="wa-icon" title="Change the name" aria-label="Change the name" onClick={() => setEdit(info.name || "")}><I i={Pencil} s={19} /></button>}</h2>
          : <form className="wx-pw" onSubmit={(e) => { e.preventDefault(); if (edit.trim()) act(() => api("PATCH", `/api/rooms/${info.id}`, { name: edit.trim() }), () => setEdit(null)); }}><input autoFocus aria-label="Name" value={edit} maxLength={80} onChange={(e) => setEdit(e.target.value)} /><button className="btn primary" disabled={busy}>Save</button></form>}
        <small>{dm ? (info.with?.username && info.with.username !== info.with.name.toLowerCase() ? `@${info.with.username}` : "") : `${what} · ${info.memberCount} ${info.memberCount === 1 ? "member" : "members"}`}</small>{info.description && <p>{info.description}</p>}</div>
      <div className="wx-acts">{onCall && <><Do ic={Phone} l="Call" run={() => onCall(false)} /><Do ic={Video} l="Video" run={() => onCall(true)} /></>}{canAdd && <Do ic={UserRoundPlus} l="Add" run={() => setAdding(true)} />}<Do ic={Search} l="Search" run={onSearch} /><Do ic={Picture} l="Media" run={onMedia} /><Do ic={muted ? Bell : BellOff} l={muted ? "Unmute" : "Mute"} run={onMute} />{dm && <Do ic={Pencil} l="Rename" run={() => onRename(info.with)} />}</div>
      {msg && <div className="note warn" style={{ margin: "0 18px 10px" }}>{msg}</div>}
      {!dm && <><h3>{info.memberCount} {info.memberCount === 1 ? "member" : "members"}</h3>
        {canAdd && <button type="button" className="wx-mem" onClick={() => setAdding(true)}><i className="wx-plus"><I i={UserRoundPlus} s={22} /></i><b>Add people</b></button>}
        {info.members.map((m) => <button type="button" key={m.id} className="wx-mem" onClick={(e) => press(m, e)}>{face(m, 44)}<span><b>{name(m)}</b>{m.username && m.username !== m.name.toLowerCase() && <small>@{m.username}</small>}</span>{m.role !== "member" && <em>Admin</em>}</button>)}
        {info.myRole && <button type="button" className="wx-mem danger" onClick={leave}><i><I i={LogOut} s={22} /></i><b>Leave {low}</b></button>}
        {info.myRole === "owner" && <button type="button" className="wx-mem danger" onClick={wipe}><i><I i={Trash2} s={22} /></i><b>Delete {low}</b></button>}</>}
    </div>
    {menu && <PopMenu at={menu.at} items={menu.items} onClose={() => setMenu(null)} />}
  </div>;
}

// ---------------------------------------------------------------- the bar at the bottom (at the left on a computer) and Settings
export function WxNav({ tab, unread }) {
  const go = { calls: () => navigate("community", { tab: "calls" }), chats: () => navigate("community"), rooms: () => navigate("community", { tab: "rooms" }), boards: () => navigate("community", { tab: "boards" }), settings: () => navigate("community", { tab: "settings" }) };
  return <nav className="wx-nav">{[["chats", MessageSquareText, "Chats"], ["calls", Phone, "Calls"], ["rooms", Hash, "Rooms"], ["boards", ClipboardList, "Boards"], ["settings", Gear, "Settings"]].map(([k, ic, l]) => <button key={k} type="button" className={tab === k ? "on" : ""} aria-current={tab === k ? "page" : undefined} onClick={go[k]}><i><I i={ic} s={24} w={tab === k ? 2.3 : 1.8} />{unread[k] > 0 && <em>{unread[k] > 99 ? "99+" : unread[k]}</em>}</i><span>{l}</span></button>)}</nav>;
}
const SIZE_NAMES = { 14: "Small", 16: "Medium", 18: "Large", 22: "Extra large" };
const Row = ({ ic, title, sub, onClick, children }) => <div className={`wx-row ${onClick ? "press" : ""}`} {...(onClick ? { role: "button", tabIndex: 0, onClick, onKeyDown: (e) => e.key === "Enter" && onClick() } : {})}><I i={ic} s={23} /><span><b>{title}</b>{sub && <small>{sub}</small>}</span>{children || (onClick && <I i={ChevronRight} s={18} />)}</div>;
export function WxSettings({ acct, avatar, notify, install, onProfile, onLook, onStarred }) {
  const [theme, setTheme] = usePersistent(THEME_KEY, "light"), [px, setPx] = useState(getFontSize), [, setLook] = usePersistent("chat.look", {}), [pw, setPw] = useState(null), [msg, setMsg] = useState(null), [snd, setSnd] = usePersistent("chat.sounds", true), [tone, setTone] = usePersistent("chat.tone", "two"), [picking, setPicking] = useState(false), [how, setHow] = useState(false), [rt, setRt] = usePersistent("chat.ringtone", "classic"), [ownName, setOwnName] = usePersistent("chat.ringName", ""), [rings, setRings] = useState(false), [ringMsg, setRingMsg] = useState(null);
  const ownRing = async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; setRingMsg(null); try { await saveOwn(f); setOwnName(f.name); setRt("own"); startRing("own", { once: true }); } catch (er) { setRingMsg(er.message); } };
  const size = (v) => { setFontSize(v); setPx(v); setLook((l) => ({ ...(l || {}), size: null })); };
  const i = FONT_SIZES.indexOf(px);
  const [seePw, setSeePw] = useState(false); // the eye in the password box; hidden again each time it is opened
  const savePw = async (e) => { e.preventDefault(); if (pw.length < 4) return setMsg("Use at least 4 characters."); const { error } = await auth.updateUser({ password: pw }); setMsg(error ? error.message : "Password changed."); if (!error) setPw(null); return undefined; };
  return <div className="wx-settings">
    <button type="button" className="wx-prof" onClick={onProfile}>{avatar}<span><b>{acct.me.displayName || acct.me.name}</b><small>Name, photo, @username and number</small></span><I i={ChevronRight} s={18} /></button>
    <h3>Appearance</h3>
    <Row ic={Moon} title="Theme" sub="The background of the whole app"><div className="wx-seg">{[["light", "Light"], ["dark", "Dark"], ["system", "Phone"]].map(([k, l]) => <button key={k} type="button" className={theme === k ? "on" : ""} aria-pressed={theme === k} onClick={() => setTheme(k)}>{l}</button>)}</div></Row>
    <Row ic={Picture} title="Chat wallpaper" sub="Colours, patterns or your own picture" onClick={onLook} />
    <div className="wx-font"><Row ic={Type} title="Font size" sub={SIZE_NAMES[px] || `${px}`} />
      <div className="wx-seg wide">{Object.entries(SIZE_NAMES).map(([v, l]) => <button key={v} type="button" className={+v === px ? "on" : ""} onClick={() => size(+v)}>{l}</button>)}</div>
      <label><span style={{ fontSize: 13 }}>A</span><input type="range" min={0} max={FONT_SIZES.length - 1} value={i < 0 ? 3 : i} aria-label="Font size" onChange={(e) => size(FONT_SIZES[+e.target.value])} /><span style={{ fontSize: 23 }}>A</span></label>
      <div className="wx-sample"><div className="wa-bubble mine"><div className="wa-text">This is how your messages will look.</div></div></div></div>
    <h3>Notifications</h3>
    <Row ic={notify.on ? Bell : BellOff} title="Message notifications" sub={notify.on ? "On for this device. The number of unread messages shows on the app's icon." : notify.on === null ? notify.hint : "Off. Turn them on to see new messages and the count on the app's icon."}>{notify.on !== null && <button type="button" role="switch" aria-checked={!!notify.on} aria-label="Message notifications" className={`wx-switch ${notify.on ? "on" : ""}`} onClick={notify.toggle}><i /></button>}</Row>
    <Row ic={Volume2} title="Sounds in the app" sub="When you send a message and when one arrives while the app is open"><button type="button" role="switch" aria-checked={!!snd} aria-label="Sounds" className={`wx-switch ${snd ? "on" : ""}`} onClick={() => { setSnd(!snd); if (!snd) setTimeout(() => chatSound("send"), 80); }}><i /></button></Row>
    <Row ic={Music2} title="Notification sound" sub={(TONES[tone] || TONES.two)[0]} onClick={() => setPicking(true)} />
    <Row ic={Phone} title="Ringtone for calls" sub={rt === "own" && ownName ? ownName : (RINGTONES[rt] || RINGTONES.classic)[0]} onClick={() => setRings(true)} />
    <Row ic={Smartphone} title="Sound when the app is closed" sub="Your phone plays its own sound. See how to change it" onClick={() => setHow(true)} />
    {notify.on && <Row ic={BellRing} title="Send a test notification" sub="Comes after 5 seconds, so you can lock the phone and listen" onClick={notify.test} />}
    {notify.on && /android/i.test(navigator.userAgent) && <Row ic={Bell} title="If notifications come late" sub="Phone settings, Apps, Chrome, Battery: choose Unrestricted. Do the same for GQ Chat if it is in that list" />}
    {picking && <Modal title="Notification sound" onClose={() => setPicking(false)}><div className="wx-pick wx-tones" role="radiogroup" aria-label="Notification sound">{Object.entries(TONES).map(([k, [name]]) => <label key={k}><input type="radio" name="tone" checked={(TONES[tone] ? tone : "two") === k} onChange={() => setTone(k)} onClick={() => tryTone(k)} />{name}</label>)}</div><small className="muted">Tap one to hear it. It plays while GQ Chat is open.{!snd && " Sounds in the app are off now: switch them on to hear it."}</small></Modal>}
    {rings && <Modal title="Ringtone for calls" onClose={() => { stopRing(); setRings(false); }}><div className="wx-pick wx-tones" role="radiogroup" aria-label="Ringtone">{Object.entries(RINGTONES).map(([k, [name]]) => <label key={k}><input type="radio" name="ringtone" checked={(rt === "own" ? ownName ? "own" : "classic" : RINGTONES[rt] ? rt : "classic") === k} onChange={() => setRt(k)} onClick={() => startRing(k, { once: true })} />{name}</label>)}
      {ownName && <label><input type="radio" name="ringtone" checked={rt === "own"} onChange={() => setRt("own")} onClick={() => startRing("own", { once: true })} />{ownName}</label>}</div>
      <label className="btn">{ownName ? "Choose another sound from this device" : "Choose a sound from this device"}<input type="file" accept="audio/*" hidden onChange={ownRing} /></label>{ringMsg && <div className="note warn">{ringMsg}</div>}
      <small className="muted">Tap one to hear it. It rings while GQ Chat is open. When the app is closed, the phone&apos;s own notification sound repeats until you answer.</small></Modal>}
    {how && <Modal title="Sound when the app is closed" onClose={() => setHow(false)}><div className="stack">
      {/iphone|ipad|ipod/i.test(navigator.userAgent) ? <p>An iPhone plays its standard sound for GQ Chat, and it cannot be changed. If you hear nothing, open the phone&apos;s Settings, Notifications, GQ Chat, and switch on Sounds. Check that the ring switch is not on silent.</p>
        : <ol className="wx-steps"><li>Press and hold the GQ Chat icon on the home screen, then tap App info.</li><li>Tap Notifications, then the line for notifications from this app (often called General or the site&apos;s name).</li><li>Set it to Alert or Default, not Silent. Then tap Sound and choose any sound on the phone.</li><li>Come back here and tap Send a test notification.</li></ol>}
      <small className="muted">The names differ a little between phones. If GQ Chat runs in the browser, look for Chrome&apos;s notifications instead.</small></div></Modal>}
    <h3>Chats and account</h3>
    <Row ic={Star} title="Starred messages" onClick={onStarred} />
    {install && <Row ic={Smartphone} title="Install the app" sub="Put GQ Chat on your home screen" onClick={install} />}
    <Row ic={KeyRound} title="Change password" onClick={() => { setMsg(null); setSeePw(false); setPw(pw === null ? "" : null); }} />
    {pw !== null && <form className="wx-pw" onSubmit={savePw}><span className="wx-eye"><input type={seePw ? "text" : "password"} autoFocus autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="New password" aria-label="New password" value={pw} onChange={(e) => setPw(e.target.value)} /><button type="button" aria-label={seePw ? "Hide password" : "Show password"} aria-pressed={seePw} onMouseDown={(e) => e.preventDefault()} onClick={() => setSeePw(!seePw)}>{seePw ? <EyeOff /> : <Eye />}</button></span><button className="btn primary">Save</button></form>}
    {msg && <div className="wx-msg" role="status">{msg}</div>}
    <Row ic={UserRound} title="Account" sub={/\.invalid$/.test(acct.email || "") ? "Sign in with your name and password" : acct.email || ""} />
    <Row ic={LogOut} title="Sign out" onClick={acct.signOut} />
  </div>;
}
export function StarredDialog({ onClose }) {
  const { list, toggle } = useStarred();
  return <Modal title="Starred messages" onClose={onClose}>{!list.length ? <span className="muted">Press and hold a message, then press Star, to find it here again.</span> : <div className="wx-hits">{list.map((m) => <div key={m.id} className="wx-star"><button type="button" onClick={() => { onClose(); navigate(`community/${m.room}`, { m: m.id }); }}><span className="muted small">{m.by} · {m.roomName} · {when(m.at)}</span><span>{m.body}</span></button><button type="button" className="wa-icon" title="Remove star" onClick={() => toggle(m)}><I i={StarOff} s={18} /></button></div>)}</div>}</Modal>;
}
/** Says "typing" to the others, at most once every 3 seconds. */
export function useTyping(roomId) { const last = useRef(0); return useCallback(() => { if (Date.now() - last.current < 3000) return; last.current = Date.now(); api("POST", `/api/rooms/${roomId}/typing`, {}).catch(() => {}); }, [roomId]); }
export function presenceText(p, dm) {
  if (!p) return null; if (p.typing?.length) return dm ? "typing…" : `${p.typing[0].name} is typing…`; if (!dm) return null; if (p.online) return "online"; if (!p.lastSeen) return null;
  const d = new Date(p.lastSeen), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1); const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `last seen ${d.toDateString() === n.toDateString() ? "today" : d.toDateString() === y.toDateString() ? "yesterday" : d.toLocaleDateString([], { day: "numeric", month: "short" })} at ${t}`;
}
