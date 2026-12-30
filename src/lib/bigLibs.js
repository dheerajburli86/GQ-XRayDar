// The big libraries that are only needed for a file (Excel, PDF, a picture of the page). They are loaded as whole files whose name follows their own
// content: a new version of the app does not rename them, so a tab that stayed open during an update still finds them ("Failed to fetch dynamically
// imported module: exceljs", Alok Sir, 30 Dec 2026).
import excelUrl from "exceljs/dist/exceljs.min.js?url";
import pdfUrl from "jspdf/dist/jspdf.umd.min.js?url";
import canvasUrl from "html2canvas/dist/html2canvas.min.js?url";
const kept = {};
const add = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error("load")); }; document.head.appendChild(s); });
const lib = (key, src, get, what) => (kept[key] ||= add(src).catch(() => new Promise((r) => setTimeout(r, 800)).then(() => add(src))).then(() => { const x = get(); if (!x) throw new Error("empty"); return x; })
  .catch(() => { delete kept[key]; throw new Error(`${what} could not be loaded. Check the internet connection, refresh the page and try again.`); }));
export const loadExcel = () => lib("excel", excelUrl, () => window.ExcelJS, "The Excel reader");
export const loadPdf = () => lib("pdf", pdfUrl, () => window.jspdf, "The PDF maker");
export const loadHtml2canvas = () => lib("canvas", canvasUrl, () => window.html2canvas, "The picture maker");
