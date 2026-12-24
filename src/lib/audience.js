// Who sees what (owner, 9 Dec 2026). Every account is an IN-HOUSE member (sees everything) or an OUTSIDE member
// (sees the public product). The server decides (tas_user.audience, returned by /api/me); the app hides the in-house
// pages from the menu, search, the Start page and shortcuts, and shows "not available" if one is opened by link.
// Without a TA server (local demo) everything is shown, as there is no account to ask.
//
// INHOUSE_ONLY is the one list: add a page key here to keep it in-house.
export const INHOUSE_ONLY = new Set([
  "connect",     // Connect AI Apps (MCP): broker, exchange and CMIE data may not go to outside members yet
  "histimport",  // Import Price History (changes shared data)
  "indexsets",   // GQ Index and US ETF Index
  "imbeti",      // IMB / ETI characteristics
  "grir",        // GRIR pages of IMB runs
  "pms",         // PMS
  "pmsledger",   // PMS Ledger (backend screens)
  "paper",       // Practice portfolio
  "ww",          // Weight Watcher
  "etfperf",     // ETF fund performance
  "indices",     // CW / EW hierarchy & weights
  "glocom",      // GLOCOM / LOCOM
  "gport",       // GLOCOM category portfolios
  "rsgloloc",    // RS GloLoc Umbrella Strategy (relative strength + GLOCOM / LOCOM)
  "breadthan",   // Breadth analyser (CCR)
  "scores",      // AI setup scores
  "early",       // Early-stage scanner
  "rs",          // Relative strength
  "screens", "screens/RSIMMA", "screens/RSCMMA", "screens/RSIACC", "screens/RSCACC", // Analyst-style stacked screens
]);

/**
 * A TA server older than this change sends no `audience`: then the same rule as the database applies, by email
 * (the outside members listed on 9 Dec 2026 are outside, every other account that exists is in-house).
 */
const OUTSIDE_EMAILS = new Set(["alok4677@gmail.com", "dheerajburli86@gmail.com"]);
const normEmail = (e) => { const [u = "", dom = ""] = String(e || "").toLowerCase().trim().split("@"); return /^(gmail|googlemail)\.com$/.test(dom) ? `${u.split("+")[0].replace(/\./g, "")}@gmail.com` : `${u}@${dom}`; };
export const fallbackAudience = (email) => (OUTSIDE_EMAILS.has(normEmail(email)) ? "outside" : "inhouse");

let current = "inhouse";
const KEY = "gq.audience";
/** Called by the app shell on every render (like setInrUnit), so isRestricted works in any module. */
export function resolveAudience({ serverOn, me, meError, session }) {
  let a;
  // local demo only: localStorage "gq.audience.preview" = "outside" previews the outside members' view
  if (!serverOn) { let pv = null; try { pv = localStorage.getItem("gq.audience.preview"); } catch { /* none */ } a = pv === "outside" ? "outside" : "inhouse"; }
  else if (me) a = me.audience ? (me.audience === "inhouse" ? "inhouse" : "outside") : fallbackAudience(me.email);
  else if (meError || session === null) a = "outside";
  else { try { a = localStorage.getItem(KEY) === "inhouse" ? "pending-inhouse" : "pending"; } catch { a = "pending"; } }
  if (me) { try { localStorage.setItem(KEY, a); } catch { /* private mode */ } }
  current = a;
  return a;
}
export const isInhouse = () => current === "inhouse" || current === "pending-inhouse";
export const audiencePending = () => current.startsWith("pending");
/** Is this page (key, "key?query" or "screens/RSIMMA") kept from the current person? */
export function isRestricted(key) {
  if (isInhouse()) return false;
  const k = String(key || "");
  return INHOUSE_ONLY.has(k) || INHOUSE_ONLY.has(k.split("?")[0]) || INHOUSE_ONLY.has(k.split("/")[0]);
}

/**
 * Links to in-house pages anywhere in the app (a "→" shortcut inside a card, a table cell) are hidden for outside
 * members by one style sheet keyed on the page in the link, so no page has to remember to hide them one by one.
 */
export function restrictedLinkCss() {
  const sel = [];
  for (const k of INHOUSE_ONLY) for (const pre of ["#/", "/#/"]) sel.push(`html[data-audience="outside"] a[href="${pre}${k}"]`, `html[data-audience="outside"] a[href^="${pre}${k}?"]`, `html[data-audience="outside"] a[href^="${pre}${k}/"]`);
  return `${sel.join(",\n")} { display: none !important; }`;
}

/**
 * GLOCOM / LOCOM is in-house only (owner, 9 Dec 2026): for an outside member every band, rank, rank move and column
 * of it disappears from every page, not only the GLOCOM page. One test for fields, columns and badges alike.
 */
export const glocomHidden = () => !isInhouse();
const GLOCOM_KEY = /glocom|locom|industryRankJump|sectorRankJump|^band$|bandCode|bandMove/i;
/** A screen field, table column key or field object that belongs to GLOCOM / LOCOM, while it is hidden. */
export function isGlocomRestricted(f) {
  if (!glocomHidden() || f == null) return false;
  if (typeof f === "object") return f.group === "GLOCOM" || GLOCOM_KEY.test(String(f.key || ""));
  return GLOCOM_KEY.test(String(f));
}
