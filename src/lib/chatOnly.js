// True inside the standalone GQ Chat app (chat.html sets window.__GQ_CHAT_ONLY before the app loads). There the chat
// shows nothing that needs XRayDar's market data (charts, shared XRayDar items).
export const CHAT_ONLY = typeof window !== "undefined" && window.__GQ_CHAT_ONLY === true;
// True inside SS Chat (plugins/ss-chat): the same chat as a product of its own, with its own accounts and server and nothing of GQuants or XRayDar in it.
export const SS_CHAT = typeof window !== "undefined" && window.__SS_CHAT === true;
export const CHAT_NAME = SS_CHAT ? "SS Chat" : "GQ Chat";
