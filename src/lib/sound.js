// Notification sounds, made with the browser's own audio (no sound files to load). Kept short and quiet by default.
// The chosen sound and volume are per person (setting `ui.sounds`, synced like other settings).
export const SOUNDS = [
  { value: "off", label: "No sound" },
  { value: "chime", label: "Chime" },
  { value: "pop", label: "Pop" },
  { value: "ding", label: "Ding" },
  { value: "bell", label: "Soft bell" },
  { value: "blip", label: "Double blip" },
];
// each sound: [frequency Hz, start s, length s, wave]
const NOTES = {
  chime: [[880, 0, 0.18, "sine"], [1320, 0.12, 0.28, "sine"]],
  pop: [[620, 0, 0.07, "triangle"]],
  ding: [[1568, 0, 0.5, "sine"]],
  bell: [[660, 0, 0.6, "sine"], [990, 0, 0.45, "sine"], [1320, 0, 0.3, "sine"]],
  blip: [[1046, 0, 0.06, "square"], [1046, 0.11, 0.06, "square"]],
};
let ctx = null;
export function playSound(kind = "chime", volume = 0.6) {
  if (!kind || kind === "off" || !NOTES[kind]) return;
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    const t0 = ctx.currentTime, v = Math.max(0, Math.min(1, +volume || 0)) * 0.25;
    for (const [f, at, len, wave] of NOTES[kind]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = wave; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(v || 0.0001, t0 + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + at); o.stop(t0 + at + len + 0.05);
    }
  } catch { /* audio blocked until the person has clicked somewhere on the page */ }
}
export const DEFAULT_SOUNDS = { chat: "chime", alert: "bell", volume: 0.6, desktopChat: false, desktopAlert: true, quietHours: false, quietFrom: "22:00", quietTo: "07:00" };
/** True inside the person's quiet hours (local time); a window may wrap past midnight. */
export function inQuietHours(p, now = new Date()) {
  if (!p?.quietHours) return false;
  const m = now.getHours() * 60 + now.getMinutes();
  const toM = (s) => { const [h, mi] = String(s || "0:0").split(":").map(Number); return (h || 0) * 60 + (mi || 0); };
  const a = toM(p.quietFrom), b = toM(p.quietTo);
  return a <= b ? m >= a && m < b : m >= a || m < b;
}
