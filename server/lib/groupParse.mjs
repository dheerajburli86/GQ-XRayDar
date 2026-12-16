// "/remind" time words, read in India time (IST, UTC+5:30). Pure: no clock, no network.
const IST = 330 * 60_000;
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const UNIT = { m: 60_000, min: 60_000, mins: 60_000, minute: 60_000, minutes: 60_000, h: 3_600_000, hr: 3_600_000, hrs: 3_600_000, hour: 3_600_000, hours: 3_600_000, d: 86_400_000, day: 86_400_000, days: 86_400_000, w: 604_800_000, week: 604_800_000, weeks: 604_800_000 };
const istParts = (ms) => { const d = new Date(ms + IST); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay() }; };
const at = (y, mo, d, h, mi) => Date.UTC(y, mo, d, h, mi) - IST;

/** "in 2h", "tomorrow 9am", "today 18:30", "friday 4pm", "2026-12-20 09:30"; optional leading daily / weekdays / weekly. */
export function parseWhen(input, nowMs = Date.now()) {
  let s = String(input || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;
  let recur = null;
  const rec = s.match(/^(daily|every day|weekdays|every weekday|weekly|every week)\b\s*/);
  if (rec) { recur = /weekday/.test(rec[1]) ? "weekdays" : /week/.test(rec[1]) ? "weekly" : "daily"; s = s.slice(rec[0].length); if (!s) s = "9am"; }
  const rel = s.match(/^in (\d+(?:\.\d+)?) ?([a-z]+)$/);
  if (rel && UNIT[rel[2]]) return { due: nowMs + Math.round(Number(rel[1]) * UNIT[rel[2]]), recur };
  let timePart = null;
  const tm = s.match(/(?:^|\s|at )(\d{1,2})(?::(\d{2}))? ?(am|pm)?$/);
  if (tm && (tm[3] || tm[2] || /\bat \d/.test(s))) {
    let h = Number(tm[1]); const mi = tm[2] ? Number(tm[2]) : 0;
    if (tm[3] === "pm" && h < 12) h += 12; if (tm[3] === "am" && h === 12) h = 0;
    if (h > 23 || mi > 59) return null;
    timePart = { h, mi }; s = s.slice(0, tm.index).replace(/\bat$/, "").trim();
  }
  const n = istParts(nowMs);
  let y = n.y, mo = n.mo, d = n.d, explicit = true;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) { y = +iso[1]; mo = +iso[2] - 1; d = +iso[3]; }
  else if (s === "tomorrow") { const t = istParts(nowMs + 86_400_000); ({ y, mo, d } = t); }
  else if (s === "today" || s === "tonight") { /* today */ }
  else if (DAYS.includes(s.replace(/^next /, ""))) {
    const want = DAYS.indexOf(s.replace(/^next /, "")); let add = (want - n.dow + 7) % 7; if (add === 0) add = 7;
    const t = istParts(nowMs + add * 86_400_000); ({ y, mo, d } = t);
  } else if (s === "") explicit = false;
  else return null;
  if (!timePart) timePart = (s === "tonight") ? { h: 20, mi: 0 } : { h: 9, mi: 0 };
  let due = at(y, mo, d, timePart.h, timePart.mi);
  if (!explicit && due <= nowMs) due += 86_400_000; // a bare time that already passed means tomorrow
  if (due <= nowMs && !iso && !recur) return null;
  return { due, recur };
}

/** The next time a repeating reminder is due after `fromMs`. */
export function nextDue(dueMs, recur) {
  if (!recur) return null;
  let t = dueMs;
  const step = recur === "weekly" ? 7 * 86_400_000 : 86_400_000;
  do { t += step; } while (recur === "weekdays" && [0, 6].includes(new Date(t + IST).getUTCDay()));
  return t;
}

export const fmtIst = (ms) => new Date(ms + IST).toISOString().replace("T", " ").slice(0, 16) + " IST";
