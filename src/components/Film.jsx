// Small drawn pictures for the few places where a page has nothing to show yet: an X-ray film of the thing the page is about.
// The film stays black in both themes, like the left menu. Decorative only (hidden from screen readers), no colour, no motion.
// Use one per page at most, and only on an empty, coming-soon or problem state: never beside data.
const W = "#fff";
const candle = (x, top, h, up, a = 0.75, key = x) => (
  <g key={key}>
    <rect x={x + 4.2} y={top - 9} width="1.6" height={h + 18} fill={W} opacity={a * 0.8} />
    <rect x={x} y={top} width="10" height={h} rx="2" fill={W} opacity={up ? a * 0.38 : a} stroke={W} strokeOpacity={a} strokeWidth="1.2" />
  </g>
);
const ROW = [[62, 30, 1], [54, 26, 1], [60, 20, 0], [46, 32, 1], [36, 28, 1], [44, 18, 0], [28, 30, 1]];

const SCENES = {
  // a briefcase seen through: what is inside is the holdings
  portfolio: (
    <g>
      <path d="M100 40v-8a8 8 0 0 1 8-8h24a8 8 0 0 1 8 8v8" fill="none" stroke={W} strokeWidth="3" opacity=".7" />
      <rect x="52" y="40" width="136" height="84" rx="10" fill={W} opacity=".1" />
      <rect x="52" y="40" width="136" height="84" rx="10" fill="none" stroke={W} strokeWidth="1.6" opacity=".75" />
      <path d="M52 78h136" stroke={W} strokeWidth="1.2" opacity=".28" />
      {ROW.slice(1, 7).map(([t, h, up], i) => candle(68 + i * 19, t + 26, h, up, 0.8))}
    </g>
  ),
  // two speech bubbles, a chart inside the first
  chat: (
    <g>
      <path d="M48 30h92a10 10 0 0 1 10 10v44a10 10 0 0 1-10 10H78l-16 14V94H48a10 10 0 0 1-10-10V40a10 10 0 0 1 10-10z" fill={W} fillOpacity=".12" stroke={W} strokeOpacity=".75" strokeWidth="1.6" />
      <path d="M118 62h72a9 9 0 0 1 9 9v32a9 9 0 0 1-9 9h-8v12l-14-12h-50a9 9 0 0 1-9-9V71a9 9 0 0 1 9-9z" fill={W} fillOpacity=".22" stroke={W} strokeOpacity=".6" strokeWidth="1.4" />
      {ROW.slice(2, 6).map(([t, h, up], i) => candle(54 + i * 18, t + 4, h, up, 0.8))}
      {[134, 152, 170].map((x) => <circle key={x} cx={x} cy="87" r="4" fill={W} opacity=".85" />)}
    </g>
  ),
  // a film still being developed: the picture is clear on the left and not there yet on the right
  soon: (
    <g>
      {ROW.map(([t, h, up], i) => candle(38 + i * 25, t + 22, h, up, 0.85 - i * 0.12))}
      <path d="M36 118h168" stroke={W} strokeWidth="1" opacity=".25" />
      <path d="M126 20v106" stroke={W} strokeWidth="1" strokeDasharray="3 5" opacity=".45" />
    </g>
  ),
  // one candle with a break in it
  broken: (
    <g>
      {candle(56, 66, 34, 1, 0.35)}{candle(174, 50, 40, 1, 0.35)}
      <rect x="118.6" y="18" width="2.8" height="24" fill={W} opacity=".7" /><rect x="118.6" y="112" width="2.8" height="18" fill={W} opacity=".7" />
      <path d="M102 46a5 5 0 0 1 5-5h26a5 5 0 0 1 5 5v25l-9 6-8-7-9 9-10-5z" fill={W} opacity=".72" />
      <path d="M102 82l10 5 9-9 8 7 9-6v28a5 5 0 0 1-5 5h-26a5 5 0 0 1-5-5z" fill={W} opacity=".72" transform="rotate(4 120 98)" />
    </g>
  ),
  // a padlock and the pins inside it
  locked: (
    <g>
      <path d="M96 66V48a24 24 0 0 1 48 0v18" fill="none" stroke={W} strokeWidth="7" opacity=".45" />
      <rect x="80" y="66" width="80" height="60" rx="9" fill={W} fillOpacity=".14" stroke={W} strokeOpacity=".75" strokeWidth="1.6" />
      {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={93 + i * 12} y={78} width="6" height={[16, 24, 12, 20, 15][i]} rx="2" fill={W} opacity=".75" />)}
      <path d="M90 112h60" stroke={W} strokeWidth="5" strokeLinecap="round" opacity=".4" />
    </g>
  ),
};

export default function Film({ scene = "soon", width = 220 }) {
  return (
    <svg className="film" viewBox="0 0 240 150" width={width} aria-hidden="true" focusable="false" data-nosize>
      <path className="film-plate" d="M12 1h204l23 22v114a12 12 0 0 1-12 12H12A11 11 0 0 1 1 138V12A11 11 0 0 1 12 1z" />
      <circle cx="120" cy="75" r="62" fill="#fff" opacity=".035" /><circle cx="120" cy="75" r="40" fill="#fff" opacity=".035" />
      {[12, 21, 30].map((x) => <rect key={x} x={x} y="11" width="5" height="1.6" fill="#fff" opacity=".4" />)}
      {SCENES[scene] || SCENES.soon}
    </svg>
  );
}
/** Picture, a short title, one or two lines and the next step. */
export function EmptyFilm({ scene, title, children, action }) {
  return <div className="empty-film"><Film scene={scene} /><div className="stack" style={{ gap: 8 }}><h2>{title}</h2>{children}{action && <div className="row wrap" style={{ gap: 8 }}>{action}</div>}</div></div>;
}
