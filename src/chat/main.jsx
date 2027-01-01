// GQ Chat: the chat on its own (Shankar Sir, 2026-11-30). People who do not use XRayDar can sign up, chat in DMs,
// groups, rooms and boards, and connect their own bots, which read everything in the chats they are added to.
// It shares accounts and conversations with XRayDar's Community & chat; nothing of XRayDar's market data loads here.
import { StrictMode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "../styles.css";
import "../theme.css";
import { resolveTheme, watchSystemTheme } from "../lib/theme.js";
import { AccountProvider, AccountMenu, useAccount } from "../components/Account.jsx";
import { ErrorBoundary } from "../components/ErrorBoundary.jsx";
import Community from "../pages/Community.jsx";
import { useRoute, navigate } from "../lib/router.js";
import "./wx.css";
import { usePersistent } from "../lib/storage.js";
import { setSkin } from "../lib/chatLook.js";
import { SS_CHAT, CHAT_NAME, THEME_KEY } from "../lib/chatOnly.js";
import { Shared } from "./wx.jsx";
import { UnreadBadge, InstallPage, wantsInstallPage, moveOn } from "./ssApp.jsx";

function ChatShell() {
  const route = useRoute();
  const acct = useAccount();
  const [theme, setTheme] = usePersistent(THEME_KEY, SS_CHAT ? "light" : "dark");
  useEffect(() => {
    const put = () => { const t = resolveTheme(theme); document.documentElement.dataset.theme = t; if (SS_CHAT) document.querySelector("meta[name=theme-color]")?.setAttribute("content", t === "dark" ? "#0c1317" : "#ffffff"); };
    put(); return theme === "system" ? watchSystemTheme(put) : undefined;
  }, [theme]);
  useEffect(() => { if (route.page !== "community") navigate("community"); }, [route.page]);
  if (SS_CHAT) return <div className="chat-app">{acct.me && <UnreadBadge />}{acct.me && <Shared />}<ErrorBoundary resetKey={route.path}>{route.page === "community" ? <Community route={route} /> : null}</ErrorBoundary></div>;
  return (
    <div className="chat-app">
      <header className="chat-top">
        <a className="brand" href="#/community" style={{ padding: 0 }}><div className="logo">XR</div><div><div className="t1">{CHAT_NAME}</div><div className="t2">Your team and your bots, in one conversation</div></div></a>
        <div className="grow" />
        <div className="seg" title="Appearance">{[["light", "☀"], ["dark", "☾"]].map(([k, ic]) => <button key={k} className={theme === k ? "on" : ""} onClick={() => setTheme(k)}>{ic}</button>)}</div>
        {acct.me && <AccountMenu />}
      </header>
      <main className="chat-main"><ErrorBoundary resetKey={route.path}>{route.page === "community" ? <Community route={route} /> : null}</ErrorBoundary></main>
    </div>
  );
}

if (SS_CHAT) { document.documentElement.classList.add("wx-app"); setSkin(); } else import("../lib/fonts.js").then((m) => m.applyFont(m.savedFont()));
import("../lib/fontSize.js").then((m) => m.applyFontSize());
document.documentElement.dataset.theme = resolveTheme((() => { try { return JSON.parse(localStorage.getItem("gqta.v1." + THEME_KEY)) || (SS_CHAT ? "light" : "dark"); } catch { return SS_CHAT ? "light" : "dark"; } })());
if (!moveOn()) createRoot(document.getElementById("root")).render(<StrictMode><ErrorBoundary title={`${CHAT_NAME} hit a problem`}>{wantsInstallPage() ? <InstallPage /> : <AccountProvider><ChatShell /></AccountProvider>}</ErrorBoundary></StrictMode>);
