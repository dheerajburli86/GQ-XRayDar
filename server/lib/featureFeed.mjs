// The feature list group inside GQ Chat (Shankar Sir and owner, 30 Dec 2026). The list itself stays in XRayDar's database
// (tas_feature), which calls POST /api/feed/features every minute (tas_feature_sync): it brings new posts and the rows of the list
// that changed (its messages must stay under about 60 KB, so a long list or a picture comes in pieces), and takes away what somebody added or changed here. GQ Chat holds no key of XRayDar, only the SHA-256 of the caller's key.
import crypto from "node:crypto";
import { HttpError } from "./http.mjs";
import { createFeatures } from "./features.mjs";

const COLS = ["id", "no", "section", "sub_section", "title", "detail", "today", "status", "progress", "priority", "source", "asked_by", "target", "note", "updated_at", "needs_paid"];
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

export function createFeatureFeed({ pool, community, keyHash, notify = async () => {}, told = async () => {}, log = console.log }) {
  const late = (kind, detail) => pool.query(`insert into ss_feature_change (kind, detail) values ($1, $2)`, [kind, JSON.stringify(detail)]);
  const list = createFeatures({ pool, community });
  const allowed = (header) => {
    const key = /^Feed (.{20,200})$/.exec(String(header || ""))?.[1]; if (!/^[0-9a-f]{64}$/.test(keyHash || "") || !key) return false;
    return same(crypto.createHash("sha256").update(key).digest(), Buffer.from(keyHash, "hex"));
  };
  const room = async (c = pool) => (await c.query(`select id, name from tas_room where features_on order by created_at limit 1`)).rows[0];

  const parts = new Map(); // a picture on its way, in pieces: file id -> [base64, ...]
  function part({ fileId, n, of, data }) { if (!(of > 0 && of <= 60 && n >= 0 && n < of)) throw new HttpError(400, "bad piece"); if (parts.size > 5) parts.clear(); const l = parts.get(fileId) || Array(of).fill(null); l[n] = String(data); parts.set(fileId, l); return l.filter(Boolean).length; }
  const whole = (f) => { const l = f.data ? [f.data] : parts.get(f.fileId); if (!l?.every(Boolean)) throw new HttpError(409, `the picture ${f.name} is not complete`); return Buffer.from(l.join(""), "base64"); };

  /** Makes the group once, or adds people to it. Members are given by @username; one that does not exist stops everything. */
  async function setup(b) {
    const want = (b.members || []).map((m) => ({ role: m.role === "owner" ? "owner" : "member", username: String(m.username).toLowerCase() }));
    const { rows } = await pool.query(`select id, lower(username) username, coalesce(display_name, name) name from tas_user where lower(username) = any($1)`, [want.map((m) => m.username)]);
    const people = want.map((m) => ({ ...rows.find((x) => x.username === m.username), ...m })), missing = people.filter((p) => !p.id); if (missing.length) throw new HttpError(400, `no such person: ${missing.map((p) => p.username).join(", ")}`);
    const owner = people.find((p) => p.role === "owner"); let r = await room();
    if (!r) { if (!owner) throw new HttpError(400, "the group needs an owner"); r = (await pool.query(`insert into tas_room (kind, name, description, visibility, created_by, features_on) values ('group', $1, $2, 'private', $3, true) returning id, name`, [String(b.name).slice(0, 80), String(b.description || "").slice(0, 300), owner.id])).rows[0]; }
    const added = [];
    for (const p of people) { const x = await pool.query(`insert into tas_room_member (room_id, user_id, role, last_read_id) values ($1, $2, $3, (select coalesce(max(id), 0) from tas_message where room_id = $1)) on conflict do nothing`, [r.id, p.id, p.role]); if (x.rowCount) added.push(p.id); }
    if (owner) told({ id: owner.id, name: owner.name }, r, added).catch((e) => log(`[feed] ${e.message}`));
    return { room: r.id, added: added.length };
  }

  async function take(b) {
    const out = {}; if (b.people) out.people = (await pool.query(`select username, coalesce(display_name, name) as name, created_at, seen_at from tas_user order by created_at`)).rows; // to choose whom to add
    if (b.setup) out.setup = await setup(b.setup); if (b.part) out.part = part(b.part);
    const fresh = [], c = await pool.connect();
    try {
      await c.query("begin"); const st = (await c.query(`select post from ss_feature_feed where id = 1 for update`)).rows[0], r = await room(c); if (!r) { await c.query("rollback"); return { ...out, waiting: "no group yet" }; }
      let last = Number(st.post);
      for (const p of (b.posts || []).slice().sort((x, y) => x.id - y.id)) {
        if (!(p.id > last)) continue;
        const by = p.by ? (await c.query(`select id from tas_user where lower(username) = lower($1)`, [p.by])).rows[0]?.id : null;
        for (const f of p.files || []) await c.query(`insert into tas_file (id, owner_id, room_id, name, mime, size, data) values ($1, $2, $3, $4, $5, octet_length($6::bytea), $6) on conflict (id) do nothing`, [f.fileId, by, r.id, f.name, f.mime, whole(f)]);
        const m = (await c.query(`insert into tas_message (room_id, user_id, bot, body, attachments, created_at) values ($1, $2, $3, $4, $5, $6) returning id`, [r.id, by, !by, String(p.body || "").slice(0, 8000), JSON.stringify((p.files || []).map(({ data: _data, ...f }) => ({ type: "file", ...f }))), p.at])).rows[0];
        last = p.id; if (p.quiet) await c.query(`update tas_room_member set last_read_id = $2 where room_id = $1`, [r.id, m.id]); else fresh.push({ id: Number(m.id), body: p.body, author: { id: by, name: "GQ Bot" } });
        await c.query(`update tas_room set last_msg_at = greatest(last_msg_at, $2) where id = $1`, [r.id, p.at]);
      }
      if (b.done) await c.query(`delete from ss_feature_change where id <= $1`, [b.done]);
      const changes = (await c.query(`select id::float8 id, kind, detail from ss_feature_change order by id limit 100`)).rows;
      // something added here is still on its way to XRayDar: the list that knows it comes with the next call
      const rows = b.rows || [], gone = b.gone || [];
      if (!changes.length && (rows.length || gone.length)) {
        await c.query(`delete from tas_feature t where t.id = any($1::bigint[]) or t.id = any($2::bigint[]) or t.no = any($3::text[]) or (t.id >= 1000000000 and (not $5 or lower(t.title) = any($4::text[])))`, [rows.map((x) => x.id), gone, rows.map((x) => x.no).filter(Boolean), rows.map((x) => String(x.title).toLowerCase()), !!b.more]); // numbers from 1000000000 = added here, now known to XRayDar under its own number
        if (rows.length) await c.query(`insert into tas_feature (${COLS.join(", ")}) select ${COLS.map((k) => `x.${k}`).join(", ")} from jsonb_populate_recordset(null::tas_feature, $1::jsonb) x`, [JSON.stringify(rows)]);
      }
      await c.query(`update ss_feature_feed set post = $1 where id = 1`, [last]); await c.query("commit");
      Object.assign(out, { post: last, rows: !changes.length, changes });
      for (const p of b.posts || []) for (const f of p.files || []) parts.delete(f.fileId);
      for (const m of fresh) notify(r.id, m).catch((e) => log(`[feed] ${e.message}`));
      return out;
    } catch (e) { await c.query("rollback").catch(() => {}); throw e; } finally { c.release(); }
  }
  return {
    allowed, take, list: list.list,
    async add(user, roomId, b) { const f = await list.add(user, roomId, b); await late("add", { title: f.title, detail: f.detail, priority: f.priority, source: f.source, askedBy: f.askedBy }); return f; },
    async change(user, roomId, id, b) { const f = await list.change(user, roomId, id, b); await late("status", { title: f.title, status: f.status }); return f; }, // by title: something added here a moment ago has no number of XRayDar yet
  };
}
