// Data section (owner, 2026-12-11): Mutual Funds and Macro Data, each for India / US / Global. Both coming soon.
import Film from "../components/Film.jsx";
import { href } from "../lib/router.js";

const WHAT = {
  dmf: ["Mutual Funds", "Mutual funds of India, the US and the world: returns over every period, holdings, costs, risk and side-by-side comparison."],
  dmacro: ["Macro Data", "Economic series for India, the US and the world: growth, inflation, interest rates, money supply, trade and more, as charts and tables."],
};
const MARKETS = ["India", "US", "Global"];

export default function DataSoon({ route }) {
  const [title, text] = WHAT[route.page] || WHAT.dmf;
  const m = MARKETS.includes(route.query.m) ? route.query.m : null;
  return (
    <div className="stack">
      <div className="card coming-soon">
        <Film scene="soon" /><div className="cs-badge">Coming soon</div>
        <h1>{m ? `${m} ${title}` : title}</h1>
        <p className="muted">{text}</p>
        <div className="seg">{MARKETS.map((x) => <a key={x} className={`btn sm ${x === m ? "primary" : ""}`} href={href(route.page, { m: x })}>{x}</a>)}</div>
      </div>
    </div>
  );
}
