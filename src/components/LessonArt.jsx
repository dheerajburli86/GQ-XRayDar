// The drawn picture beside a lesson. Plain shapes from the theme's own colours; numbers are examples and the caption says so.
const nums = (s) => s.split(",").map(Number), pair = (s) => s.split(",").map((x) => { const i = x.lastIndexOf(":"); return [x.slice(0, i), +x.slice(i + 1)]; });
const T = ({ x, y, children, a = "middle", b, s = 12 }) => <text x={x} y={y} textAnchor={a} fontSize={s} fontWeight={b ? 700 : 400} fill="var(--ink)">{children}</text>;
const wrap = (t, n) => t.split(" ").reduce((l, w) => { if (l.length && `${l.at(-1)} ${w}`.length <= n) l[l.length - 1] += ` ${w}`; else l.push(w); return l; }, []);
function Bars({ s }) {
  const d = pair(s), hi = Math.max(0, ...d.map((x) => x[1])), lo = Math.min(0, ...d.map((x) => x[1])), y = (v) => 24 + ((hi - v) / (hi - lo || 1)) * 130, w = 380 / d.length;
  return d.map(([l, v], i) => <g key={l}><rect x={10 + i * w + w * 0.2} y={Math.min(y(0), y(v))} width={w * 0.6} height={Math.max(2, Math.abs(y(v) - y(0)))} rx="4" fill="var(--ink)" opacity={0.35 + (0.5 * (i + 1)) / d.length} /><T x={10 + i * w + w / 2} y={v < 0 ? y(v) + 15 : y(v) - 6} b>{v}</T>{wrap(l, 16).map((t, k) => <T key={k} x={10 + i * w + w / 2} y={lo < 0 ? 186 + k * 13 : 174 + k * 13} s={11}>{t}</T>)}</g>);
}
function Lines({ s }) {
  const sets = s.split("/").map(nums), all = sets.flat(), lo = Math.min(...all), hi = Math.max(...all);
  return sets.map((a, i) => <polyline key={i} fill="none" stroke="var(--ink)" strokeWidth={i ? 2 : 3} strokeDasharray={i ? "6 5" : undefined} opacity={i ? 0.65 : 1} strokeLinejoin="round" points={a.map((v, k) => `${20 + (k / (a.length - 1)) * 360},${30 + ((hi - v) / (hi - lo || 1)) * 140}`).join(" ")} />);
}
function Split({ s }) { const d = pair(s), t = d.reduce((a, x) => a + x[1], 0); let x = 20; return d.map(([l, v], i) => { const w = (v / t) * 360, g = <g key={l}><rect x={x} y="70" width={w - 3} height="52" rx="5" fill="var(--ink)" opacity={0.25 + (0.55 * i) / Math.max(1, d.length - 1)} /><T x={x + w / 2} y={60} b>{v}%</T>{wrap(l, 14).map((z, k) => <T key={k} x={Math.max(46, Math.min(354, x + w / 2))} y={142 + k * 14}>{z}</T>)}</g>; x += w; return g; }); }
function Flow({ s }) { const d = s.split(">"), w = 380 / d.length; return d.map((l, i) => <g key={l}><rect x={10 + i * w + 4} y="68" width={w - 22} height="58" rx="8" fill="none" stroke="var(--ink)" strokeWidth="1.5" />{wrap(l, Math.max(9, Math.round((w - 26) / 7))).map((t, k, a) => <T key={k} x={10 + i * w + (w - 14) / 2} y={101 + (k - (a.length - 1) / 2) * 14}>{t}</T>)}{i < d.length - 1 && <path d={`M${10 + (i + 1) * w - 15} 97h12m-5-5 5 5-5 5`} fill="none" stroke="var(--ink)" strokeWidth="1.8" />}</g>); }
function Scale({ s }) { const [a, b, at, l] = s.split("|"), x = 30 + (+at / 100) * 340; return <g><path d="M30 105h340" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" opacity=".4" /><circle cx={x} cy="105" r="9" fill="var(--ink)" /><T x={Math.max(90, Math.min(310, x))} y={80} b>{l}</T><T x={30} y={132} a="start">{a}</T><T x={370} y={132} a="end">{b}</T></g>; }
const KIND = { bars: Bars, line: Lines, lines: Lines, split: Split, flow: Flow, scale: Scale };
export function LessonArt({ art }) {
  if (!art) return null; const i = art.indexOf("|"), k = art.slice(0, i), C = KIND[k]; if (!C) return null;
  return <figure className="lesson-art"><svg viewBox="0 0 400 210" role="img" aria-label="Drawing for this lesson"><C s={art.slice(i + 1)} /></svg>{k !== "flow" && k !== "scale" && <figcaption className="small muted">Example figures</figcaption>}</figure>;
}
