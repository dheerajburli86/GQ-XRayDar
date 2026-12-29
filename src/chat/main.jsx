// GQ Chat: the chat on its own (Shankar Sir, 2026-11-30). People who do not use XRayDar can sign up, chat in DMs,
// groups, rooms and boards, and connect their own bots, which read everything in the chats they are added to.
// It shares accounts and conversations with XRayDar's Community & chat; nothing of XRayDar's market data loads here.
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import "../theme.css";
import { resolveTheme } from "../lib/theme.js";
import { AccountProvider, AccountMenu, useAccount } from "../components/Account.jsx";
import { ErrorBoundary } from "../components/ErrorBoundary.jsx";
import Community from "../pages/Community.jsx";
import { useRoute, navigate } from "../lib/router.js";
import { usePersistent } from "../lib/storage.js";
import { SS_CHAT, CHAT_NAME } from "../lib/chatOnly.js";
import { SsTools, InstallPage, wantsInstallPage } from "./ssApp.jsx";

function ChatShell() {
  const route = useRoute();
  const acct = useAccount();
  const [theme, setTheme] = usePersistent("chat.theme", "dark");
  useEffect(() => { document.documentElement.dataset.theme = resolveTheme(theme); }, [theme]);
  useEffect(() => { if (route.page !== "community") navigate("community"); }, [route.page]);
  return (
    <div className="chat-app">
      <header className="chat-top">
        <a className="brand" href="#/community" style={{ padding: 0 }}><div className="logo">{SS_CHAT ? "SS" : "GQ"}</div><div><div className="t1">{CHAT_NAME}</div><div className="t2">{SS_CHAT ? "Your people and your bots, in one conversation" : "Your team and your bots, in one conversation"}</div></div></a>
        <div className="grow" />
        {SS_CHAT && acct.me && <SsTools me={acct.me} />}
        <div className="seg" title="Appearance">{[["light", "☀"], ["dark", "☾"]].map(([k, ic]) => <button key={k} className={theme === k ? "on" : ""} onClick={() => setTheme(k)}>{ic}</button>)}</div>
        {acct.me && <AccountMenu />}
      </header>
      <main className="chat-main"><ErrorBoundary resetKey={route.path}>{route.page === "community" ? <Community route={route} /> : null}</ErrorBoundary></main>
    </div>
  );
}

import("../lib/fonts.js").then((m) => m.applyFont(m.savedFont()));
import("../lib/fontSize.js").then((m) => m.applyFontSize());
document.documentElement.dataset.theme = resolveTheme((() => { try { return JSON.parse(localStorage.getItem("gqta.v1.chat.theme")) || "dark"; } catch { return "dark"; } })());
createRoot(document.getElementById("root")).render(<StrictMode><ErrorBoundary title={`${CHAT_NAME} hit a problem`}>{wantsInstallPage() ? <InstallPage /> : <AccountProvider><ChatShell /></AccountProvider>}</ErrorBoundary></StrictMode>);
