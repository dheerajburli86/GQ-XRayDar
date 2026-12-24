// The text of a PDF a company filed with NSE. Only the exchange's own archive is fetched, whatever address is asked for.
import { pdfToText } from "./importer.mjs";
export const isFiledUrl = (u) => { try { const x = new URL(u); return x.protocol === "https:" && /^(?:nsearchives|archives|www)\.nseindia\.(?:com|in)$/.test(x.hostname) && !x.username && !x.port; } catch { return false; } };
export async function filedText(url, { read = pdfToText, ...o } = {}) { return String(await read(await filedBytes(url, o))).split("\0").join(""); }
/** kind "pdf" or "xml": the raw document, checked to be what it says. */
export async function filedBytes(url, { fetchImpl = fetch, maxBytes = 20e6, kind = "pdf" } = {}) {
  if (!isFiledUrl(url)) throw new Error("not an exchange document");
  const r = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(40_000), headers: { "user-agent": "Mozilla/5.0", accept: "*/*" } });
  if (!r.ok) throw new Error(`the exchange answered HTTP ${r.status}`);
  if (+(r.headers.get("content-length") || 0) > maxBytes) throw new Error("the document is too large to read");
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > maxBytes) throw new Error("the document is too large to read");
  if (kind === "pdf" && b.subarray(0, 1024).indexOf("%PDF") < 0) throw new Error("the document is not a PDF");
  return b;
}
