// Read a CSV / text file, or the first sheet of an Excel (.xlsx) file, as CSV text for the import parsers.
import { loadExcel } from "./bigLibs.js";
const csvCell = (v) => {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") v = v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((x) => x.text).join("") : "");
  const s = String(v ?? "");
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function fileToCsvText(file) {
  if (!/\.xlsx$/i.test(file.name)) {
    if (/\.xls$/i.test(file.name)) throw new Error("Old .xls files are not supported: save it as .xlsx or .csv first.");
    return file.text();
  }
  const ExcelJS = await loadExcel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("That Excel file has no sheets.");
  const lines = [];
  ws.eachRow({ includeEmpty: false }, (row) => { const n = row.cellCount; const c = []; for (let i = 1; i <= n; i++) c.push(csvCell(row.getCell(i).value)); lines.push(c.join(",")); });
  return lines.join("\n");
}
