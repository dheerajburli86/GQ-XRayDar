import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1500, sourcemap: false, rollupOptions: { input: { main: "index.html", chat: "chat.html" } } },
});
