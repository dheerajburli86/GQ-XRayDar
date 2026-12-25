// Reads the PDFs companies file with NSE into text (no AI) and searches them, together with the exchange's own one-line text of every filing.
// The newest filings are read first; paperwork that says nothing about the business (depository certificates, price-move letters) is not read.
import { HttpError } from "./http.mjs";
import { filedBytes } from "./filedDoc.mjs";
import { pdfPages } from "./docAsk.mjs";
const UUID = /^[0-9a-f-]{36}$/i;
export const SKIP_TOPICS = ["Certificate under SEBI (Depositories and Participants) Regulations, 2018", "ESOP/ESOS/ESPS", "Spurt in Volume", "Price movement", "Structural Digital Database", "Quarterly Compliance Report on Corporate governance - within 21 days from the end of the quarter", "Analysts/Institutional Investor Meet/Con. Call Updates"];
const MAX_TEXT = 200_000;
/** Pages joined with a mark, so a hit can be traced to its page. */
export const joinPages = (pages) => pages.map((t, i) => `\f${i + 1}\f${t}`).join("\n").slice(0, MAX_TEXT);
/** The page a piece of the joined text stands on: the last mark before it. */
export function pageOf(txt, at) { const m = [...txt.slice(0, at + 1).matchAll(/\f(\d+)\f/g)].at(-1); return m ? +m[1] : null; }
const words = (s) => s.replace(/\[\[|\]\]/g, "").trim();
export function createFilingText({ pool, log = console.log, fetchImpl = fetch, bytes = filedBytes, pages = pdfPages, batch = 5 }) {
  const q = async (sql, a) => (await pool.query(sql, a)).rows;
  let running = false;
  async function tick() {
    if (running) return 0; running = true; let n = 0;
    try {
      const rows = await q(`select f.id, f.instrument_id, f.at, f.url from tas_filing f left join tas_filing_text t on t.id = f.id
        where f.url ilike '%.pdf' and f.at > now() - interval '400 days' and not (f.topic = any($1)) and (t.id is null or (t.txt is null and t.tries < 2 and t.read_at < now() - interval '12 hours')) order by f.at desc limit $2`, [SKIP_TOPICS, batch]);
      for (const r of rows) {
        let txt = null, note = null, count = null;
        try { const p = await pages(await bytes(r.url, { fetchImpl, maxBytes: 12e6 })); count = p.length; txt = joinPages(p); if (p.join("").length < 200) { txt = null; note = "a scan, so it has no readable text"; } } catch (e) { note = String(e.message).slice(0, 200); }
        await pool.query(`insert into tas_filing_text (id, instrument_id, at, pages, txt, note, tries, read_at) values ($1,$2,$3,$4,$5,$6,1,now()) on conflict (id) do update set txt = excluded.txt, pages = excluded.pages, note = excluded.note, tries = tas_filing_text.tries + 1, read_at = now()`, [r.id, r.instrument_id, r.at, count, txt, note]);
        n++;
      }
    } catch (e) { log(`[filing-text] ${e.message}`); } finally { running = false; }
    return n;
  }
  return {
    tick,
    /** Words anywhere: inside the filed document, or in the exchange's own line about it. "exact words" and -word work. */
    async search({ q: text, ids = null, cat = null, limit = 60 }) {
      const s = String(text || "").trim().slice(0, 200); if (s.length < 2) throw new HttpError(400, "Type at least two letters.");
      const good = ids ? ids.filter((x) => UUID.test(x)).slice(0, 500) : null, kind = cat ? String(cat).slice(0, 60) : null;
      const rows = await q(`with w as (select websearch_to_tsquery('english', $1) t),
        hit as (select t.id from tas_filing_text t, w where t.tsv @@ w.t and ($2::uuid[] is null or t.instrument_id = any($2))
          union select f.id from tas_filing f, w where to_tsvector('english', coalesce(f.text, '')) @@ w.t and ($2::uuid[] is null or f.instrument_id = any($2))),
        top as (select f.id, f.at, f.symbol, f.name, f.instrument_id, f.cat, f.topic, f.text, f.url from tas_filing f join hit using (id) where ($4::text is null or f.cat = $4) order by f.at desc limit $3)
        select top.id::text id, top.at::text at, top.symbol, top.name, top.instrument_id "instrumentId", top.cat, top.topic, top.text, top.url, t.pages, (t.tsv @@ (select t from w)) inside, t.txt,
          case when t.tsv @@ (select t from w) then ts_headline('english', t.txt, (select t from w), 'StartSel="[[", StopSel="]]", MaxFragments=2, MaxWords=30, MinWords=12, FragmentDelimiter=" … "') end snippet
        from top left join tas_filing_text t on t.id = top.id order by top.at desc`, [s, good, Math.min(100, limit), kind]);
      const [c] = await q(`select (select count(*)::int from tas_filing) filings, (select count(*)::int from tas_filing_text where txt is not null) read, (select min(at)::date::text from tas_filing) since`);
      return { ...c, rows: rows.map(({ txt, snippet, inside, ...r }) => {
        if (!inside || !snippet) return { ...r, inside: false, page: null, snippet: null };
        const first = words(snippet.split(" … ")[0]).replace(/\f\d+\f/g, "\f").split("\f").sort((a, b) => b.length - a.length)[0].trim(), at = txt.indexOf(first);
        return { ...r, inside: true, page: at >= 0 ? pageOf(txt, at) : null, snippet: snippet.replace(/\f\d*\f?/g, " ").replace(/\s+/g, " ") };
      }) };
    },
  };
}
