// Changes of auditor, directors and top managers, and related-party disclosures, read from the topic of each NSE filing. Facts as filed. Pure.
const R = [["Auditor", /auditor/i], ["Top manager", /\bkmp\b|key managerial|managing director|chief|\bc[efo]o\b|company secretary|compliance officer/i], ["Director", /director/i], ["Related party", /related part/i], ["Management", /management|resignation|appointment|cessation/i]];
export const PEOPLE_KINDS = R.map(([k]) => k);
/** -> {kind, move} or null when the filing is about something else. */
export function peopleChange(topic, text = "") {
  const t = `${topic || ""} ${text || ""}`, hit = R.find(([k, r]) => (k === "Management" ? /^(change in management|resignation|appointment|cessation)/i.test(topic || "") : r.test(k === "Related party" ? t : topic || ""))) || null;
  if (!hit) return null;
  if (hit[0] !== "Related party" && !/auditor|director|management|resignation|appointment|cessation|kmp/i.test(topic || "")) return null;
  const move = /resign|cessation|step(s|ped)? down|vacat|demise|removal/i.test(t) ? "Left" : /appoint/i.test(t) ? "Joined" : "Changed";
  return { kind: hit[0], move: hit[0] === "Related party" ? "Disclosed" : move };
}
/** Companies with several people leaving, or an auditor leaving, in the rows given. */
export function peopleSummary(rows) {
  const by = new Map();
  for (const r of rows) { const x = by.get(r.symbol) || { symbol: r.symbol, name: r.name, id: r.instrument_id, left: 0, joined: 0, auditor: 0, last: "" }; if (r.move === "Left") x.left++; if (r.move === "Joined") x.joined++; if (r.kind === "Auditor") x.auditor++; if (r.at > x.last) x.last = r.at; by.set(r.symbol, x); }
  return [...by.values()].filter((x) => x.left >= 2 || x.auditor).sort((a, b) => b.left + 2 * b.auditor - (a.left + 2 * a.auditor));
}
