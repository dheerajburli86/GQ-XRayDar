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
const doodles = (c) => { // our own little drawings: bubble, rupee note, chart, cup, star, plane, book, bulb, clock, leaf, cloud, key, heart, envelope
  const d = ["M4 5h20v13H13l-5 5v-5H4z", "M2 6h24v14H2zM14 9.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7M6 9v8M22 9v8", "M3 24V4M3 24h22M8 19v-5M13 19V9M18 19v-7M23 19V6", "M5 8h14v8a6 6 0 01-6 6h-2a6 6 0 01-6-6zM19 10h3a3 3 0 010 6h-3M9 2v3M14 2v3", "M14 3l3.4 7 7.6 1-5.600 5.300 1.400 7.700-6.800-3.700-6.800 3.700 1.400-7.700L3 11l7.600-1z", "M3 13L25 4l-7 20-5-8zM13 16L25 4", "M4 5c4-1.500 7-1 10 1 3-2 6-2.500 10-1v16c-4-1.500-7-1-10 1-3-2-6-2.500-10-1zM14 6v16", "M14 3a7.500 7.500 0 00-4 13.800V20h8v-3.200A7.500 7.500 0 0014 3M11 24h6", "M14 3a11 11 0 100 22 11 11 0 000-22M14 8v6l4 3", "M5 23C4 11 11 4 24 4c0 13-7 20-16 18M5 23L16 12", "M8 20a5 5 0 010-10 7 7 0 0113-1 5.500 5.500 0 01-1 11z", "M9 9a5 5 0 100 10 5 5 0 000-10M14 14h12M21 14v5M25 14v4", "M14 23C-2 13 7 1 14 8c7-7 16 5 0 15z", "M3 6h22v16H3zM3 7l11 9 11-9"];
  const at = [[8, 10], [62, 2], [118, 14], [172, 4], [226, 16], [34, 52], [92, 60], [146, 50], [200, 62], [252, 54], [6, 104], [58, 112], [116, 100], [170, 114], [224, 104], [32, 156], [90, 162], [142, 152], [198, 164], [250, 154], [4, 206], [60, 214], [114, 204], [168, 216], [222, 206], [36, 254], [94, 262], [148, 252], [202, 264], [254, 256]];
  return svg(292, 300, `<g fill='none' stroke='${c}' stroke-width='1.3' stroke-linejoin='round' stroke-linecap='round'>${at.map(([x, y], i) => `<path transform='translate(${x} ${y}) rotate(${(i * 37) % 50 - 25} 14 14)' d='${d[(i * 5) % d.length]}'/>`).join("")}${at.map(([x, y]) => `<circle cx='${x + 42}' cy='${y + 32}' r='1.6'/>`).join("")}</g>`);
};
WALLPAPERS.unshift({ key: "doodles", label: "Drawings", pattern: doodles, dark: null, light: null });
/** GQ Chat, the separate app, starts from its own colours and the drawings. */
export function setSkin() { BASE.dark = { wall: "#0c1317", in: "#1f2a30", out: "#12553f" }; BASE.light = { wall: "#efe9df", in: "#ffffff", out: "#d8f6cd" }; start = "doodles"; }
let start = "dots";
export const wallOf = (look, roomId) => { const k = (roomId && look?.rooms?.[roomId]) || look?.wall || start; return k === "photo" ? "photo" : WALLPAPERS.some((w) => w.key === k) ? k : start; };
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
