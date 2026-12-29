import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// the stickers are the ones of GQ Chat
const stickers = { name: "ss-stickers", closeBundle: () => cpSync(here("../../public/stickers"), here("./dist/stickers"), { recursive: true }) };
// sw.js carries the version of what was built, so that a phone notices a change and never one where there is none
const stamp = { name: "ss-stamp", closeBundle: () => { const f = (n) => readFileSync(here(`./dist/${n}`), "utf8"), v = createHash("sha256").update(f("index.html") + f("boot.js") + f("sw.js")).digest("hex").slice(0, 12); writeFileSync(here("./dist/sw.js"), f("sw.js").replace(/const VERSION = "[^"]*"/, `const VERSION = "ss-${v}"`)); } };
export default defineConfig({ root: here("."), plugins: [react(), stickers, stamp], build: { outDir: here("./dist"), emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500 } });
