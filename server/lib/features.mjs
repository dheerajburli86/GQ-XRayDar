// The team's feature list (table tas_feature), read and added to from the chat group it belongs to (tas_room.features_on).
// The database posts every addition and every change of status in that group (migration 20261224000700).
import { readFile } from "node:fs/promises";
import { HttpError } from "./http.mjs";
export const FEATURE_STATUS = ["Not started", "In progress", "Work in progress", "In review", "Done", "Live", "Blocked"];
const text = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export function createFeatures({ pool, community }) {
  async function room(user, roomId) {
    const r = await community.membership(user, roomId);
    if (!r?.my_role) throw new HttpError(403, "you are not a member of this conversation");
    if (!r.features_on) throw new HttpError(404, "this conversation has no feature list");
    return r;
  }
  const out = (r) => ({ id: Number(r.id), no: r.no, section: r.section, sub: r.sub_section, title: r.title, detail: r.detail, today: r.today, status: r.status, progress: r.progress, priority: r.priority, source: r.source, askedBy: r.asked_by, target: r.target, note: r.note, updatedAt: r.updated_at, needsPaid: !!r.needs_paid });
  const COLS = "id, no, section, sub_section, title, detail, today, status, progress, priority, source, asked_by, target::text as target, note, updated_at, needs_paid";
  return {
    async list(user, roomId) {
      const r = await room(user, roomId);
      const { rows } = await pool.query(`select ${COLS} from tas_feature order by id`);
      return { features: rows.map(out), canEdit: community.manage(user, r), statuses: FEATURE_STATUS };
    },
    async add(user, roomId, b) {
      await room(user, roomId);
      const title = text(b?.title, 200); if (title.length < 4) throw new HttpError(400, "Give the feature a name (at least 4 characters).");
      const dup = await pool.query(`select no, title from tas_feature where lower(title) = lower($1) limit 1`, [title]);
      if (dup.rows.length) throw new HttpError(409, `That is already on the list${dup.rows[0].no ? ` as ${dup.rows[0].no}` : ""}.`);
      const { rows } = await pool.query(`insert into tas_feature (section, title, detail, priority, source, asked_by, no)
        values ('New ideas', $1, nullif($2, ''), $3, nullif($4, ''), $5, 'N-' || (select count(*) + 1 from tas_feature where no like 'N-%')) returning ${COLS}`,
      [title, text(b?.detail, 1000), ["High", "Medium", "Low"].includes(b?.priority) ? b.priority : "Medium", text(b?.source, 400), user.displayName || user.name || user.email]);
      return out(rows[0]);
    },
    async change(user, roomId, id, b) {
      const r = await room(user, roomId);
      if (!community.manage(user, r)) throw new HttpError(403, "only the owner or an admin of the group can change the list");
      if (!FEATURE_STATUS.includes(b?.status)) throw new HttpError(400, "unknown status");
      const { rows } = await pool.query(`update tas_feature set status = $2, note = coalesce(nullif($3, ''), note), progress = case when $2 in ('Live', 'Done') then 1 when $2 = 'Not started' then 0 else progress end, updated_at = now() where id = $1 returning ${COLS}`, [Number(id) || 0, b.status, text(b.note, 600)]);
      if (!rows.length) throw new HttpError(404, "no such feature");
      return out(rows[0]);
    },
  };
}

/** The first fill: the 788 rows of the roadmap tracker of 24 Dec 2026. Runs only while the table is empty, and says nothing in the chat. */
export async function seedFeatures(pool, log = console.log) {
  const { rows } = await pool.query(`select count(*)::int n from tas_feature`);
  if (rows[0].n) return 0;
  const list = await readFile(new URL("../data/features_20261224.json", import.meta.url), "utf8");
  const c = await pool.connect();
  try {
    await c.query("begin"); await c.query(`select set_config('tas.feature_quiet', '1', true)`);
    const r = await c.query(`insert into tas_feature (no, section, sub_section, title, detail, today, status, progress, priority, source, asked_by, target)
      select x->>0, x->>1, x->>2, x->>3, x->>4, x->>5, x->>6, (x->>7)::real, x->>8, x->>9, x->>10, (x->>11)::date from jsonb_array_elements($1::jsonb) with ordinality t(x, o) order by o on conflict (no) do nothing`, [list]);
    await c.query("commit"); log(`[features] list filled: ${r.rowCount} rows`); return r.rowCount;
  } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
}
