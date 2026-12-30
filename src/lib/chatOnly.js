// True inside the standalone XRD Chat page (chat.html sets window.__GQ_CHAT_ONLY before the app loads). There the chat
// shows nothing that needs XRayDar's market data (charts, shared XRayDar items).
export const CHAT_ONLY = typeof window !== "undefined" && window.__GQ_CHAT_ONLY === true;
// True inside GQ Chat, the separate app (plugins/ss-chat; it was first called SS Chat, hence the name): the same chat as a product of its own, with its own accounts and server and nothing of GQuants or XRayDar in it.
export const SS_CHAT = typeof window !== "undefined" && window.__SS_CHAT === true;
export const CHAT_NAME = SS_CHAT ? "GQ Chat" : "XRD Chat";
/** Light is what the separate app opens in (owner, 30 Dec 2026); a key of its own, so phones that opened it before start light too. */
export const THEME_KEY = SS_CHAT ? "chat.theme.wx" : "chat.theme";
