import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

// the browser opens the connections to the data and sign-in servers while the scripts are still downloading
const preconnect = { name: "gq-preconnect", transformIndexHtml: (html) => html.replace("__PRECONNECT__", [process.env.VITE_SUPABASE_URL, process.env.VITE_AUTH_SUPABASE_URL, process.env.VITE_TA_SERVER_URL].filter(Boolean).map((u) => { try { return `<link rel="preconnect" href="${new URL(u).origin}" crossorigin />`; } catch { return ""; } }).join("")) };

export default defineConfig({
  plugins: [react(), preconnect],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1500, sourcemap: false, rollupOptions: { input: { main: "index.html", chat: "chat.html" } } },
});
