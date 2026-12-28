// The one place that reads PDFs. The work runs in a thread of its own: a long filing no longer stops the server from answering, and whatever the PDF
// library keeps is thrown away with the thread. Before 28 Dec 2026 each reader left its document open in the main process: about 1 MB a filing, five
// filings every 45 seconds, and the server ran out of memory every 1 h 50 min.
import { Worker } from "node:worker_threads";

const PER_THREAD = 40, IDLE_MS = 30_000, TIMEOUT_MS = 120_000;
/** make: builds the worker (a test hands in its own). */
export function createPdfReader({ make = () => new Worker(new URL("./pdfWorker.mjs", import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 1024 } }), perThread = PER_THREAD, idleMs = IDLE_MS, timeoutMs = TIMEOUT_MS } = {}) {
  let worker = null, used = 0, idle = null, current = null, seq = 0;
  const queue = [];
  const drop = () => { const w = worker; worker = null; used = 0; if (w) { w.removeAllListeners?.(); w.on?.("error", () => {}); Promise.resolve(w.terminate()).catch(() => {}); } };
  const settle = (fn) => { const j = current; current = null; clearTimeout(j?.timer); if (j) fn(j); next(); };
  const fail = (msg) => { drop(); settle((j) => j.reject(new Error(msg))); };
  function open() {
    const w = make(); w.unref?.();
    w.on("message", (m) => { if (w !== worker || m.id !== current?.id) return; used += 1; if (used >= perThread) drop(); settle((j) => (m.error ? j.reject(new Error(m.error)) : j.resolve(m.text))); });
    w.on("error", (e) => { if (w === worker) fail(/memory/i.test(e?.message || "") ? "the PDF is too large to read" : `the PDF could not be read (${e?.message || e})`); });
    w.on("exit", () => { if (w === worker) { if (current) fail("the PDF reader stopped"); else drop(); } });
    return w;
  }
  function next() {
    clearTimeout(idle);
    if (current) return;
    const j = queue.shift();
    if (!j) { if (worker) { idle = setTimeout(drop, idleMs); idle.unref?.(); } return; }
    current = j; worker ||= open();
    j.timer = setTimeout(() => fail("the PDF took too long to read"), timeoutMs); j.timer.unref?.();
    const bytes = new Uint8Array(j.buf); // a copy: the caller's buffer stays usable
    worker.postMessage({ id: j.id, mode: j.mode, bytes }, [bytes.buffer]);
  }
  return {
    /** mode: "pages" (one text a page), "text" (all in one) or "layout" (lines and column gaps kept) */
    read: (buf, mode = "pages") => new Promise((resolve, reject) => { queue.push({ id: ++seq, buf, mode, resolve, reject }); next(); }),
    close: drop, get waiting() { return queue.length + (current ? 1 : 0); },
  };
}
const shared = createPdfReader();
export const readPdf = shared.read;
