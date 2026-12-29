// Portfolio > Costs & tax: who the client is, what trading costs, the year's tax and the TDS held back. All maths: engine/indiaTax.js.
import { useMemo, useState } from "react";
import { STATUSES, statusOf, PRESETS, costsOf, newClient, CHARGE_RATES, HEADS, stampCharges, chargesByYear, taxEvents, taxYear, FIRST_FY, LTCG_FREE } from "../../engine/indiaTax.js";
import { indianFy } from "../../engine/portfolio.js";
import { DataTable } from "./DataTable.jsx";
import { Kpi, Select, Check } from "./ui.jsx";
import { localToday } from "../lib/today.js";
import { signClass } from "../lib/format.js";

const rs = (v) => (v == null || !Number.isFinite(v) ? "—" : `${v < -0.5 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`);
const pct = (v, d = 2) => `${+(v * 100).toFixed(d)}%`;
const KIND = { spec: "Intraday", st_eq: "Short term", lt_eq: "Long term", st_other: "Short term, other", lt_other: "Long term, other" };

/** Asked before a portfolio is used: the charges, the tax and the TDS all follow from it. */
export function ClientStatus({ pf, put, small, secOf = () => null }) {
  const pick = (k) => put((p) => { const client = { ...newClient(k), ...(p.client ? { losses: p.client.losses, otherIncome: p.client.otherIncome, book: p.client.book } : {}) }; return { client, ...(client.book ? { txs: stampCharges(p.txs, client, secOf) } : {}) }; });
  return (
    <div className="card stack" style={{ gap: 10 }}>
      <h3>{small ? "Client status" : `Who is “${pf.name}” for?`}</h3>
      {!small && <div className="small">Choose the client&apos;s status first. The trading charges, the tax and the TDS are different for each. You can change it later under Costs &amp; Tax.</div>}
      <div className="row wrap" style={{ gap: 8 }}>
        {STATUSES.map((s) => <button key={s.key} className={`btn ${pf.client?.status === s.key ? "primary" : ""}`} aria-pressed={pf.client?.status === s.key} title={s.text} onClick={() => pick(s.key)}>{s.label}</button>)}
      </div>
      <div className="small muted">{statusOf(pf.client)?.text || "Not sure? A person who lives in India is “Resident Indian”. An Indian citizen or person of Indian origin living abroad is an NRI."}</div>
    </div>
  );
}

function Num({ label, value, onChange, hint, width = 90, placeholder }) {
  return <label className="lbl-ctl" title={hint}>{label}<input type="number" step="any" min="0" value={value ?? ""} placeholder={placeholder} style={{ width }} onChange={(e) => onChange(e.target.value === "" ? "" : +e.target.value)} /></label>;
}

export function PortfolioTax({ pf, put, secOf, labelOf, fxInr }) {
  const c = pf.client, s = statusOf(c), txs = useMemo(() => pf.txs || [], [pf.txs]);
  const set = (patch) => put((p) => ({ client: { ...p.client, ...(typeof patch === "function" ? patch(p.client) : patch) } }));
  const fyNow = indianFy(localToday()), years = useMemo(() => [...new Set([fyNow, ...txs.filter((t) => t.date).map((t) => indianFy(t.date))])].sort().reverse(), [txs, fyNow]);
  const [fy0, setFy] = useState(fyNow), fy = years.includes(fy0) ? fy0 : fyNow;
  const events = useMemo(() => (s ? taxEvents(txs, c, secOf, { fxAt: fxInr }) : null), [txs, c, s, fxInr]); // eslint-disable-line react-hooks/exhaustive-deps
  const cost = useMemo(() => (s ? chargesByYear(txs, c, secOf) : {}), [txs, c, s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <ClientStatus pf={pf} put={put} />;
  const y = taxYear(events, c, fy), k = costsOf(c), co = cost[fy], own = Object.keys(c.costs || {}).length > 0;
  const setCost = (key) => (v) => put((p) => { const client = { ...p.client, costs: { ...p.client.costs, [key]: v } }; return { client, ...(client.book ? { txs: stampCharges(p.txs, client, secOf) } : {}) }; });
  const setPreset = (preset) => put((p) => { const client = { ...p.client, preset, costs: {} }; return { client, ...(client.book ? { txs: stampCharges(p.txs, client, secOf) } : {}) }; });
  const book = (on) => put((p) => ({ client: { ...p.client, book: on }, txs: stampCharges(p.txs, p.client, secOf, on) }));
  const loose = c.book ? stampCharges(txs, c, secOf).filter((t, i) => t.feesEst && !txs[i].feesEst).length : 0;
  const loss = (key) => (v) => set((x) => ({ losses: { ...x.losses, [fy]: { ...x.losses?.[fy], [key]: v } } })), nonRes = !s.res, t = y.tax;
  const gains = [["stEq", "Shares and equity ETFs, short term (12 months or less)"], ["ltEq", "Shares and equity ETFs, long term"], ["stOther", "Other (gold, bond ETFs, foreign shares), short term"], ["ltOther", "Other, long term"], ["spec", "Intraday"]].filter(([g]) => y.raw[g] || y.net[g]);
  const yearly = (+k.amc || 0) + (+k.pisYear || 0) + (+k.otherYear || 0);
  return (
    <div className="stack">
      <ClientStatus pf={pf} put={put} secOf={secOf} small />

      <div className="card stack" style={{ gap: 10 }}>
        <h3>Cost structure</h3>
        <div className="row wrap" style={{ gap: 10 }}>
          <Select label="Start from" value={c.preset} options={Object.entries(PRESETS).map(([v, p]) => ({ value: v, label: p.label }))} onChange={setPreset} />
          {own && <button className="btn sm ghost" onClick={() => setPreset(c.preset)}>Back to this tariff&apos;s own numbers</button>}
        </div>
        <div className="row wrap" style={{ gap: 10 }}>
          <Num label="Delivery brokerage %" value={k.delPct} onChange={setCost("delPct")} /><Num label="most per order ₹" value={k.delMax} onChange={setCost("delMax")} placeholder="no limit" />
          <Num label="Intraday brokerage %" value={k.intraPct} onChange={setCost("intraPct")} /><Num label="most per order ₹" value={k.intraMax} onChange={setCost("intraMax")} placeholder="no limit" />
          <Num label="DP charge per company sold ₹" value={k.dp} onChange={setCost("dp")} hint="Taken once a day for each company sold from the demat account, before GST" />
          {c.status === "nri_pis" && <Num label="PIS bank, per contract note ₹" value={k.pisNote} onChange={setCost("pisNote")} />}
        </div>
        <div className="row wrap" style={{ gap: 10 }}>
          <Num label="Demat charge a year ₹" value={k.amc} onChange={setCost("amc")} />{c.status === "nri_pis" && <Num label="PIS charge a year ₹" value={k.pisYear} onChange={setCost("pisYear")} />}
          <Num label="Other fees a year ₹" value={k.otherYear} onChange={setCost("otherYear")} hint="Custody, audit, tax filing, reporting" />
        </div>
        <div className="small muted">These are starting numbers: brokers, banks and custodians set their own, so type yours. STT, stamp duty, exchange charges, the SEBI fee and GST are fixed and are added by themselves, at the rate of each trade&apos;s own date.</div>
        <Check checked={!!c.book} onChange={book}>Count these charges in the profit and returns of this portfolio</Check>
        <div className="small muted">{c.book ? "They are written into the trades that had no charge typed. Untick to take them out again." : "Off: the profit and returns shown are before charges, unless you typed the charges yourself."}</div>
        {loose > 0 && <div className="note small row" style={{ gap: 8 }}>{loose} newer trade{loose > 1 ? "s have" : " has"} no charges yet. <button className="btn sm primary" onClick={() => book(true)}>Add them</button></div>}
      </div>

      <div className="row wrap" style={{ gap: 10 }}><Select label="Financial year" value={fy} options={years.map((v) => ({ value: v, label: `${v.replace("FY", "FY ")}${v === fyNow ? " (now)" : ""}` }))} onChange={setFy} /></div>

      <div className="card stack">
        <h3>Trading charges in {fy.replace("FY", "FY ")}</h3>
        {!co ? <div className="small muted">No trade in Indian shares in this year.</div> : <>
          <div className="scroll-x"><table className="tbl"><thead><tr><th>Code</th><th>Charge</th><th className="num">Amount</th><th className="num">% of value traded</th></tr></thead><tbody>
            {HEADS.filter(([h]) => co[h] > 0.005).map(([h, code, l]) => <tr key={h}><td className="mono small">{code}</td><td>{l}</td><td className="num">{rs(co[h])}</td><td className="num">{pct(co[h] / co.turnover, 4)}</td></tr>)}
            <tr><td /><td><b>Total</b></td><td className="num"><b>{rs(co.total)}</b></td><td className="num"><b>{pct(co.total / co.turnover, 3)}</b></td></tr>
          </tbody></table></div>
          <div className="small muted">{co.trades} trade{co.trades > 1 ? "s" : ""} worth {rs(co.turnover)}, worked out from your trades.{yearly > 0 && ` Fixed yearly fees of ${rs(yearly)} plus GST are extra and are not booked: enter them as a Fee when they are charged.`}</div></>}
      </div>

      <div className="card stack">
        <h3>Tax for {fy.replace("FY", "FY ")}</h3>
        {gains.length > 0 && <div className="scroll-x"><table className="tbl"><thead><tr><th>Sold in the year</th><th className="num">Profit or loss</th><th className="num">After losses are set off</th></tr></thead><tbody>
          {gains.map(([g, l]) => <tr key={g}><td>{l}</td><td className={`num ${signClass(y.raw[g])}`}>{rs(y.raw[g])}</td><td className="num">{rs(y.net[g])}</td></tr>)}
          {y.div > 0 && <tr><td>Dividends</td><td className="num">{rs(y.div)}</td><td className="num">{rs(y.div)}</td></tr>}</tbody></table></div>}
        {!gains.length && !(y.div > 0) && <div className="small muted">Nothing sold and no dividend entered in this year, so there is no tax to work out.</div>}
        {!y.known && <div className="note small">Tax is worked out from {FIRST_FY.replace("FY", "FY ")}. Older years had other rates, so only the gains are shown.</div>}
        {t && <>
          <div className="kpis">
            <Kpi label="Tax on this portfolio" value={rs(t.total)} sub="with surcharge and cess" />
            <Kpi label={y.tdsUsed !== y.tds.total ? "TDS, as you entered" : "TDS already held back (estimate)"} value={rs(y.tdsUsed)} />
            <Kpi label={y.balance >= 0 ? "Still to pay" : "To claim back in the return"} value={rs(Math.abs(y.balance))} />
          </div>
          <div className="scroll-x"><table className="tbl"><thead><tr><th>Part of the tax</th><th className="num">Amount</th></tr></thead><tbody>
            {[["stEq", "Short-term gains on shares"], ["ltEq", `Long-term gains on shares, above ${rs(LTCG_FREE)}`], ["ltOther", "Other long-term gains"], ["div", "Dividends"], ["ord", s.res ? "Slab-rate income (dividends, intraday, other short-term gains)" : "Intraday and other short-term gains"], ["treaty", "At the treaty rate"], ["surcharge", "Surcharge"], ["cess", "Health and Education Cess, 4%"]].filter(([g]) => Math.abs(t.d[g]) > 0.5).map(([g, l]) => <tr key={g}><td>{l}</td><td className="num">{rs(t.d[g])}</td></tr>)}
            <tr><td><b>Total</b></td><td className="num"><b>{rs(t.total)}</b></td></tr></tbody></table></div>
          {y.assumed && <div className="note small">The rates of FY 2026-27 are used: the later year&apos;s are not in the app yet.</div>}
          {(y.net.left.st > 0 || y.net.left.lt > 0 || y.net.left.spec > 0) && <div className="small">Losses left to carry forward: short term {rs(y.net.left.st)}, long term {rs(y.net.left.lt)}, intraday {rs(y.net.left.spec)}.</div>}</>}
        <div className="row wrap" style={{ gap: 10 }}>
          <Num label="Other taxable income in India ₹" value={c.otherIncome} onChange={(v) => set({ otherIncome: v })} width={130} hint="Salary, interest, business: it decides the slab and the surcharge" />
          {s.form === "ind" && <Select label="Tax regime" value={c.regime || "new"} options={[{ value: "new", label: "New (default)" }, { value: "old", label: "Old" }]} onChange={(v) => set({ regime: v })} />}
          {s.senior && c.regime === "old" && <Select label="Age" value={c.age || "normal"} options={[{ value: "normal", label: "Under 60" }, { value: "senior", label: "60 to 79" }, { value: "super", label: "80 or more" }]} onChange={(v) => set({ age: v })} />}
          <Num label="Old short-term loss ₹" value={c.losses?.[fy]?.st} onChange={loss("st")} width={110} hint="Brought forward from earlier years' returns" /><Num label="Old long-term loss ₹" value={c.losses?.[fy]?.lt} onChange={loss("lt")} width={110} /><Num label="Old intraday loss ₹" value={c.losses?.[fy]?.spec} onChange={loss("spec")} width={110} />
        </div>
        <details><summary className="small">Use my own tax rates</summary>
          <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>{[["stcg", "Short-term gains %", "20"], ["ltcg", "Long-term gains %", "12.5"], ["div", "Dividends %, non-resident", "20"], ["ord", "Other income %", s.form === "co" ? "35" : "slab"], ["surcharge", "Surcharge %", "by income"], ["cess", "Cess %", "4"]].map(([r, l, ph]) => <Num key={r} label={l} placeholder={ph} value={c.rates?.[r]} onChange={(v) => set((x) => ({ rates: { ...x.rates, [r]: v } }))} />)}</div>
          <div className="small muted">Empty = the rate of the law. For a fund or trust, ask the tax adviser which rates apply and type them here.</div></details>
      </div>

      <div className="card stack">
        <h3>TDS in {fy.replace("FY", "FY ")}</h3>
        <div className="small">{s.res ? "Nothing is held back when a resident sells shares. A company holds back 10% of its dividend once it has paid a person more than ₹10,000 in the year (for a HUF, from the first rupee)." : s.fpi ? "Nothing is held back on a registered FPI's gains from shares: it pays that tax itself. Dividends have 20% held back, plus surcharge and cess." : `On each sale, ${s.by} holds back tax on the profit: 20% on short-term gains, 12.5% on long-term gains and ${s.form === "co" ? "35" : "30"}% on intraday profit, plus surcharge and 4% cess. Dividends have 20% held back.`} TDS is a part payment of the tax, not a cost.</div>
        <div className="row wrap" style={{ gap: 10 }}>
          <Check checked={c.pan !== false} onChange={(v) => set({ pan: v })}>PAN is given</Check>
          {nonRes && !s.fpi && s.form === "ind" && <Select label="Surcharge held back" value={c.tdsSurcharge || "flat15"} options={[{ value: "flat15", label: "15%, as many brokers do" }, { value: "income", label: "By income" }]} onChange={(v) => set({ tdsSurcharge: v })} />}
          {nonRes && !s.fpi && <Check checked={!!c.tdsFree} onChange={(v) => set({ tdsFree: v })}>{rs(LTCG_FREE)} of long-term gain is left free at source</Check>}
          {nonRes && <Num label="Lower-deduction certificate %" value={c.certificate} onChange={(v) => set({ certificate: v })} hint="Only if the tax office gave one" />}
          <Num label="TDS really held back ₹" value={c.tdsPaid?.[fy]} onChange={(v) => set((x) => ({ tdsPaid: { ...x.tdsPaid, [fy]: v } }))} width={120} hint="From Form 26AS or the certificate; replaces the estimate" />
        </div>
        {nonRes && <div className="row wrap" style={{ gap: 10 }}>
          <label className="lbl-ctl">Tax treaty country<input value={c.treaty?.country || ""} style={{ width: 130 }} onChange={(e) => set((x) => ({ treaty: { ...x.treaty, country: e.target.value } }))} /></label>
          <Num label="Treaty rate, dividends %" value={c.treaty?.div} onChange={(v) => set((x) => ({ treaty: { ...x.treaty, div: v } }))} /><Num label="Treaty rate, gains on shares %" value={c.treaty?.gains} onChange={(v) => set((x) => ({ treaty: { ...x.treaty, gains: v } }))} />
          <Check checked={!!c.treaty?.papers} onChange={(v) => set((x) => ({ treaty: { ...x.treaty, papers: v } }))}>Residency certificate and Form 41 (old 10F) are given</Check></div>}
        {nonRes && c.treaty && !c.treaty.papers && (c.treaty.div !== "" && c.treaty.div != null || c.treaty.gains !== "" && c.treaty.gains != null) && <div className="note small">The treaty rate is not used until the papers are given.</div>}
        {y.tds?.rows.length > 0 ? <DataTable title="TDS day by day" exportName={`tds_${fy}`} rows={y.tds.rows.map((r, i) => ({ ...r, id: i }))} pageSize={25} columns={[
          { key: "date", label: "Date", value: (r) => r.date }, { key: "what", label: "Income", value: (r) => (r.ref ? `${r.what}, ${labelOf(r.ref)}` : r.what) },
          { key: "gain", label: "Profit or loss (₹)", num: true, value: (r) => r.gain, render: (r) => <span className={signClass(r.gain)}>{rs(r.gain)}</span> }, { key: "on", label: "TDS is on (₹)", num: true, value: (r) => r.on, render: (r) => rs(r.on) },
          { key: "rate", label: "Rate", num: true, value: (r) => r.rate, render: (r) => (r.tds ? pct(r.rate) : "—") }, { key: "tds", label: "TDS (₹)", num: true, value: (r) => r.tds, render: (r) => <b>{rs(r.tds)}</b> }, { key: "how", label: "Note", value: (r) => r.how },
        ]} /> : y.known && <div className="small muted">No TDS in this year.</div>}
        {nonRes && !s.fpi && <div className="small muted">Losses earlier in the same year reduce the profit that TDS is taken on. TDS already taken is not given back when a loss comes later: it is claimed in the return.</div>}
      </div>

      {y.sales.length > 0 && <DataTable title="Sales of the year, for the tax return" exportName={`tax_sales_${fy}`} rows={y.sales.map((r, i) => ({ ...r, id: i }))} pageSize={25} columns={[
        { key: "ref", label: "Holding", value: (r) => labelOf(r.ref) }, { key: "bd", label: "Bought", value: (r) => r.buyDate }, { key: "sd", label: "Sold", value: (r) => r.date }, { key: "q", label: "Qty", num: true, value: (r) => +r.qty.toFixed(4) },
        { key: "c", label: "Cost (₹)", num: true, value: (r) => r.cost, render: (r) => rs(r.cost) }, { key: "p", label: "Received (₹)", num: true, value: (r) => r.proceeds, render: (r) => rs(r.proceeds) }, { key: "g", label: "Gain (₹)", num: true, value: (r) => r.gain, render: (r) => <span className={signClass(r.gain)}>{rs(r.gain)}</span> }, { key: "k", label: "Type", value: (r) => KIND[r.kind] }]} />}

      <details className="card"><summary>Fixed charges and their dates</summary>
        <div className="scroll-x"><table className="tbl"><thead><tr><th>Charge</th><th className="num">Rate</th><th>From</th><th>To</th></tr></thead><tbody>{CHARGE_RATES.map((r) => <tr key={r.key + r.from}><td>{r.what}</td><td className="num">{pct(r.rate, 5)}</td><td className="mono small">{r.from}</td><td className="mono small">{r.to || "now"}</td></tr>)}</tbody></table></div></details>
      <div className="note small">An estimate for planning, not a tax return and not tax advice: have a chartered accountant check it. Things to know: shares bought and sold on one day count as intraday; STT is not deducted from gains, as the law says; the {rs(LTCG_FREE)} free amount is one for the whole person, not one for each portfolio; bonus shares are spread over the old cost here, while the law gives them a cost of nil; shares bought before 1 Feb 2018 have a special cost rule that is not used; REIT and InvIT payouts are treated as dividends; futures and options are not in this portfolio.{events.skipped.length > 0 && ` Left out (an index, or no exchange rate): ${events.skipped.map(labelOf).join(", ")}.`}</div>
    </div>
  );
}
