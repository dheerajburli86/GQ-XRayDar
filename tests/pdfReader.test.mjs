import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { jsPDF } from "jspdf";
import { createPdfReader, readPdf } from "../server/lib/pdf.mjs";

const make = (pages) => { const d = new jsPDF(); pages.forEach((t, i) => { if (i) d.addPage(); [].concat(t).forEach((x, k) => d.text(x, 10, 20 + k * 10)); }); return Buffer.from(d.output("arraybuffer")); };
test("a PDF is read page by page, as one text and with its columns, and the caller's bytes stay usable", async () => {
  const buf = make([["Order won from NTPC", "Rs 450 crore"], "Second page"]), size = buf.length;
  const p = await readPdf(buf); assert.equal(p.length, 2); assert.match(p[0], /Order won from NTPC/); assert.match(p[1], /Second page/);
  assert.match(await readPdf(buf, "text"), /NTPC[\s\S]*Second page/); assert.match(await readPdf(buf, "layout"), /Order won from NTPC\nRs 450 crore/);
  assert.equal(buf.length, size); assert.equal(buf.subarray(0, 4).toString(), "%PDF");
});
test("a file that is not a PDF is an error, and the next one is still read", async () => {
  await assert.rejects(readPdf(Buffer.from("not a pdf"))); assert.match((await readPdf(make(["Fine"])))[0], /Fine/);
});
test("the thread is replaced after a number of files, after a crash and after a hang, and no request is lost", async () => {
  let made = 0, ended = 0;
  const reader = createPdfReader({ perThread: 2, idleMs: 5, timeoutMs: 40, make: () => { made += 1; const w = new EventEmitter(); w.terminate = () => { ended += 1; };
    w.postMessage = (m) => setTimeout(() => { const t = Buffer.from(m.bytes).toString(); if (t === "crash") w.emit("error", new Error("Worker terminated due to reaching memory limit")); else if (t !== "hang") w.emit("message", { id: m.id, text: [t] }); }, 1); return w; } });
  const r = await Promise.allSettled(["a", "b", "c", "crash", "d", "hang", "e"].map((x) => reader.read(Buffer.from(x))));
  assert.deepEqual(r.map((x) => x.value?.[0] || x.reason.message), ["a", "b", "c", "the PDF is too large to read", "d", "the PDF took too long to read", "e"]);
  assert.equal(made, 4); await new Promise((x) => setTimeout(x, 25)); assert.equal(ended, 4); assert.equal(reader.waiting, 0);
});
