// Calls of GQ Chat: the call itself (WebRTC), its screens, the ringing, and the Calls tab. The server only says who calls whom and passes the connection notes
// (server/lib/calls.mjs). Both sides open one line for sound and one for the picture at the start, so a camera can be switched on later without a new agreement.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Mic, MicOff, Phone, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing, Video, VideoOff, SwitchCamera, ChevronDown, Volume2, Ear } from "lucide-react";
import { api } from "../lib/server.js";
import { bumpUnread } from "../lib/community.js";
import { navigate } from "../lib/router.js";
import { startRing, startWaitTone, stopRing, endTone } from "./ringtone.js";

const CID = (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `c${Date.now()}${Math.random()}`.replace(".", "")), CAMERA = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
const phone = typeof navigator !== "undefined" && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
let S = { call: null }; const subs = new Set(), set = (x) => { S = { ...S, ...x }; subs.forEach((f) => f()); }, put = (x) => S.call && set({ call: { ...S.call, ...x } });
const useCall = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => S.call);
let P = null; // the running connection: {pc, mic, cam, remote, held: [notes that came too early], timers}
const say = (e) => (/notallowed|denied|permission/i.test(`${e?.name} ${e?.message}`) ? "Allow the microphone for GQ Chat in the browser's or the phone's settings, then try again." : /notfound|device not found/i.test(`${e?.name} ${e?.message}`) ? "No microphone was found on this device." : e?.message || "The call could not start.");
const over = (text) => { const c = S.call; if (!c) return; set({ call: { ...c, state: "over", text } }); setTimeout(() => S.call?.key === c.key && S.call.state === "over" && set({ call: null }), 2600); };

function close() {
  stopRing(); const p = P; P = null; if (!p) return; clearTimeout(p.lost); for (const s of [p.mic, p.cam]) s?.getTracks().forEach((t) => t.stop()); try { p.pc?.close(); } catch { /* closed */ } p.lock?.release?.().catch(() => {});
}
async function getMic(deviceId) { if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) throw new Error("This browser cannot make calls. Use Chrome, Edge or Safari."); return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } }); }
const getCam = (facing = "user") => navigator.mediaDevices.getUserMedia({ video: { ...CAMERA, facingMode: facing } });
const note = (data) => { const c = S.call; if (c?.id) api("POST", `/api/calls/${c.id}/signal`, { cid: CID, data }).catch(() => {}); };

/** The connection. The one who calls makes the offers; the other one only answers, so the two never collide. */
function connect(ice, first) {
  const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: "max-bundle", ...(window.__gqRelayOnly ? { iceTransportPolicy: "relay" } : {}) }), p = Object.assign(P, { pc, first, held: [], remote: new MediaStream(), out: [] });
  pc.ontrack = (e) => { p.remote.addTrack(e.track); put({ tick: Date.now() }); };
  // the ways to reach this phone, a few at a time instead of one request each
  pc.onicecandidate = (e) => { if (!e.candidate) return; p.out.push(e.candidate.toJSON()); clearTimeout(p.flush); p.flush = setTimeout(() => { if (P === p && p.out.length) note({ ice: p.out.splice(0) }); }, 120); };
  pc.onconnectionstatechange = () => {
    if (P !== p) return; const st = pc.connectionState;
    if (st === "connected") { clearTimeout(p.lost); p.lost = null; put({ state: "live", since: S.call.since || Date.now(), weak: false }); limit(pc); }
    else if (st === "disconnected" || st === "failed") { put({ weak: true }); if (st === "failed" && first) offer(true).catch(() => {}); p.lost ||= setTimeout(() => P === p && hangUp("The connection was lost."), 30_000); }
  };
  p.lost = setTimeout(() => P === p && !S.call?.since && hangUp("The two phones could not connect. Check the internet on both."), 30_000);
  if (first) { pc.addTransceiver(p.mic.getAudioTracks()[0], { direction: "sendrecv" }); const v = pc.addTransceiver("video", { direction: "sendrecv" }); p.video = v.sender; if (p.cam) v.sender.replaceTrack(p.cam.getVideoTracks()[0]); offer().catch(() => {}); }
  note({ cam: !!p.cam });
}
const offer = async (iceRestart = false) => { const { pc } = P; await pc.setLocalDescription(await pc.createOffer({ iceRestart })); note({ sdp: pc.localDescription }); };
/** Video at most 700 kbit/s: enough for a phone, and it still flows on mobile data. */
async function limit(pc) { for (const s of pc.getSenders()) if (s.track?.kind === "video") try { const q = s.getParameters(); if (!q.encodings?.length) continue; q.encodings[0].maxBitrate = 700_000; await s.setParameters(q); } catch { /* as it is */ } }
async function heard(d) {
  const p = P; if (!p?.pc) { p?.early?.push(d); return; } const { pc } = p;
  if (d.sdp) {
    await pc.setRemoteDescription(d.sdp);
    if (d.sdp.type === "offer") {
      const [a, v] = ["audio", "video"].map((k) => pc.getTransceivers().find((t) => t.receiver.track.kind === k)); for (const t of [a, v]) if (t) t.direction = "sendrecv";
      if (a) await a.sender.replaceTrack(p.mic.getAudioTracks()[0]); if (v) { p.video = v.sender; await v.sender.replaceTrack(p.cam?.getVideoTracks()[0] || null); }
      await pc.setLocalDescription(await pc.createAnswer()); note({ sdp: pc.localDescription });
    }
    for (const c of p.held.splice(0)) await pc.addIceCandidate(c).catch(() => {});
  }
  for (const c of d.ice || []) if (pc.remoteDescription) await pc.addIceCandidate(c).catch(() => {}); else p.held.push(c);
  if ("cam" in d) put({ theirCam: !!d.cam });
}

/** A ring that nobody ends stops by itself, also on a phone that slept through the end. */
function expire(key) { setTimeout(() => { const c = S.call; if (c?.key === key && (c.state === "ringing" || c.state === "calling")) hangUp(c.mine ? "No answer" : "Missed call"); }, 58_000); }
/** Calls the person of a direct chat. who: {id, name, face(size)} */
export async function startCall(room, who, video) {
  if (S.call && S.call.state !== "over") { set({ call: { ...S.call, small: false } }); return; }
  const key = `${Date.now()}`; close(); set({ call: { key, room, who, video, mine: true, state: "calling", small: false } }); expire(key); P = { early: [] }; const p = P;
  try {
    p.mic = await getMic(); if (P !== p) { p.mic.getTracks().forEach((t) => t.stop()); return; } if (video) p.cam = await getCam().catch(() => null); put({ cam: !!p.cam }); if (P !== p) { for (const s of [p.mic, p.cam]) s?.getTracks().forEach((t) => t.stop()); return; }
    const c = await api("POST", "/api/calls", { roomId: room, video, cid: CID }); if (P !== p) { if (c.id) api("POST", `/api/calls/${c.id}/end`, { cid: CID }).catch(() => {}); return; }
    if (c.busy) { close(); endTone(); over("On another call"); bumpUnread(); return; } if (c.pickUp) { put({ id: c.id, mine: false, video: c.video }); return pickUp(); } p.ice = c.ice; put({ id: c.id }); startWaitTone(); keepAwake(); (p.first || []).filter((e) => e.id === c.id).forEach(onEvent);
  } catch (e) { if (P === p) { close(); over(say(e)); } }
}
async function pickUp() { // takes the call that is in S.call; the microphone may already be open
  stopRing(); const p = (P ||= { early: [] }), c = S.call; put({ state: "joining" });
  try {
    p.mic ||= await getMic(); if (c.video && !p.cam && c.wantCam !== false) p.cam = await getCam().catch(() => null); if (P !== p) { for (const s of [p.mic, p.cam]) s?.getTracks().forEach((t) => t.stop()); return; } put({ cam: !!p.cam });
    const r = await api("POST", `/api/calls/${c.id}/answer`, { cid: CID }); if (P !== p) return; connect(r.ice, false); for (const d of p.early.splice(0)) await heard(d); keepAwake();
  } catch (e) { if (P === p) { close(); over(say(e)); } }
}
export function hangUp(text = null) { const c = S.call; if (!c) return; const id = c.id; close(); if (id) api("POST", `/api/calls/${id}/end`, { cid: CID }, { keepalive: true }).catch(() => {}); if (text) { endTone(); over(text); } else set({ call: null }); setTimeout(bumpUnread, 600); }
async function keepAwake() { try { if (P && !P.lock) P.lock = await navigator.wakeLock?.request("screen"); } catch { /* the screen may sleep */ } }
const mute = () => { const t = P?.mic?.getAudioTracks()[0]; if (t) { t.enabled = !t.enabled; put({ muted: !t.enabled }); } };
async function camera() {
  const p = P; if (!p?.pc && !p?.mic) return; if (p.cam) { p.cam.getTracks().forEach((t) => t.stop()); p.cam = null; await p.video?.replaceTrack(null); put({ cam: false }); note({ cam: false }); return; }
  try { p.cam = await getCam(S.call.facing || "user"); if (P !== p) return p.cam.getTracks().forEach((t) => t.stop()); await p.video?.replaceTrack(p.cam.getVideoTracks()[0]); put({ cam: true }); note({ cam: true }); if (p.pc) limit(p.pc); } catch { put({ hint: "The camera could not be opened. Allow it in the settings." }); }
}
async function flip() { const p = P, to = S.call.facing === "environment" ? "user" : "environment"; if (!p?.cam) return; p.cam.getTracks().forEach((t) => t.stop()); try { p.cam = await getCam(to); await p.video?.replaceTrack(p.cam.getVideoTracks()[0]); put({ facing: to, tick: Date.now() }); } catch { put({ hint: "There is no second camera." }); } }
/** Android's Chrome lists the loudspeaker and the earpiece as microphones; choosing one moves the sound there too. Other browsers give no such choice. */
async function routes() { try { const l = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput"), loud = l.find((d) => /speakerphone/i.test(d.label)), ear = l.find((d) => /earpiece/i.test(d.label)); return loud && ear ? { loud: loud.deviceId, ear: ear.deviceId } : null; } catch { return null; } }
async function speaker(r, loud) { const p = P; if (!p?.mic) return; try { const on = p.mic.getAudioTracks()[0].enabled, m = await getMic(loud ? r.loud : r.ear), t = m.getAudioTracks()[0]; t.enabled = on; await p.pc?.getSenders().find((s) => s.track?.kind === "audio")?.replaceTrack(t); p.mic.getTracks().forEach((x) => x.stop()); p.mic = m; put({ loud }); } catch { put({ hint: "The sound could not be moved." }); } }

// ---------------------------------------------------------------- what the server says
let want = null; // the call a person answered on the notification
function onEvent(e) {
  const c = S.call;
  if (e.t === "ring") {
    if (c && c.state !== "over") return; close(); P = { early: [] }; set({ call: { key: e.call.id, id: e.call.id, room: e.call.room, who: e.call.from, video: e.call.video, mine: false, state: "ringing", small: false } }); expire(e.call.id); api("POST", `/api/calls/${e.call.id}/rang`, {}).catch(() => {});
    if (want === e.call.id) { want = null; pickUp(); } else if (!(document.hidden && phone)) startRing();
    return;
  }
  if (c?.mine && !c.id && P) { (P.first ||= []).push(e); return; } // the news was quicker than the answer to our own request
  if (!c || c.id !== e.id) return;
  if (e.t === "ringing" && c.state === "calling") put({ rings: true });
  if (e.t === "answered" && c.mine && !P?.pc) { stopRing(); put({ state: "joining" }); connect(P.ice, true); for (const d of P.early.splice(0)) heard(d); }
  if (e.t === "taken" && e.by !== CID) { close(); over("Answered on another device"); }
  if (e.t === "signal" && (!e.cid || e.cid === CID)) P && (P.chain = (P.chain || Promise.resolve()).then(() => heard(e.data)).catch(() => {}));
  if (e.t === "end") { const text = { missed: c.mine ? (c.rings ? "No answer" : "Not available now") : "Missed call", declined: c.mine ? "Declined" : null, answered: "Call ended" }[e.status]; close(); if (c.mine || e.status !== "declined") { endTone(); over(text); } else set({ call: null }); bumpUnread(); }
}
/** Listens for calls while the app is open, and shows the call. face(person, size) draws a photo. */
export function CallCenter({ me, face, nick }) {
  useEffect(() => {
    let dead = false, after = -1, ctl = null, wake = null;
    const loop = async () => {
      while (!dead) {
        ctl = new AbortController(); const id = S.call?.state !== "over" && S.call?.since ? `&call=${S.call.id}` : "";
        try { const r = await api("GET", `/api/calls/events?after=${after}${id}`, undefined, { signal: ctl.signal }); if (dead) return; after = Math.max(after, r.n); r.events.forEach(onEvent); }
        catch { if (dead) return; if (!S.call) after = -1; await new Promise((ok) => { wake = ok; setTimeout(ok, S.call ? 700 : 3000); }); wake = null; }
      }
    };
    loop();
    // a phone app that was away starts anew: its old request died in its sleep
    const back = () => { if (document.hidden) return; if (!S.call) after = -1; ctl?.abort(); wake?.(); if (S.call) { keepAwake(); if (S.call.state === "ringing") startRing(); } };
    const fromSw = (e) => { if (e.data?.type === "answer") { if (S.call?.id === e.data.call && S.call.state === "ringing") pickUp(); else { want = e.data.call; back(); } } if (e.data?.type === "call") { wake?.(); } if (e.data?.type === "call-end" && S.call?.id === e.data.call && S.call.state === "ringing") { ctl?.abort(); } };
    // answered on the notification while the app was closed: the service worker left the number of the call
    window.caches?.open("gq-answer").then(async (k) => { const r = await k.match("/answer"); if (!r) return; await k.delete("/answer"); const { id, at } = await r.json(); if (Date.now() - at > 60_000) return; if (S.call?.id === id && S.call.state === "ringing") pickUp(); else want = id; }).catch(() => {});
    const bye = () => { if (P?.pc || S.call?.mine) hangUp(); };
    document.addEventListener("visibilitychange", back); navigator.serviceWorker?.addEventListener("message", fromSw); window.addEventListener("pagehide", bye);
    return () => { dead = true; ctl?.abort(); wake?.(); document.removeEventListener("visibilitychange", back); navigator.serviceWorker?.removeEventListener("message", fromSw); window.removeEventListener("pagehide", bye); };
  }, [me]);
  const c = useCall(); return c ? <CallScreen c={c} face={face} nick={nick} /> : null;
}

const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}` : `${Math.floor(s / 60)}`) + `:${String(s % 60).padStart(2, "0")}`;
function useSecs(since) { const [n, setN] = useState(0); useEffect(() => { if (!since) return undefined; const go = () => setN(Math.max(0, Math.round((Date.now() - since) / 1000))), t = setInterval(go, 500); return () => clearInterval(t); }, [since]); return since ? n : 0; }
const Round = ({ ic, l, run, on, kind = "" }) => { const X = ic; return <button type="button" className={`wx-cbtn ${on ? "on" : ""} ${kind}`} aria-label={l} aria-pressed={on === undefined ? undefined : !!on} onClick={run}><i><X size={26} aria-hidden /></i><span>{l}</span></button>; };
function CallScreen({ c, face, nick }) {
  const far = useRef(null), snd = useRef(null), near = useRef(null), secs = useSecs(c.state === "live" ? c.since : null), name = nick(c.who.id, c.who.name), [r, setR] = useState(null), showFar = c.theirCam && c.since;
  useEffect(() => { const s = P?.remote; for (const el of [snd.current, far.current]) if (el && s && el.srcObject !== s) { el.srcObject = s; } snd.current?.play?.().catch(() => {}); far.current?.play?.().catch(() => {}); });
  useEffect(() => { const s = c.cam ? P?.cam : null; if (near.current && near.current.srcObject !== s) near.current.srcObject = s || null; });
  useEffect(() => { if (c.state === "live") routes().then(setR); }, [c.state]);
  useEffect(() => { if (!c.hint) return undefined; const t = setTimeout(() => put({ hint: null }), 4000); return () => clearTimeout(t); }, [c.hint]);
  const text = c.state === "over" ? c.text : c.state === "ringing" ? `Incoming ${c.video ? "video" : "voice"} call` : c.state === "calling" ? (c.rings ? "Ringing…" : "Calling…") : c.state === "joining" ? "Connecting…" : c.weak ? "Reconnecting…" : clock(secs);
  if (c.small && c.state !== "ringing") return createPortal(<><audio ref={snd} autoPlay playsInline /><button type="button" className="wx-callbar" onClick={() => put({ small: false })}><Phone size={17} aria-hidden /><b>{name}</b><span>{text}</span><em>Tap to return</em></button></>, document.body);
  return createPortal(<div className={`wx-call ${showFar ? "seen" : ""}`} role="dialog" aria-label={`Call with ${name}`}>
    <audio ref={snd} autoPlay playsInline />
    <video ref={far} className="far" autoPlay playsInline muted hidden={!showFar} />
    <div className="top">{c.state !== "ringing" && c.state !== "over" && <button type="button" className="wa-icon" aria-label="Back to the chats" onClick={() => put({ small: true })}><ChevronDown size={26} aria-hidden /></button>}<div className="who">{!showFar && face(c.who, 132)}<h2>{name}</h2><p role="status">{text}</p>{c.hint && <small>{c.hint}</small>}</div></div>
    <video ref={near} className={`near ${c.facing === "environment" ? "" : "mirror"}`} autoPlay playsInline muted hidden={!c.cam} />
    <div className="acts">{c.state === "ringing" ? <><Round ic={PhoneOff} l="Decline" kind="red" run={() => hangUp()} /><Round ic={c.video ? Video : Phone} l="Accept" kind="green" run={pickUp} />{c.video && <Round ic={VideoOff} l="Without my camera" run={() => { put({ wantCam: false }); pickUp(); }} />}</>
      : c.state === "over" ? null : <>{r && <Round ic={c.loud ? Volume2 : Ear} l={c.loud ? "Speaker" : "Earpiece"} on={c.loud} run={() => speaker(r, !c.loud)} />}<Round ic={c.cam ? Video : VideoOff} l="Camera" on={c.cam} run={camera} />{c.cam && phone && <Round ic={SwitchCamera} l="Flip" run={flip} />}<Round ic={c.muted ? MicOff : Mic} l={c.muted ? "Unmute" : "Mute"} on={c.muted} run={mute} /><Round ic={PhoneOff} l="End" kind="red" run={() => hangUp()} /></>}</div>
  </div>, document.body);
}

// ---------------------------------------------------------------- the line in a chat and the Calls tab
const words = (a, mine) => `${a.status === "missed" && !mine ? "Missed " : ""}${a.video ? "video" : "voice"} call`.replace(/^./, (x) => x.toUpperCase()), Sign = ({ a, mine, s = 18 }) => { const X = mine ? PhoneOutgoing : a.status === "missed" ? PhoneMissed : PhoneIncoming; return <X size={s} aria-hidden className={a.status === "missed" && !mine ? "bad" : ""} />; };
const result = (a, mine) => (a.status === "answered" ? (a.secs >= 60 ? `${Math.round(a.secs / 60)} min` : `${a.secs} s`) : a.status === "declined" ? "Declined" : mine ? "No answer" : "Tap to call back");
export function CallLine({ a, mine, again = () => callAgain(a.video) }) { const X = a.video ? Video : Phone; return <button type="button" className="wx-callline" onClick={again} title="Call again"><i><X size={20} aria-hidden /></i><span><b>{words(a, mine)}</b><small><Sign a={a} mine={mine} s={14} /> {result(a, mine)}</small></span></button>; }
export function CallsTab({ face, nick }) {
  const [l, setL] = useState(null), c = useCall(); useEffect(() => { if (c && c.state !== "over") return undefined; const t = setTimeout(() => api("GET", "/api/calls").then(setL).catch(() => setL((x) => x || [])), 300); return () => clearTimeout(t); }, [c]);
  const when = (d) => { const x = new Date(d), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1); return `${x.toDateString() === n.toDateString() ? "Today" : x.toDateString() === y.toDateString() ? "Yesterday" : x.toLocaleDateString([], { day: "numeric", month: "short" })}, ${x.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`; };
  return <div className="wa-list">{!l ? <div className="muted" style={{ padding: 20 }}>Loading…</div> : !l.length ? <div className="wx-none">No calls yet. Open a chat with one person and press the phone at the top.</div>
    : l.map((x) => <div key={x.id} className="wa-item wx-callrow"><button type="button" onClick={() => navigate(`community/${x.room}`)}>{face(x.with, 46)}<span className="mid"><b className={`name ${x.status === "missed" && !x.mine ? "bad" : ""}`}>{nick(x.with.id, x.with.name)}</b><span className="prev"><Sign a={x} mine={x.mine} s={15} /> {when(x.at)}{x.status === "answered" ? ` · ${result(x, x.mine)}` : ""}</span></span></button>
      <button type="button" className="wa-icon" aria-label={`Call ${x.with.name}`} onClick={() => startCall(x.room, x.with, x.video)}>{x.video ? <Video size={22} aria-hidden /> : <Phone size={21} aria-hidden />}</button></div>)}</div>;
}
/** Which chat is open: a tap on a call in it calls again. */
export const here = { current: null };
export const callAgain = (video) => here.current && startCall(here.current.room, here.current.who, !!video);
export const CallButtons = ({ room, who }) => <><button type="button" className="wa-icon" title="Video call" aria-label="Video call" onClick={() => startCall(room, who, true)}><Video size={23} aria-hidden /></button><button type="button" className="wa-icon" title="Voice call" aria-label="Voice call" onClick={() => startCall(room, who, false)}><Phone size={21} aria-hidden /></button></>;
