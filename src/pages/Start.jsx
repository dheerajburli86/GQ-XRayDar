// Landing page. Nothing is opened for you. Everything on it (the shortcut sections, the widgets and the Guide to Every
// Page) is one free-form board the person arranges: move, resize in both directions, add, remove (components/HomeBoard.jsx).
import { FinXrayNudge } from "../components/FinXrayFeed.jsx";
import { useAccount } from "../components/Account.jsx";
import { HomeBoard } from "../components/HomeBoard.jsx";

export default function Start() {
  const { me } = useAccount();
  return (
    <div className="stack start-page">
      {me && <FinXrayNudge isAdmin={!!me.isAdmin} />}
      <HomeBoard />
      <div className="small muted">Tip: press Ctrl/Cmd+K (or /) on any page to search for a stock, index or page.</div>
    </div>
  );
}
