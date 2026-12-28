// NSDL's fortnightly sector file. The depository's site does not allow programs, so a person downloads it and an in-house member adds it on the page.
import { parseFpiCsv } from "../../engine/fpiSector.js";
import { HttpError } from "./http.mjs";
export function createFpiSector({ pool }) {
  let kept = null;
  return {
    async rows() {
      if (kept && Date.now() - kept.at < 600_000) return kept.v;
      const { rows } = await pool.query("select d::text d, sector, auc_cr auc, net_cr net, source from tas_fpi_sector order by d, sector").catch((e) => { if (e.code === "42P01") return { rows: [] }; throw e; });
      kept = { at: Date.now(), v: { rows } }; return kept.v;
    },
    async load(text) {
      let p; try { p = parseFpiCsv(text); } catch (e) { throw new HttpError(400, e.message); }
      if (!p.rows.length) throw new HttpError(400, "No usable row was found in the file."); if (p.bad) throw new HttpError(400, `${p.bad} rows have a missing or wrong date, sector or number. Nothing was saved.`);
      const n = new Map(); for (const r of p.rows) n.set(r.d, (n.get(r.d) || 0) + 1); const thin = [...n].find(([, k]) => k < 15); if (thin) throw new HttpError(400, `${thin[0]} has only ${thin[1]} sectors. Nothing was saved.`);
      await pool.query("insert into tas_fpi_sector (d, sector, auc_cr, net_cr, source, at) select x.d, x.sector, x.auc, x.net, x.source, now() from json_to_recordset($1::json) x(d date, sector text, auc float8, net float8, source text) on conflict (d, sector) do update set auc_cr = excluded.auc_cr, net_cr = excluded.net_cr, source = excluded.source, at = now()", [JSON.stringify(p.rows)]);
      kept = null; const dates = [...n.keys()]; return { rows: p.rows.length, fortnights: dates.length, from: dates[0], to: dates.at(-1) };
    },
  };
}
