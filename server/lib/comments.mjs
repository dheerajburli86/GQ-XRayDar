// Comments under a stock or a shared item (tas_comment). A shared item's comments are open only to people who can see the item. Text only; authors by display name.
import { HttpError } from "./http.mjs";
const UUID = /^[0-9a-f-]{36}$/i;
export function createComments({ pool, community }) {
  async function check(user, topic) {
    const [kind, id] = String(topic || "").split(":"); if (!["stock", "share"].includes(kind) || !UUID.test(id || "")) throw new HttpError(400, "unknown topic");
    if (kind === "share") await community.getShare(user, id); // throws when this person may not see it
    return `${kind}:${id.toLowerCase()}`;
  }
  return {
    async list(user, topic) { const t = await check(user, topic); const { rows } = await pool.query("select c.id::int, c.text, c.created_at, c.user_id, coalesce(u.display_name, u.name, 'Member') who from tas_comment c join tas_user u on u.id = c.user_id where c.topic = $1 and not c.hidden order by c.id desc limit 200", [t]); return rows.map((r) => ({ id: r.id, text: r.text, at: r.created_at, who: r.who, mine: r.user_id === user.id })); },
    async add(user, topic, text) { const t = await check(user, topic), s = String(text || "").trim().slice(0, 2000); if (!s) throw new HttpError(400, "Write something first."); await pool.query("insert into tas_comment (topic, user_id, text) values ($1, $2, $3)", [t, user.id, s]); return this.list(user, t); },
    async hide(user, id) { const { rowCount } = await pool.query("update tas_comment set hidden = true where id = $1 and (user_id = $2 or $3)", [+id || 0, user.id, !!user.isAdmin]); if (!rowCount) throw new HttpError(404, "no such comment of yours"); return { ok: true }; },
  };
}
