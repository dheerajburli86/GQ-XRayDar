// Weinstein alerts (stage change, Stage 2A / 2B, Mansfield RS crossing zero, becoming top-down aligned).
// Rules live in the account's "alerts.rules" list beside every other alert, so the server sends them on
// Telegram / phone pop-ups; this card adds, lists and previews them ("matching now" = this week).
import { useMemo, useState } from "react";
import { useData } from "../data/store.jsx";
import { usePersistent, uid } from "../lib/storage.js";
import { Badge, Check, Select } from "./ui.jsx";
import { FIELD } from "../../engine/fields.js";
import { WEIN_ALERT_EVENTS, weinAlertCheck, weinRuleRows, describeWeinRule } from "../../engine/weinsteinAlerts.js";

const EVENTS = Object.entries(WEIN_ALERT_EVENTS).map(([value, e]) => ({ value, label: e.label }));

/** One-click rule for a stock (stock page / One Instrument view). */
export function WeinAlertButton({ sec }) {
  const [rules, setRules] = usePersistent("alerts.rules", null);
  const [ev, setEv] = useState("stage");
  const list = Array.isArray(rules) ? rules : [];
  const has = list.some((r) => r.kind === "weinstein" && r.event === ev && r.target?.ids?.includes(sec.id));
  const add = () => setRules([...list, { id: uid(), kind: "weinstein", event: ev, toStage: null, target: { ids: [sec.id], symbol: sec.symbol }, enabled: true, createdAt: new Date().toISOString(), name: `${sec.symbol}: ${describeWeinRule({ event: ev })}` }]);
  return (
    <span className="row" style={{ gap: 6 }}>
      <Select label="🔔 Alert me on" value={ev} options={EVENTS} onChange={setEv} />
      <button className="btn sm" disabled={has} onClick={add}>{has ? "✓ Alert set" : "Add alert"}</button>
    </span>
  );
}

export function WeinAlerts({ defaultCountry = null, compact = false }) {
  const d = useData();
  const [rules, setRules] = usePersistent("alerts.rules", null);
  const [wls] = usePersistent("watchlists", {});
  const list = Array.isArray(rules) ? rules : [];
  const mine = list.filter((r) => r.kind === "weinstein");
  const [draft, setDraft] = useState({ event: "s2a", toStage: "", where: defaultCountry ? `c:${defaultCountry}` : "all" });
  const whereOpts = [{ value: "all", label: "All stocks" }, ...d.countries.map((c) => ({ value: `c:${c}`, label: c })), ...Object.entries(wls || {}).map(([k, v]) => ({ value: `w:${k}`, label: `Watchlist: ${v.name}` }))];
  const targetOf = (w) => (w.startsWith("c:") ? { country: w.slice(2) } : w.startsWith("w:") ? { watchlistId: w.slice(2), watchlistName: wls?.[w.slice(2)]?.name } : {});
  const add = () => {
    const base = { kind: "weinstein", event: draft.event, toStage: draft.event === "stage" && draft.toStage ? +draft.toStage : null };
    const target = targetOf(draft.where);
    setRules([...list, { id: uid(), ...base, target, enabled: true, createdAt: new Date().toISOString(), name: `${target.watchlistName || target.country || "All stocks"}: ${describeWeinRule(base)}` }]);
  };
  const update = (id, patch) => setRules(list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const counts = useMemo(() => Object.fromEntries(mine.map((r) => [r.id, weinRuleRows(r, d.rows, wls).filter((row) => weinAlertCheck(r, row, d.info.asOf)).length])), [mine, d.rows, wls, d.info.asOf]);
  const anyStored = useMemo(() => d.rows.some((r) => FIELD.weinStage.get(r) != null), [d.rows]);

  return (
    <div className="card stack" style={{ gap: 8 }}>
      <h3 style={{ margin: 0 }}>Weinstein Alerts</h3>
      {!compact && <div className="small muted">Sent once a week at most per stock (the weekly candle is the week so far until it closes). A rule that already matches when you add it is recorded quietly, so you only hear about new events. Delivered on Telegram / phone when linked, and in the Alerts inbox.</div>}
      {!anyStored && <div className="note small">The nightly run has not stored Weinstein stages yet; these alerts start with the next run.</div>}
      <div className="row wrap" style={{ gap: 8 }}>
        <Select label="When" value={draft.event} options={EVENTS} onChange={(v) => setDraft({ ...draft, event: v })} />
        {draft.event === "stage" && <Select label="To" value={draft.toStage} options={[1, 2, 3, 4].map((s) => ({ value: String(s), label: `Stage ${s}` }))} onChange={(v) => setDraft({ ...draft, toStage: v || "" })} allowEmpty="Any stage" />}
        <Select label="For" value={draft.where} options={whereOpts} onChange={(v) => setDraft({ ...draft, where: v || "all" })} />
        <button className="btn sm primary" onClick={add}>＋ Add alert</button>
      </div>
      <div className="small muted">{WEIN_ALERT_EVENTS[draft.event].text}</div>
      {mine.length > 0 && <table className="tbl compact"><thead><tr><th>Alert</th><th>Matching this week</th><th></th></tr></thead><tbody>
        {mine.map((r) => (
          <tr key={r.id}>
            <td><Check checked={r.enabled !== false} onChange={(v) => update(r.id, { enabled: v })}>{r.name}</Check></td>
            <td><Badge kind={counts[r.id] ? "g" : ""}>{counts[r.id] || 0}</Badge></td>
            <td><button className="btn sm ghost" onClick={() => setRules(list.filter((x) => x.id !== r.id))}>✕</button></td>
          </tr>))}
      </tbody></table>}
    </div>
  );
}
