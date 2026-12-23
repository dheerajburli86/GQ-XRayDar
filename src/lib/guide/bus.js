// The guide's switchboard: any part of the app asks for the welcome screen, a demonstration or "take me there" by event,
// so nothing has to import the guide itself (components/Guide.jsx listens).
export const GUIDE_PREFS = { welcome: "full", voice: false, demo: true };
const send = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));
/** Open Ray: greeting, sections, "type what you want". */
export const openGuide = (q = "") => send("gqta-guide-open", { q });
/** Demonstrate a page or feature; null = the page on screen. step = open at that step (a sub-section such as a tab). */
export const startTour = (key, { step = 0, only = false } = {}) => send("gqta-tour", { key, step, only });
/** Show where a page sits in the menu, then open it. then: "tour" starts its demonstration once it has opened. */
export const guideTo = (key, { step = null, then = null } = {}) => send("gqta-guide-to", { key, step, then });

/** Good morning until noon, good afternoon until five, good evening after that (and through the night). */
export function greeting(date = new Date()) {
  const h = date.getHours();
  return h >= 4 && h < 12 ? "Good morning" : h >= 12 && h < 17 ? "Good afternoon" : "Good evening";
}
/** "DHEERAJ BURLI" / "dheeraj.burli@x.com" -> "Dheeraj" */
export function firstName(me) {
  const raw = String(me?.displayName || me?.username || String(me?.email || "").split("@")[0] || "").trim().split(/[\s._]+/)[0].replace(/\d+$/, "");
  return raw.length < 2 ? "" : raw[0].toUpperCase() + raw.slice(1).toLowerCase();
}
