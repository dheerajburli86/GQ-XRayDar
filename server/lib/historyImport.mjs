// Import older daily bars (stock, index or ETF) from a CSV / Excel file into tas_history_import (owner, 15 Dec 2026:
// the providers give ~5,000 sessions; a file reaches further back). Preview by default; only bars BEFORE the first
// stored bar are kept; on the dates both have, the file must agree with the stored closes (or be rescaled onto them).
import { parseHistoryCsv, overlapCheck } from "../../engine/historyImport.js";
import { xlsxToCsv, kindOf } from "./importer.mjs";

export function createHistoryImport({ pool }) {
  async function stored(id) {
    const { rows } = await pool.query(`select date::text d, close from price_history where instrument_id = $1 and close > 0 order by date`, [id]);
    return { time: rows.map((r) => r.d), close: rows.map((r) => +r.close) };
  }
  async function run(userId, body) {
    const id = String(body.ref || body.instrumentId || "").replace(/^s:/, "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Object.assign(new Error("pick the stock, index or ETF first"), { status: 400 });
    const { rows: ins } = await pool.query(`select id, symbol, name from instruments where id = $1`, [id]);
    if (!ins.length) throw Object.assign(new Error("no such instrument"), { status: 404 });
    let text = body.text || "";
    if (body.file?.data) {
      const buf = Buffer.from(String(body.file.data).replace(/^data:[^,]*,/, ""), "base64");
      if (buf.length > 20 * 1024 * 1024) throw Object.assign(new Error("file over 20 MB"), { status: 413 });
      text = kindOf(body.file.name, body.file.type) === "xlsx" ? await xlsxToCsv(buf) : buf.toString("utf8");
    }
    const { rows, errors } = parseHistoryCsv(text, { dayFirst: body.dayFirst !== false });
    if (!rows.length) throw Object.assign(new Error(errors[0] || "no rows read"), { status: 400 });
    const st = await stored(id);
    const first = st.time[0] || null;
    const { overlap, ratio } = overlapCheck(rows, st);
    const agrees = ratio == null || Math.abs(ratio - 1) <= 0.02;
    const scale = !agrees && body.rescale === true ? 1 / ratio : 1;
    const older = rows.filter((r) => !first || r.date < first).map((r) => ({ ...r, open: r.open != null ? r.open * scale : null, high: r.high != null ? r.high * scale : null, low: r.low != null ? r.low * scale : null, close: r.close * scale }));
    const gapDays = first && older.length ? Math.round((Date.parse(first) - Date.parse(older[older.length - 1].date)) / 86400000) : null;
    const summary = {
      instrument: { id, symbol: ins[0].symbol, name: ins[0].name }, fileRows: rows.length, fileFrom: rows[0].date, fileTo: rows[rows.length - 1].date,
      storedFrom: first, toAdd: older.length, addFrom: older[0]?.date || null, addTo: older[older.length - 1]?.date || null, gapDays,
      overlapDays: overlap, overlapRatio: ratio != null ? Math.round(ratio * 10000) / 10000 : null, rescaled: scale !== 1, errors, applied: false,
      warnings: [
        ...(overlap === 0 ? ["The file shares no dates with the stored prices, so it could not be checked against them. Make sure it is the same instrument, in the same currency and units."] : []),
        ...(!agrees && scale === 1 ? [`On the ${overlap} dates both have, the file's closes are ${ratio.toFixed(4)}x the stored ones (a different unit, currency or split adjustment). Tick “Rescale onto the stored prices” to fit it, or fix the file.`] : []),
        ...(gapDays > 10 ? [`There is a ${gapDays}-day gap between the file's last date and the first stored date.`] : []),
      ],
    };
    if (!older.length) return { ...summary, note: "Nothing to add: the file has no dates before the stored history." };
    if (body.apply !== true) return { ...summary, note: "Preview only: nothing was saved. Send again with apply: true to add these bars." };
    if (!agrees && scale === 1) throw Object.assign(new Error(summary.warnings[summary.warnings.length - (gapDays > 10 ? 2 : 1)]), { status: 400 });
    for (let i = 0; i < older.length; i += 2000) {
      const ch = older.slice(i, i + 2000);
      await pool.query(`insert into tas_history_import (instrument_id, date, open, high, low, close, volume, source, imported_by, imported_at)
        select $1::uuid, d::date, o, h, l, c, v, $8, $9::uuid, now() from unnest($2::text[], $3::float8[], $4::float8[], $5::float8[], $6::float8[], $7::float8[]) as t(d, o, h, l, c, v)
        on conflict (instrument_id, date) do update set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close, volume = excluded.volume, source = excluded.source, imported_by = excluded.imported_by, imported_at = now()`,
      [id, ch.map((r) => r.date), ch.map((r) => r.open), ch.map((r) => r.high), ch.map((r) => r.low), ch.map((r) => r.close), ch.map((r) => r.volume), String(body.file?.name || body.source || "csv").slice(0, 120), userId]);
    }
    return { ...summary, applied: true, note: `${older.length} older bars added (${summary.addFrom} to ${summary.addTo}). Charts show them now; the nightly engine run uses them from tomorrow.` };
  }
  async function list() {
    const { rows } = await pool.query(`select h.instrument_id::text id, i.symbol, i.name, count(*)::int n, min(h.date)::text "from", max(h.date)::text "to", max(h.imported_at) at from tas_history_import h left join instruments i on i.id = h.instrument_id group by 1, 2, 3 order by max(h.imported_at) desc limit 500`);
    return rows;
  }
  async function remove(id) { const r = await pool.query(`delete from tas_history_import where instrument_id = $1`, [String(id).replace(/^s:/, "")]); return { removed: r.rowCount }; }
  return { run, list, remove };
}
