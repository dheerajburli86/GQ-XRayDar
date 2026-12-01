// True inside the standalone GQ Chat app (chat.html sets window.__GQ_CHAT_ONLY before the app loads). There the chat
// shows nothing that needs XRayDar's market data (charts, shared XRayDar items).
export const CHAT_ONLY = typeof window !== "undefined" && window.__GQ_CHAT_ONLY === true;
