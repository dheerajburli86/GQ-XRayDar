import { isRestricted } from "./audience.js";
// Features hidden from version 1 because the data behind them is incomplete.
// Hiding is one line here and fully reversible: delete the key to bring a feature back.
// Each entry says why, so the next person does not have to guess.
export const HIDDEN = {
  chartEvents: "Chart events tab: there is no corporate-event / economic-calendar feed, so it would be an empty calendar.",
};
/** Hidden for everyone (HIDDEN) or, for an outside member, an in-house page (src/lib/audience.js). */
export const isHidden = (key) => Object.prototype.hasOwnProperty.call(HIDDEN, key) || isRestricted(key);

/** Owner, 2026-11-20: hide crypto everywhere in XRayDar for now. Set to false to bring it back (also restore the Crypto ticker category). */
export const HIDE_CRYPTO = true;

/** Owner, 2026-11-20: voice input (the mic buttons) is hidden for now. Set to false to bring it back. */
export const HIDE_VOICE = true;
