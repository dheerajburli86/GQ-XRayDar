// Shared by the server and the page (no Node APIs here).
// ---- stickers: a message carries the pack and the id only, never an address
export const PACKS = { gif: "gif", "3d": "3d", gq: "gq" };
export const stickerOk = (a) => !!a && Object.hasOwn(PACKS, String(a.pack)) && /^[a-z0-9_-]{2,60}$/.test(String(a.id || ""));
