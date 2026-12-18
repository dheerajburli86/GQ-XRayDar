// Business calendars. Dates are ISO strings everywhere (never round-trip a session date through the local timezone).
const pad = (n) => String(n).padStart(2, "0");
export const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
export function addDays(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export const dayOfWeek = (iso) => new Date(iso + "T00:00:00Z").getUTCDay(); // 0 = Sunday
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

/** A market calendar: weekend days (default Sat/Sun) and a set of holiday ISO dates. */
export function makeCalendar({ id = "DEFAULT", weekend = [0, 6], holidays = [] } = {}) {
  const hol = new Set(holidays);
  const isBusinessDay = (iso) => !weekend.includes(dayOfWeek(iso)) && !hol.has(iso);
  const nextBusinessDay = (iso) => { let d = iso; for (let i = 0; i < 400; i++) { if (isBusinessDay(d)) return d; d = addDays(d, 1); } throw new Error(`calendar ${id}: no business day found after ${iso}`); };
  const prevBusinessDay = (iso) => { let d = iso; for (let i = 0; i < 400; i++) { if (isBusinessDay(d)) return d; d = addDays(d, -1); } throw new Error(`calendar ${id}: no business day found before ${iso}`); };
  /** n business days after `iso` (n >= 0). A non-business `iso` is first moved to the next business day. */
  const addBusinessDays = (iso, n) => {
    let d = n === 0 ? iso : nextBusinessDay(iso), left = Math.abs(n);
    const step = n < 0 ? -1 : 1;
    if (n === 0) return d;
    while (left > 0) { d = addDays(d, step); if (isBusinessDay(d)) left--; }
    return d;
  };
  return { id, weekend, holidays: [...hol], isBusinessDay, nextBusinessDay, prevBusinessDay, addBusinessDays };
}

/** Settlement date = trade date + rule.days business days on the SETTLEMENT calendar (T+0 stays on the trade date if it is a business day). */
export function settlementDate(tradeDate, rule, calendar) {
  const n = rule?.days ?? 2;
  return calendar.addBusinessDays(tradeDate, n);
}
