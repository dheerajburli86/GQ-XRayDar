// Alerts on a whole watchlist: a big daily move, the target or stop set on the list, a new 52-week high or low.
// Stored as one rule per list in the synced "alerts.rules" document ({kind:"watchlist", watchlistId, events}); the
// server checks it every alert tick (server/lib/watchlistAlerts.mjs) against the live price while India / US markets
// trade, else the stored close, and sends it on Telegram and phone push. Nothing already true when it is switched on is
// announced.
import { usePersistent, uid } from "../lib/storage.js";
import { Check } from "./ui.jsx";
import { navigate } from "../lib/router.js";
import { AlertBotsPanel } from "./AlertBots.jsx";

export const WL_EVENT_LABEL = {
  move: "Big move: alert at every",
  target: "Reaches the target set on the list",
  stop: "Hits the stop set on the list",
  high52: "Makes a new 52-week high",
  low52: "Makes a new 52-week low",
  filing: "Makes an important company filing (India, NSE)",
  result: "Files its quarterly result (India)",
  deal: "Has a bulk or block deal (India)",
  insider: "An insider buys or sells ₹10 lakh or more on the market (India)",
  pledge: "More of the promoters' shares get pledged (India)",
};
const DEFAULT_EVENTS = { move: 1, target: true, stop: true, high52: false, low52: false };

export function WatchlistAlertPanel({ wlId, wlName, compact = false }) {
  const [rules0, setRules] = usePersistent("alerts.rules", []);
  const rules = Array.isArray(rules0) ? rules0 : [];
  const rule = rules.find((r) => r.kind === "watchlist" && r.watchlistId === wlId);
  const on = !!rule && rule.enabled !== false;
  const ev = rule?.events || DEFAULT_EVENTS;
  const save = (patch) => {
    if (rule) setRules(rules.map((r) => (r.id === rule.id ? { ...r, ...patch } : r)));
    else setRules([...rules, { id: uid(), kind: "watchlist", watchlistId: wlId, name: `${wlName}: watchlist alert`, events: DEFAULT_EVENTS, enabled: true, createdAt: new Date().toISOString(), ...patch }]);
  };
  const setEv = (k, v) => save({ events: { ...ev, [k]: v } });
  const remove = () => rule && setRules(rules.filter((r) => r.id !== rule.id));
  if (!wlId) return null;
  return (
    <div className={compact ? "stack" : "card stack"} style={{ gap: 6 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <Check checked={on} onChange={(v) => save({ enabled: v })}><b>Alerts for “{wlName}”</b></Check>
        {rule && <button className="btn sm ghost" title="Remove this watchlist's alert" onClick={remove}>✕</button>}
      </div>
      <div className="row wrap" style={{ gap: 12, opacity: on ? 1 : 0.6 }}>
        <label className="chk row" style={{ gap: 4 }}>
          <input type="checkbox" checked={ev.move > 0} onChange={(e) => setEv("move", e.target.checked ? 1 : 0)} /> {WL_EVENT_LABEL.move}
          <input type="number" min="0.5" max="50" step="0.5" value={ev.move > 0 ? ev.move : 1} disabled={!(ev.move > 0)} onChange={(e) => setEv("move", Math.max(0.5, +e.target.value || 1))} style={{ width: 56 }} />% step of the day's move (1 = +1%, +2%, +3% … and −1%, −2% …)
        </label>
        {["target", "stop", "high52", "low52", "filing", "result", "deal", "insider", "pledge"].map((k) => <Check key={k} checked={!!ev[k]} onChange={(v) => setEv(k, v)}>{WL_EVENT_LABEL[k]}</Check>)}
      </div>
      {on && compact && <AlertBotsPanel only="watch" />}
      <div className="small muted">
        Checked for every stock on the list: the live price while Indian and US markets are open, else the last close. Sent to the XRD Watchlist Alerts bot (or channel) once linked, else to your GQ Telegram chat, and as phone notifications
        {" "}(<a href="#/alerts?tab=telegram" onClick={(e) => { e.preventDefault(); navigate("alerts", { tab: "telegram" }); }}>set up delivery</a>).
        Each stock fires once a day per event; a target or stop fires once until you change it. Anything already true when you switch this on is not sent.
      </div>
    </div>
  );
}

/** Every watchlist with its alert switch (Alerts page). */
export function WatchlistAlertsTab({ wls }) {
  const lists = Object.entries(wls || {});
  if (!lists.length) return <div className="note">Make a watchlist first (Your Portfolio Manager &amp; Watchlist → Watchlists).</div>;
  return <div className="stack">{lists.map(([id, l]) => <WatchlistAlertPanel key={id} wlId={id} wlName={l.name || "Watchlist"} />)}</div>;
}
