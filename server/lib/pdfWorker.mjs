// The thread behind pdf.mjs: reads one PDF at a time and always closes it.
import { parentPort } from "node:worker_threads";
import { extractText, getDocumentProxy } from "unpdf";

/** Lines and column gaps kept: items on one line are joined by two spaces when there is a visible gap, so a table reads as a table. */
async function layout(pdf) {
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p), tc = await page.getTextContent();
    const items = tc.items.filter((it) => typeof it.str === "string" && it.str.trim() !== "").map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || it.str.length * 4 }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    let line = [], y0 = null;
    const flush = () => {
      if (!line.length) return;
      line.sort((a, b) => a.x - b.x);
      let t = "", end = null;
      for (const it of line) { t += end == null ? it.s : it.x - end > 6 ? `  ${it.s}` : it.x - end > 0.5 ? ` ${it.s}` : it.s; end = it.x + it.w; }
      out.push(t); line = [];
    };
    for (const it of items) { if (y0 == null || Math.abs(it.y - y0) > 3) { flush(); y0 = it.y; } line.push(it); }
    flush(); out.push(""); page.cleanup();
  }
  return out.join("\n");
}
export async function readOne(bytes, mode) {
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  try {
    if (mode === "layout") return await layout(pdf);
    const { text } = await extractText(pdf, { mergePages: mode === "text" });
    return Array.isArray(text) ? (mode === "text" ? text.join("\n") : text.map((t) => String(t || ""))) : mode === "text" ? String(text || "") : [String(text || "")];
  } finally { await pdf.loadingTask.destroy().catch(() => {}); }
}
parentPort?.on("message", async ({ id, mode, bytes }) => {
  try { parentPort.postMessage({ id, text: await readOne(bytes, mode) }); } catch (e) { parentPort.postMessage({ id, error: String(e?.message || e).slice(0, 300) }); }
});
