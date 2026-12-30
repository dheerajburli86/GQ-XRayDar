// Ringtones for calls (owner, 30 Dec 2026): made with the browser's own audio like the other sounds, or a sound file of the person's own, which stays on that device.
// A web app that is closed cannot play them: the phone then sounds for the notification, again every few seconds while it rings.
import { audio, bell, beep, tone } from "./wxSound.js";

const seq = (notes, step, len, vol, f = tone) => (at) => notes.forEach((x, i) => x && f(x, at + i * step, len, vol)), t = (x, at, len, vol) => tone(x, x, at, len, vol);
/** key -> [name, length of one round in seconds, play(at)] */
export const RINGTONES = {
  classic: ["Classic", 3, (at) => [0, 1].forEach((k) => { for (let i = 0; i < 14; i++) beep(i % 2 ? 960 : 800, at + k * 0.95 + i * 0.05, 0.05, 0.2); })],
  morning: ["Morning", 3.6, seq([523, 659, 784, 1047, 784, 659, 523, 0, 587, 698, 880, 1175], 0.24, 0.55, 0.42, t)],
  bells: ["Bells", 3.4, seq([784, 1047, 1319, 1047, 1568], 0.36, 1.3, 0.36, bell)],
  marimba: ["Marimba", 2.6, seq([392, 494, 587, 784, 587, 494, 659, 988], 0.19, 0.3, 0.6, t)],
  tabla: ["Drums", 2.4, (at) => [[0, 190], [0.2, 340], [0.4, 340], [0.6, 150], [0.8, 340], [1.0, 190], [1.2, 150], [1.4, 340]].forEach(([d, f]) => tone(f * 1.5, f * 0.6, at + d, 0.2, 0.75))],
  digital: ["Digital", 2.6, seq([1200, 1500, 1200, 1500, 0, 0, 1200, 1500, 1200, 1500], 0.11, 0.08, 0.22, beep)],
  calm: ["Calm", 4.2, seq([440, 554, 659, 554], 0.75, 1.6, 0.3, t)],
  loud: ["Loud", 2, seq([1300, 0, 1300, 0, 1300, 1300, 0, 1300], 0.18, 0.15, 0.4, beep)],
};
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(`gqta.v1.${k}`)) ?? d; } catch { return d; } };
export const ringKey = () => { const k = get("chat.ringtone", "classic"); return k === "own" || RINGTONES[k] ? k : "classic"; };

// ---- the person's own file, in this browser only (localStorage is too small for it)
const DB = () => new Promise((ok, no) => { const r = indexedDB.open("gq-ring", 1); r.onupgradeneeded = () => r.result.createObjectStore("f"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const at = async (mode, fn) => { const d = await DB(); try { return await new Promise((ok, no) => { const r = fn(d.transaction("f", mode).objectStore("f")); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { d.close(); } };
let own = null; // decoded, for the next call
export async function saveOwn(file) {
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose a sound of at most 12 MB."); const data = await file.arrayBuffer();
  try { own = await audio().decodeAudioData(data.slice(0)); } catch { throw new Error("This file cannot be played. Choose an MP3, M4A or WAV."); }
  await at("readwrite", (s) => s.put({ name: file.name, data }, "ring"));
}
const loadOwn = async () => { if (own) return own; const x = await at("readonly", (s) => s.get("ring")).catch(() => null); if (!x) return null; return (own = await audio().decodeAudioData(x.data.slice(0)).catch(() => null)); };

let live = null; // what sounds now: {timer, buzz, src}
export function stopRing() { const l = live; live = null; if (!l) return; clearInterval(l.timer); clearInterval(l.buzz); clearTimeout(l.once); try { l.src?.stop(); } catch { /* over */ } l.gain?.disconnect(); navigator.vibrate?.(0); }
/** Plays a ringtone until stopRing(), or once to try it. */
export async function startRing(k = ringKey(), { once = false } = {}) {
  stopRing(); const me = (live = {}), ctx = audio(); if (!once) { const buzz = () => navigator.vibrate?.([700, 400, 700]); buzz(); me.buzz = setInterval(buzz, 2600); }
  try {
    if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((ok) => setTimeout(ok, 800))]); if (live !== me) return;
    if (k === "own") { const b = await loadOwn(); if (live !== me) return; if (b) { me.src = ctx.createBufferSource(); me.src.buffer = b; me.src.loop = !once; me.gain = ctx.createGain(); me.src.connect(me.gain).connect(ctx.destination); me.src.start(); if (once) me.once = setTimeout(() => live === me && stopRing(), 8000); window.__wxRing = "own"; return; } }
    const [, len, play] = RINGTONES[k] || RINGTONES.classic; play(0); window.__wxRing = k; if (!once) me.timer = setInterval(() => play(0), len * 1000);
  } catch { /* no sound here: it still vibrates and shows */ }
}
/** What the caller hears while the other phone rings. */
export function startWaitTone() { stopRing(); const me = (live = {}), ctx = audio(), go = () => { try { tone(425, 425, 0, 1, 0.13); tone(450, 450, 0, 1, 0.1); } catch { /* none */ } }; const run = () => { if (live !== me) return; go(); me.timer = setInterval(go, 3500); }; if (ctx.state === "running") run(); else ctx.resume().then(run).catch(() => {}); }
export function endTone() { try { [0, 0.28, 0.56].forEach((a) => tone(420, 420, a, 0.16, 0.2)); } catch { /* none */ } }
