// How GQ Chat looks for one person: wallpaper (one for all chats, or its own for a chat), letters, and the nicknames they give people.
// Kept in the synced documents chat.look and chat.nicks, so it follows the account. Nobody else sees any of it. Pure, tested.
import { stickerOk } from "../../server/lib/stickers.mjs";
export { stickerOk };
const svg = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'>${body}</svg>`)}")`;
const candles = (c) => svg(132, 96, [[14, 40, 30], [40, 28, 26], [66, 46, 20], [92, 18, 34], [116, 32, 24]].map(([x, y, h], i) => `<path d='M${x} ${y - 9}v${h + 18}' stroke='${c}'/><rect x='${x - 4.5}' y='${y}' width='9' height='${h}' rx='1.5' ${i % 2 ? `fill='${c}'` : `fill='none' stroke='${c}'`}/>`).join(""));
const graph = (c) => svg(80, 80, `<path d='M0 .5h80M.5 0v80' stroke='${c}'/><path d='M0 20.5h80M0 40.5h80M0 60.5h80M20.5 0v80M40.5 0v80M60.5 0v80' stroke='${c}' stroke-opacity='.45'/>`);
const lines = (c) => svg(240, 120, [18, 42, 66, 90, 114].map((y) => `<path d='M0 ${y}c40-22 80-22 120 0s80 22 120 0' fill='none' stroke='${c}'/>`).join(""));
const dots = (c) => `radial-gradient(${c} 1.2px, transparent 1.2px)`;
const D = "rgba(255,255,255,.07)", L = "rgba(0,0,0,.07)";
/** out = your own bubbles, in = other people's. `null` colours = the app's own. */
export const WALLPAPERS = [
  { key: "dots", label: "Dots", pattern: dots, size: "20px 20px", dark: null, light: null },
  { key: "plain", label: "Plain", pattern: null, dark: null, light: null },
  { key: "candles", label: "Candles", pattern: candles, dark: null, light: null },
  { key: "graph", label: "Graph paper", pattern: graph, dark: null, light: null },
  { key: "waves", label: "Waves", pattern: lines, dark: null, light: null },
  { key: "forest", label: "Forest", pattern: lines, dark: { wall: "#0b1a14", in: "#17281f", out: "#1f5a40" }, light: { wall: "#dfeae2", in: "#ffffff", out: "#bfe3cc" } },
  { key: "ocean", label: "Ocean", pattern: lines, dark: { wall: "#07172a", in: "#13263d", out: "#1d4c82" }, light: { wall: "#dce8f5", in: "#ffffff", out: "#b9d6f5" } },
  { key: "dusk", label: "Dusk", pattern: dots, size: "20px 20px", dark: { wall: "#1b1230", in: "#2a2044", out: "#553a8f" }, light: { wall: "#e9e2f6", in: "#ffffff", out: "#d5c4f3" } },
  { key: "rose", label: "Rose", pattern: dots, size: "20px 20px", dark: { wall: "#26101a", in: "#3a1d2a", out: "#7d2d4c" }, light: { wall: "#f8e3ea", in: "#ffffff", out: "#f4c1d1" } },
  { key: "sand", label: "Sand", pattern: graph, dark: { wall: "#1f1910", in: "#30281b", out: "#674e23" }, light: { wall: "#f0e7d5", in: "#ffffff", out: "#e6d2a5" } },
];
export const CHAT_SIZES = [12, 13, 14, 15, 16, 18, 20, 22, 24];
/** The typeface picked for the letters of a chat. "app" = the one the whole app uses. The rest are the app's own font files (lib/fonts.js) or faces every device has. */
export const CHAT_FONTS = [
  { key: "app", label: "Same as the app" }, { key: "geist", label: "Geist" }, { key: "instrument", label: "Instrument Sans" }, { key: "easy", label: "Easy reading" }, { key: "terminal", label: "Terminal" },
  { key: "serif", label: "Serif", css: 'Georgia, "Times New Roman", serif' }, { key: "hand", label: "Handwriting", css: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive' }, { key: "round", label: "Rounded", css: 'ui-rounded, "Arial Rounded MT Bold", "Nunito", "Trebuchet MS", sans-serif' },
];
const BASE = { dark: { wall: "#000000", in: "#18181a", out: "#2b2b30" }, light: { wall: "#f4f4f4", in: "#ffffff", out: "#e2e2e4" } }; // as in theme.css
/** The wallpaper of one chat: its own when it has one, else the one for all chats. */
export const wallOf = (look, roomId) => { const k = (roomId && look?.rooms?.[roomId]) || look?.wall || "dots"; return k === "photo" ? "photo" : WALLPAPERS.some((w) => w.key === k) ? k : "dots"; };
export function setWall(look, key, roomId = null) {
  const next = { ...(look || {}) };
  if (!roomId) return { ...next, wall: key };
  const rooms = { ...(next.rooms || {}) }; if (key == null) delete rooms[roomId]; else rooms[roomId] = key;
  return { ...next, rooms };
}
/** Style of the chat area: css variables read by styles.css / chatLook.css. photo = data address of the person's own picture on this device. */
export function lookStyle(look, roomId, theme, photo = null) {
  const key = wallOf(look, roomId), dark = theme === "dark", b = BASE[dark ? "dark" : "light"], s = { "--wa-wall": b.wall, "--wa-in": b.in, "--wa-out": b.out }, w = WALLPAPERS.find((x) => x.key === key) || WALLPAPERS[0];
  if (key === "photo" && photo) { s["--wa-pat"] = `linear-gradient(${dark ? "rgba(0,0,0,.45),rgba(0,0,0,.45)" : "rgba(255,255,255,.25),rgba(255,255,255,.25)"}), url("${photo}")`; s["--wa-pat-size"] = "cover"; }
  else {
    s["--wa-pat"] = w.pattern ? w.pattern(dark ? D : L) : "none"; s["--wa-pat-size"] = w.size || "auto";
    const c = w[dark ? "dark" : "light"]; if (c) { s["--wa-wall"] = c.wall; s["--wa-in"] = c.in; s["--wa-out"] = c.out; }
  }
  if (CHAT_SIZES.includes(+look?.size)) s["--wa-letters"] = `${look.size}px`;
  return s;
}
// ---- nicknames: {userId: "name"}
export const nickOf = (nicks, id, name) => (id && nicks?.[id]) || name;
export function setNick(nicks, id, text) {
  const next = { ...(nicks || {}) }, t = String(text || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!id) return next; if (t) next[id] = t; else delete next[id];
  return next;
}
export const stickerUrl = (a) => (stickerOk(a) ? `/stickers/${a.pack}/${a.id}.${a.pack === "gif" ? "bin" : a.pack === "3d" ? "webp" : "svg"}` : null);
export const findStickers = (list, q) => { const w = String(q || "").toLowerCase().split(/\s+/).filter(Boolean); return w.length ? list.filter(([, n]) => w.every((x) => n.includes(x))) : list; };
