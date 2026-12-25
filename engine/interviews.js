// Management interviews: which TV clip is an interview with a listed company's management (by its title), which exchange filing is a call transcript
// or recording, the shape of an AI reading, and the rule behind "look at first". Pure helpers; the reading is a summary of what was said, not advice.
export const INTERVIEWS_VERSION = "1.0";
export const TONES = ["Positive", "Mixed", "Negative"];

const ROLE = /\b(MD|CEO|CFO|COO|CMD|Jt\.? ?MD|chair(?:man|person|woman)|(?:co-?)?founders?|promoters?|managing director|whole[- ]time director|executive director|(?:top )?management|president)\b/;
// Hindi: "... se" (with), "ne bataya" (told), "baatcheet" (conversation), "kya bole" (what he said)
const HINDI = /(से\s|से$|बताय|बातचीत|बोले|साथ|जानें|जानिए)/;
const TALK = /\b(interview|exclusive|in conversation|one[- ]on[- ]one|speaks? (?:to|with|exclusively)|talks? to|tells|explains?|says|said|reveals|outlines|discusses|on (?:its |the )?(?:Q[1-4]|FY\d\d|growth|outlook|guidance|order ?book|margins?|expansion|demerger|results|capex|demand|earnings))\b/i;
const NOT = /\b(live|breaking|headlines|bulletin|stocks? to (?:buy|watch)|top \d+|brokerage|target price|technical (?:view|call))\b/i;
/** Does a clip's title read like management talking? */
export const isInterviewTitle = (t) => { const s = String(t || ""); return !NOT.test(s) && (ROLE.test(s) || /\b(chairman|founder|managing director|management)\b/i.test(s) || /\b(interview|exclusive|in conversation)\b/i.test(s)) && (TALK.test(s) || HINDI.test(s)); };

const TAIL = new Set(["LIMITED", "LTD", "INC", "INCORPORATED", "CORP", "CORPORATION", "COMPANY", "CO", "PLC", "THE", "HOLDINGS", "HOLDING", "GROUP", "INDIA", "SA", "NV", "AG", "CLASS", "COMMON", "STOCK", "SHARES", "ORDINARY", "A", "B"]);
// one-word names that are ordinary words, or words shared by many companies: never enough by themselves
const COMMON = new Set("GLOBAL UNITED INDIAN INDIA NATIONAL FIRST STAR PAGE BLUE GREEN GOLD SILVER ORIENT ASIAN GENERAL STANDARD PRIME CAPITAL ENERGY POWER STEEL MEDIA DIGITAL FINANCE BANK HOME CITY FUTURE SPEED TARGET VISION UNITY SMART TOTAL MODERN CENTURY ROYAL SUPREME PREMIER SHARE MARKET TRADE GROWTH FOCUS IMPACT MASTER CLEAN FRESH ELITE ACE KEY NEXT NEW BEST TRUE BLOCK VISA GAP SNAP MATCH ROOT TREE WAVE SIGNAL UNIQUE ORIENTAL EASTERN WESTERN SOUTHERN NORTHERN CENTRAL DELTA ALPHA OMEGA SIGMA SUMMIT EAGLE LION TIGER SUN MOON EARTH SKY OCEAN RIVER MOUNTAIN STONE CROWN KING QUEEN MAX MINI MEGA SUPER ULTRA PLUS PRO ONE TWO EXCEL VITAL ACTIVE DYNAMIC MOTHER FATHER MANAGEMENT RESULTS SERVICE SERVICES EXPERT CONSUMER FASHION RETAIL".split(" "));
const words = (s) => String(s || "").normalize("NFKD").replace(/&/g, " AND ").replace(/['’.]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
/** The part of a company name people say aloud: "Titan Company Limited" -> ["TITAN"]. */
export function coreName(name) {
  const w = words(name).map((x) => x.toUpperCase());
  while (w.length > 1 && TAIL.has(w[w.length - 1])) w.pop();
  while (w.length > 1 && w[0] === "THE") w.shift();
  return w;
}
/** secs -> (title) => matched securities. Two or more name words must appear in order; a one-word name must be capitalised, unique and not an ordinary word. */
export function companyMatcher(secs) {
  const byFirst = new Map(), n1 = new Map(), first = new Map(); // first: the only company whose name starts with that word
  for (const s of secs) {
    const c = coreName(s.name); if (!c.length || c.join("").length < 3) continue;
    if (c.length === 1) { if (c[0].length < 4 || COMMON.has(c[0]) || /^\d+$/.test(c[0])) continue; n1.set(c[0], (n1.get(c[0]) || 0) + 1); }
    else if (c.every((x) => COMMON.has(x))) continue;
    if (c.length > 1) first.set(c[0], first.has(c[0]) ? null : s); else first.set(c[0], null);
    if (!byFirst.has(c[0])) byFirst.set(c[0], []); byFirst.get(c[0]).push({ s, c });
  }
  return (title) => {
    const raw = words(title), up = raw.map((x) => x.toUpperCase()), hits = [];
    for (let i = 0; i < up.length; i++) for (const { s, c } of byFirst.get(up[i]) || []) {
      if (!c.every((x, k) => up[i + k] === x)) continue;
      if (c.length === 1 && (n1.get(c[0]) > 1 || !/^[A-Z]/.test(raw[i]))) continue;
      hits.push({ s, i, len: c.length });
    }
    // "Robinhood CEO ..." for Robinhood Markets: the first word alone, only when no other company starts with it and a job title follows
    up.forEach((x, i) => { const s = first.get(x); if (s && x.length >= 5 && !COMMON.has(x) && /^[A-Z]/.test(raw[i]) && /^(CEO|CFO|COO|MD|CMD|Chairman|Chairperson|Founder|Management|Promoter)s?$/i.test(raw[i + 1] || "")) hits.push({ s, i, len: 1 }); });
    // "Tata Consumer Products" must not also match a shorter name inside it
    const keep = hits.filter((h) => !hits.some((o) => o !== h && o.len > h.len && o.i <= h.i && o.i + o.len >= h.i + h.len));
    return [...new Map(keep.map((h) => [h.s.id, h.s])).values()];
  };
}
/** An investor-call filing: its transcript, its recording, or neither (a schedule, a presentation). */
export function callKind(text, url = "") {
  const t = `${text || ""} ${String(url).split("/").pop().replace(/[_.-]+/g, " ")}`;
  if (/\btran?s?criptt?s?\b|transcript/i.test(t)) return "transcript";
  if (/\b(audio|video|recordings?|recorded|record)\b|audiorec|recording/i.test(t)) return "recording";
  return null;
}
const line = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
/** What the AI returned -> a safe, bounded reading, or null when it is not usable. */
/** The subjects a call can be marked with; anything else the reader offers is dropped. */
export const CALL_TAGS = ["Demand", "Margins", "Orders", "New capacity", "Exports", "Prices", "Raw material costs", "Debt", "Acquisitions", "New products", "Regulation", "Hiring", "Loans and deposits", "Bad loans"];
export function cleanReading(j) {
  if (!j || typeof j !== "object") return null;
  const tone = TONES.find((t) => t.toLowerCase() === String(j.tone || "").trim().toLowerCase()), summary = line(j.summary, 900);
  if (!tone || summary.length < 20) return null;
  const list = (a) => (Array.isArray(a) ? a : []).map((x) => line(x, 260)).filter((x) => x.length > 3).slice(0, 6);
  const tags = [...new Set((Array.isArray(j.tags) ? j.tags : []).map((x) => CALL_TAGS.find((t) => t.toLowerCase() === String(x).trim().toLowerCase())).filter(Boolean))].slice(0, 6);
  return { tone, summary, positives: list(j.positives), negatives: list(j.negatives), guidance: list(j.guidance), tags };
}
/** The three plain checks behind "Look at first". Every one must be known and true. */
export function lookFirst({ tone, epsGrowth, aboveAvg }) {
  const checks = [{ label: "Management sounded positive", ok: tone == null ? null : tone === "Positive" }, { label: "Profit per share is up on a year ago", ok: epsGrowth == null ? null : epsGrowth > 0 }, { label: "Price is above its 200-day average", ok: aboveAvg == null ? null : !!aboveAvg }];
  return { checks, pass: checks.every((c) => c.ok === true) };
}

/** Which readings need a look right away, and why. Three reasons, all facts already held: a negative tone; a tone that fell from the company's
 *  previous reading; or management sounding positive while profit per share and the price both point down. Newest first, one line a company. */
const TONE_RANK = { Negative: 0, Mixed: 1, Positive: 2 };
export function lookNow(items, factsOf = () => ({})) {
  const by = new Map(); for (const x of items) if (x.tone) { const k = x.instrumentId || x.symbol; if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
  const out = [];
  for (const l of by.values()) {
    l.sort((a, b) => String(b.at).localeCompare(String(a.at))); const x = l[0], prev = l[1], f = factsOf(x) || {}, why = [];
    if (x.tone === "Negative") why.push("Management sounded negative");
    if (prev && TONE_RANK[x.tone] < TONE_RANK[prev.tone]) why.push(`Tone fell from ${prev.tone} to ${x.tone}`);
    if (x.tone === "Positive" && f.epsGrowth != null && f.epsGrowth < 0 && f.aboveAvg === false) why.push("Sounded positive, but profit per share fell and the price is below its 200-day average");
    if (why.length) out.push({ item: x, why });
  }
  return out.sort((a, b) => b.why.length - a.why.length || String(b.item.at).localeCompare(String(a.item.at)));
}
