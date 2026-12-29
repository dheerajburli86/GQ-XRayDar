import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
// the stickers are the ones of GQ Chat
const stickers = { name: "ss-stickers", closeBundle: () => cpSync(here("../../public/stickers"), here("./dist/stickers"), { recursive: true }) };
export default defineConfig({ root: here("."), plugins: [react(), stickers], build: { outDir: here("./dist"), emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500 } });
