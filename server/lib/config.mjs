// Every setting is an environment variable (Railway service variables).
const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const list = (v) => String(v || "").split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

export function loadConfig(e = process.env) {
  return {
    port: int(e.PORT, 8787),
    databaseUrl: e.DATABASE_URL || "",
    // Supabase Auth (the heatmap project's auth): used only to verify web logins
    supabaseUrl: (e.SUPABASE_URL || "").replace(/\/$/, ""),
    supabaseAnonKey: e.SUPABASE_ANON_KEY || "",
    // XRayDar's OWN sign-in project (owner, 2026-11-25: logins must not live in the heatmap's project). When set, web
    // logins are verified there and accounts are created / passwords set through its admin API.
    authUrl: (e.AUTH_SUPABASE_URL || e.SUPABASE_URL || "").replace(/\/$/, ""),
    authAnonKey: e.AUTH_SUPABASE_ANON_KEY || e.SUPABASE_ANON_KEY || "",
    authServiceKey: e.AUTH_SUPABASE_SERVICE_KEY || "",
    // Anyone may create an account and sign in (owner, 2026-11-24). OPEN_SIGNUP=0 goes back to the domain list.
    openSignup: (e.OPEN_SIGNUP || "1") !== "0",
    allowedDomains: list(e.ALLOWED_EMAIL_DOMAINS || "gquants.com"),
    allowedEmails: list(e.ALLOWED_EMAILS),
    adminEmails: list(e.ADMIN_EMAILS),
    authMode: (e.AUTH_MODE || "supabase").toLowerCase(), // "dev" only for local tests: trusts x-dev-email
    appOrigins: list(e.APP_ORIGINS || "http://localhost:5173,http://localhost:4173"),
    appUrl: (e.APP_URL || "").replace(/\/$/, ""),
    chatUrl: (e.GQ_CHAT_URL || "https://gqchat-app.vercel.app").replace(/\/$/, ""), // the separate chat app; "share to GQ Chat" opens it
    // Shared secret between this server and the GQ agent (both directions)
    agentSecret: e.TA_API_SECRET || "",
    // AI reader for screenshots / PDFs / emails in the import receiver (server/lib/importer.mjs); off without a key
    xaiKey: e.XAI_API_KEY || "", xaiModel: e.XAI_IMPORT_MODEL || e.AGENT_GROK_MODEL || "grok-4.3", xaiUrl: e.XAI_API_URL || "https://api.x.ai/v1/chat/completions",
    // Guests (no login) using the agent: OFF. The whole site needs sign-in and the agent is per-person (owner,
    // 2026-11-24, after the morning's open trial). AGENT_PUBLIC=1 turns the guest path back on.
    agentPublic: (e.AGENT_PUBLIC || "0") === "1",
    agentUrl: (e.GQAGENT_URL || "").replace(/\/$/, ""),
    // Telegram: the SAME bot token the GQ agent uses. This server only SENDS
    // (sendMessage); it never polls, so it does not conflict with the agent.
    telegramToken: e.TELEGRAM_BOT_TOKEN || "",
    telegramBotUsername: e.TELEGRAM_BOT_USERNAME || "GQagent_bot",
    shareBotToken: e.TELEGRAM_SHARE_BOT_TOKEN || "",
    shareBotUsername: e.TELEGRAM_SHARE_BOT_USERNAME || "GQXRAYDAR_bot",
    // Team Group bot: its own token (environment only, never in git); the secret code that binds the group; the public address of this server
    groupBotToken: e.TELEGRAM_GROUP_BOT_TOKEN || "",
    groupBotUsername: e.TELEGRAM_GROUP_BOT_USERNAME || "GQXrayDarGroup_bot",
    groupBindCode: e.GROUP_BIND_CODE || "",
    publicUrl: (e.PUBLIC_URL || "").replace(/\/$/, ""),
    finxrayJwtSecret: e.FINXRAY_JWT_SECRET || "",   // GQ FinXray partner secret: environment only, never in git
    finxrayBase: e.FINXRAY_API_BASE || "https://gquants.com/api",
    finxrayLoginSource: e.FINXRAY_LOGIN_SOURCE || "gqxraydar",
    telegramApiBase: e.TELEGRAM_API_BASE || "https://api.telegram.org",
    vapidPublic: e.VAPID_PUBLIC_KEY || "",
    vapidPrivate: e.VAPID_PRIVATE_KEY || "",
    vapidSubject: e.VAPID_SUBJECT || "mailto:tech@gquants.com",
    alertPollMinutes: int(e.ALERT_POLL_MINUTES, 15),
    alertMaxInstruments: int(e.ALERT_MAX_INSTRUMENTS, 2000),
    jobsEnabled: (e.JOBS_ENABLED || "true").toLowerCase() !== "false",
    morningSummaryTime: e.MORNING_SUMMARY_IST || "09:15",
    weeklySummaryTime: e.WEEKLY_SUMMARY_IST || "sat 09:00",
    rateLimitPerMin: int(e.RATE_LIMIT_PER_MIN, 900), // 900: open chat (3 s poll), unread badge, live quotes, tickers and doc sync together exceeded 120 for one person (2026-12-15)
    // Optional alert channels
    gmailUser: (e.GMAIL_USER || "").trim(), gmailPassword: (e.GMAIL_APP_PASSWORD || "").replace(/\s+/g, ""),
    resendKey: e.RESEND_API_KEY || "",
    alertEmailFrom: e.ALERT_EMAIL_FROM || "GQ XRayDar <alerts@gquants.com>",
    webhookSecret: e.WEBHOOK_SIGNING_SECRET || "",
  };
}
