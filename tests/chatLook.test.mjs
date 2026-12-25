import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { WALLPAPERS, wallOf, setWall, lookStyle, setNick, nickOf, stickerOk, stickerUrl, findStickers } from "../src/lib/chatLook.js";
import { GIFS, STICKERS, GQ_STICKERS } from "../src/lib/stickerList.js";
import { DOC_KEYS } from "../server/lib/userdata.mjs";

test("a chat uses its own wallpaper, else the common one, else the original", () => {
  let l = setWall({}, "ocean"); l = setWall(l, "rose", "r1");
  assert.equal(wallOf(l, "r1"), "rose"); assert.equal(wallOf(l, "r2"), "ocean"); assert.equal(wallOf(null, "r1"), "dots"); assert.equal(wallOf({ wall: "gone" }), "dots");
  assert.equal(wallOf(setWall(l, null, "r1"), "r1"), "ocean");
  assert.equal(lookStyle(l, "r1", "dark")["--wa-wall"], WALLPAPERS.find((w) => w.key === "rose").dark.wall);
  assert.equal(lookStyle({ size: 18 }, null, "light")["--wa-letters"], "18px"); assert.equal(lookStyle({ size: "9px;}" }, null, "light")["--wa-letters"], undefined);
});
test("letters stay readable on every coloured wallpaper, in both themes", () => {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const w of WALLPAPERS) for (const [t, ink] of [["dark", "#ffffff"], ["light", "#111111"]]) if (w[t]) for (const k of ["in", "out"]) assert.ok(ratio(ink, w[t][k]) >= 6, `${w.key} ${t} ${k}`);
});
test("a nickname is trimmed, blank removes it, and the real name stays when there is none", () => {
  const n = setNick({}, "u1", "  Alok   Sir "); assert.equal(nickOf(n, "u1", "Alok B"), "Alok Sir"); assert.equal(nickOf(n, "u2", "Ravi"), "Ravi"); assert.deepEqual(setNick(n, "u1", " "), {});
});
test("a sticker message can only name a file of the library", () => {
  assert.equal(stickerUrl({ pack: "gif", id: "1f680" }), "/stickers/gif/1f680.bin");
  for (const a of [{ pack: "gif", id: "../../x" }, { pack: "http", id: "1f680" }, { pack: "constructor", id: "1f680" }, { pack: "3d", id: "a.b" }, null]) assert.ok(!stickerOk(a));
});
test("every sticker in the list exists on disk, and the licences are shipped", () => {
  for (const [p, l] of [["gif", GIFS], ["3d", STICKERS], ["gq", GQ_STICKERS]]) for (const [id] of l) assert.ok(fs.existsSync(`public${stickerUrl({ pack: p, id })}`), `${p} ${id}`);
  const t = fs.readFileSync("public/stickers/LICENCES.txt", "utf8"); assert.match(t, /CC BY 4\.0/); assert.match(t, /MIT License/);
  assert.ok(findStickers(GIFS, "rocket").length && !findStickers(GIFS, "zzz").length);
});
test("the chat look and nicknames are kept with the account", () => { for (const k of ["chat.look", "chat.nicks"]) assert.ok(DOC_KEYS.test(k)); });
