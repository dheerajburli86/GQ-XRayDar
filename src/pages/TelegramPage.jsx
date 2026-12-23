// Overview -> Link Telegram: one place to link, check and unlink the XRayDar Telegram bot.
import { useState } from "react";
import { api, SERVER_ON } from "../lib/server.js";
import { useAccount } from "../components/Account.jsx";
import { PageHead, Empty } from "../components/ui.jsx";
import { TelegramIcon } from "../components/TelegramIcon.jsx";
import { startTelegramLink } from "../components/TelegramLink.jsx";
import { isInhouse } from "../lib/audience.js";

export default function TelegramPage() {
  const acct = useAccount();
  const me = acct.me;
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!SERVER_ON || !me) return <><PageHead title="Link Telegram" /><Empty>Sign in to link Telegram.</Empty></>;
  const run = async (fn) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  return (
    <>
      <PageHead title="Link Telegram" sub="Get charts and messages from XRayDar on Telegram, and send them to other people." />
      {!me.shareBot ? <div className="note warn">The Telegram bot is not switched on for this server yet.</div> : (
        <div className="card stack" style={{ maxWidth: 560 }}>
          <div className="row" style={{ gap: 10 }}><TelegramIcon size={34} /><div><b>@{me.shareBot}</b><div className="small muted">{me.shareLinked ? `Linked${me.shareName ? ` as ${me.shareName}` : ""}` : "Not linked yet"}</div></div></div>
          {me.shareLinked ? (
            <>
              <div className="note">Telegram is linked. Every chart has a Send → Telegram option, and Community & chat has a Telegram button.</div>
              {isInhouse() && <label className="chk"><input type="checkbox" checked={!!me.settings?.glocomDaily} disabled={busy} onChange={(e) => { const on = e.target.checked; run(async () => { await api("PATCH", "/api/settings", { glocomDaily: on }); await acct.refreshMe(); setMsg(on ? "The GLOCOM / LOCOM Excel will come here after each engine run with a new session." : "The daily GLOCOM / LOCOM Excel is off."); }); }} /> Send me the GLOCOM / LOCOM Excel every day</label>}
              <div className="row" style={{ gap: 8 }}>
                <button className="btn" disabled={busy} onClick={() => run(async () => { await api("POST", `/api/telegram/share?title=${encodeURIComponent("Test")}&note=${encodeURIComponent("Telegram is linked to GQ XRayDar.")}`); setMsg("A test message was sent to your Telegram."); })}>Send me a test message</button>
                <button className="btn ghost" disabled={busy} onClick={() => run(async () => { if (confirm("Stop receiving on Telegram?")) { await api("POST", "/api/telegram/share-unlink"); await acct.refreshMe(); } })}>Unlink</button>
              </div>
            </>
          ) : (
            <>
              <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
                <li>Press <b>Link Telegram</b>: Telegram opens on the bot.</li>
                <li>Press <b>Start</b> in Telegram.</li>
                <li>Come back here: it shows "Linked to Telegram successfully".</li>
              </ol>
              <div><button className="btn primary" disabled={busy} onClick={() => run(startTelegramLink)}><TelegramIcon size={16} /> Link Telegram</button></div>
            </>
          )}
          {msg && <div className="note">{msg}</div>}
          <div className="small muted">To be reachable by your @username without an XRayDar link, anyone can open @{me.shareBot} and press Start. Send /stop to the bot to switch it off.</div>
        </div>
      )}
    </>
  );
}
