// GLOCOM / LOCOM category line graph: the nine category names placed on one vertical axis, strongest at the top
// (band first: 1 dark green .. 5 dark red; inside a band the order is a display choice, not a rating).
// A line is the category a group held each week; a week with no category (too few stocks) is a gap, never zero.
import { GLOCOM_LABELS, GLOCOM_RULES, NEUTRAL } from "./glocom.js";

export const CATEGORY_ORDER = ["US 80 80", "LTS 80", "US 60 60", "LTS 60", "Neutral 40 60", "LTW 40", "UW 40 40", "UW 30 30", "LTW 30"];

/** 9 = strongest (top) .. 1 = weakest (bottom); null for an unknown or missing category. */
export function categoryLevel(label) {
  const i = CATEGORY_ORDER.indexOf(label);
  return i < 0 ? null : CATEGORY_ORDER.length - i;
}

/** Points of one group's line for the weeks of one year (or all): [{ i, date, label, level }] with a gap where level is null. */
export function categoryLine(dates, labels, year = null) {
  const out = [];
  for (let i = 0; i < dates.length; i++) {
    if (year && !String(dates[i]).startsWith(String(year))) continue;
    const label = labels?.[i] ?? null;
    out.push({ i, date: dates[i], label, level: categoryLevel(label) });
  }
  return out;
}

/** The sheet's own labels must all be placed on the axis, in band order. */
export const categoryOrderIsComplete = () => GLOCOM_LABELS.length === CATEGORY_ORDER.length && GLOCOM_LABELS.every((l) => CATEGORY_ORDER.includes(l));
export const bandOf = (label) => (label === NEUTRAL.label ? NEUTRAL.code : GLOCOM_RULES.find((r) => r.label === label)?.code ?? null);
