// The small sounds of GQ Chat (owner, 30 Dec 2026): a "tak" when a message goes out, a soft pop when one comes in while the chat is open, two notes when it
// comes in another chat (that one the person chooses, TONES). Made with the browser's own audio, no recorded files. A web app cannot give the phone a sound
// for a notification that comes while the app is closed: the phone plays its own then, and the person changes it in the phone's settings.
let ctx = null;
const make = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
if (typeof window !== "undefined") window.addEventListener("pointerdown", () => { try { if (make().state === "suspended") ctx.resume(); } catch { /* no sound here */ } }, { passive: true }); // phones allow sound only after a touch
export const soundsOn = () => { try { return localStorage.getItem("gqta.v1.chat.sounds") !== "false"; } catch { return true; } };
export const audio = make;
export const tone = (from, to, at, len, vol) => { const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02); };
const tick = (at, len, vol) => { const n = Math.ceil(ctx.sampleRate * len), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 4; const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = "bandpass"; f.frequency.value = 2400; f.Q.value = 0.9; g.gain.value = vol; s.connect(f).connect(g).connect(ctx.destination); s.start(ctx.currentTime + at); };
export const bell = (f, at, len, vol) => { tone(f, f * 0.999, at, len, vol); tone(f * 2.76, f * 2.75, at, len * 0.45, vol * 0.35); };
export const beep = (f, at, len, vol) => { const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.type = "square"; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.setValueAtTime(vol, t + len - 0.02); g.gain.linearRampToValueAtTime(0.0001, t + len); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.02); };
/** The sounds for a new message: key -> [name, play]. */
export const TONES = {
  two: ["Two notes", () => { tone(740, 760, 0, 0.16, 0.45); tone(1100, 1120, 0.13, 0.32, 0.45); }],
  bell: ["Bell", () => bell(880, 0, 1.4, 0.5)],
  chime: ["Chime", () => [523, 659, 784, 1047].forEach((f, i) => bell(f, i * 0.13, 0.9, 0.32))],
  marimba: ["Marimba", () => [[392, 0], [587, 0.12], [494, 0.24], [784, 0.36]].forEach(([f, at]) => tone(f, f, at, 0.28, 0.6))],
  drop: ["Drop", () => { tone(420, 1300, 0, 0.12, 0.5); tone(520, 1600, 0.16, 0.12, 0.45); }],
  soft: ["Soft", () => { tone(520, 525, 0, 0.5, 0.25); tone(660, 665, 0.18, 0.7, 0.22); }],
  alert: ["Loud alert", () => [0, 0.16, 0.32, 0.75, 0.91, 1.07].forEach((at) => beep(1250, at, 0.11, 0.3))],
  ring: ["Long ring", () => [0, 0.9, 1.8].forEach((at) => { for (let i = 0; i < 8; i++) beep(i % 2 ? 960 : 800, at + i * 0.06, 0.06, 0.22); })],
};
export const toneKey = () => { try { const k = JSON.parse(localStorage.getItem("gqta.v1.chat.tone") || "null"); return TONES[k] ? k : "two"; } catch { return "two"; } };
const phone = typeof navigator !== "undefined" && /android|iphone|ipad|ipod/i.test(navigator.userAgent);
let rang = 0;
/** One alert for one message: the page's own look and the push of the same message come within seconds of each other. "played" | "off" | "no" (the phone should sound). */
export async function ring(from = "page") {
  if (document.hidden && phone) return "no"; if (!soundsOn()) return "off"; // a phone holds back the sound of a page in the background
  const t = Date.now(); if (t - rang < (from === "push" ? 4000 : 9000)) return "played";
  try { if (make().state !== "running") await Promise.race([ctx.resume(), new Promise((ok) => setTimeout(ok, 300))]); if (ctx.state !== "running") return "no"; rang = t; chatSound("other"); return "played"; } catch { return "no"; }
}
// a page that was asleep gets old requests when it wakes: those are not played (Sir, 30 Dec 2026: "it beeps when I open the app")
if (typeof window !== "undefined" && window.__SS_CHAT) navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.type === "ring" && Date.now() - e.data.at < 2000) ring("push").then((r) => e.ports[0]?.postMessage(r)); });
/** Plays one to listen to it, also while sounds are off. */
export function tryTone(k) { try { const go = () => TONES[k][1](); if (make().state === "running") go(); else ctx.resume().then(go).catch(() => {}); } catch { /* no sound here */ } }
const SOUND = { send: () => { tick(0, 0.022, 0.5); tone(1150, 520, 0, 0.055, 0.22); }, in: () => { tone(420, 780, 0, 0.075, 0.24); }, other: () => (TONES[toneKey()] || TONES.two)[1]() };
export function chatSound(kind) { if (!soundsOn()) return; try { if (make().state !== "running") { ctx.resume().then(() => SOUND[kind]?.()).catch(() => {}); return; } SOUND[kind]?.(); window.__wxSounds = [...(window.__wxSounds || []), kind]; } catch { /* no sound here */ } }
