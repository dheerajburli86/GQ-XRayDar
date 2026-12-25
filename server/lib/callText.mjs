// Reads the transcripts filed with NSE into text (no AI), searches them, and gives one company's calls with their transcript, recording and slides.
import { HttpError } from "./http.mjs";
import { filedText } from "./filedDoc.mjs";
const UUID = /^[0-9a-f-]{36}$/i;
export function createCallText({ pool, log = console.log, fetchImpl = fetch, docText = filedText, batch = 6 }) {
  const q = async (sql, a) => (await pool.query(sql, a)).rows;
  let running = false;
  async function tick() {
    if (running) return 0; running = true; let n = 0;
    try {
      const rows = await q(`select i.id, i.symbol, i.instrument_id, i.name, i.at, i.url from tas_interview i left join tas_call_text c on c.id = i.id where i.kind = 'transcript' and (c.id is null or (c.txt is null and c.tries < 3 and c.read_at < now() - interval '6 hours')) order by i.at desc limit $1`, [batch]);
      for (const r of rows) {
        let txt = null, note = null;
        try { txt = await docText(r.url, { fetchImpl }); if (txt.length < 1500) { txt = null; note = "no readable text (scanned, or only a cover letter)"; } } catch (e) { note = String(e.message).slice(0, 200); }
        await pool.query(`insert into tas_call_text (id, symbol, instrument_id, name, at, url, txt, note, tries, read_at) values ($1,$2,$3,$4,$5,$6,$7,$8,1,now()) on conflict (id) do update set txt = excluded.txt, note = excluded.note, tries = tas_call_text.tries + 1, read_at = now()`, [r.id, r.symbol, r.instrument_id, r.name, r.at, r.url, txt?.slice(0, 600_000) ?? null, note]);
        n++;
      }
      if (n && n < batch) log(`[calls] ${n} transcripts read`);
    } finally { running = false; }
    return n;
  }
  return {
    tick,
    /** Words anywhere in any transcript; "exact words" in quotes, or -word to leave out. ids limits it to some companies. */
    async search({ q: words, ids = null, days = 800, limit = 60 }) {
      const s = String(words || "").trim().slice(0, 200); if (s.length < 2) throw new HttpError(400, "Type at least two letters.");
      const good = ids ? ids.filter((x) => UUID.test(x)).slice(0, 500) : null;
      const rows = await q(`with w as (select websearch_to_tsquery('english', $1) t), hit as (select c.id, c.symbol, c.instrument_id, c.name, c.at, c.url, c.txt, ts_rank(c.tsv, w.t) r from tas_call_text c, w where c.tsv @@ w.t and ($2::uuid[] is null or c.instrument_id = any($2)) and c.at > now() - make_interval(days => $3) order by c.at desc limit $4)
        select h.id, h.symbol, h.instrument_id "instrumentId", h.name, h.at, h.url, ts_headline('english', left(h.txt, 250000), (select t from w), 'StartSel="[[", StopSel="]]", MaxFragments=3, MaxWords=32, MinWords=12, FragmentDelimiter=" … "') snippet from hit h order by h.at desc`, [s, good, Math.min(2000, +days || 800), Math.min(100, limit)]);
      const [{ n }] = await q(`select count(*)::int n from tas_call_text where txt is not null`);
      return { rows, searched: n };
    },
    async one(id) { const [r] = await q(`select id, symbol, instrument_id "instrumentId", name, at, url, txt, note from tas_call_text where id = $1`, [String(id)]); if (!r) throw new HttpError(404, "This transcript has not been read yet. It is read within a day of being filed."); return r; },
    /** Everything around one company's calls: transcripts, recordings and slides, newest first. */
    async company(iid) {
      if (!UUID.test(iid)) throw new HttpError(400, "not a company id");
      const calls = await q(`select i.id, i.kind, i.at, i.title, i.url, (c.txt is not null) readable, c.note from tas_interview i left join tas_call_text c on c.id = i.id where i.instrument_id = $1 and i.kind in ('transcript', 'recording') order by i.at desc limit 60`, [iid]);
      const slides = await q(`select id::text id, 'slides' kind, at::timestamp at time zone 'Asia/Kolkata' at, text title, url from tas_filing where instrument_id = $1 and topic = 'Investor Presentation' and url is not null order by at desc limit 40`, [iid]);
      return { items: [...calls, ...slides].sort((a, b) => new Date(b.at) - new Date(a.at)) };
    },
    /** One line of time for a set of companies: calls, recordings, slides, results and insider trades. */
    async timeline(ids, days = 60) {
      const good = (ids || []).filter((x) => UUID.test(x)).slice(0, 400); if (!good.length) return { items: [] };
      const d = Math.min(400, Math.max(1, +days || 60));
      const items = await q(`select * from (
        select i.id, i.kind, i.at, i.symbol, i.instrument_id "instrumentId", i.name, i.title, i.url, i.summary from tas_interview i where i.instrument_id = any($1::uuid[]) and i.kind <> 'other' and i.at > now() - make_interval(days => $2)
        union all select 'f' || f.id, 'slides', f.at::timestamp at time zone 'Asia/Kolkata', f.symbol, f.instrument_id, f.name, f.text, f.url, null from tas_filing f where f.instrument_id = any($1::uuid[]) and f.topic = 'Investor Presentation' and f.at > now() - make_interval(days => $2)
        union all select 'r' || r.seq, 'result', r.at at time zone 'Asia/Kolkata', r.symbol, r.instrument_id, r.name, 'Result for the quarter ended ' || to_char(r.qe, 'DD Mon YYYY') || case when r.cons then ' (consolidated)' else ' (standalone)' end, r.doc, null from tas_result r where r.instrument_id = any($1::uuid[]) and r.at > now() - make_interval(days => $2)
        union all select 'n' || n.id, 'insider', n.at, n.symbol, n.instrument_id, n.name, concat_ws(' ', nullif(n.cat, '-'), lower(n.side), trim(to_char(n.qty, '99,99,99,99,999')), 'shares'), n.url, null from tas_insider n where n.instrument_id = any($1::uuid[]) and n.mode ~* '^(market (purchase|sale)|(block|bulk) deal)$' and n.at > now() - make_interval(days => $2)
        ) x order by at desc limit 600`, [good, d]);
      return { items };
    },
  };
}
