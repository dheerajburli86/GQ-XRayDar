// Ray, the guide: a lens with a beam that looks at whatever is being explained. And the scan, the app's one loading mark.
const BARS = [18, 30, 24, 38, 28, 44, 34, 26, 40, 50, 36, 30, 46, 38, 28, 42, 52, 40, 32, 24, 36, 48, 34, 26, 38, 30, 20];
export function ScanMark() {
  return <div className="scan" aria-hidden>{BARS.map((h, i) => <i key={i} style={{ left: `${(i / BARS.length) * 100}%`, height: h }} />)}</div>;
}
export function Ray({ size = 44, talking = false, look = 0, spin = false }) {
  return (
    <svg className={`ray ${talking ? "talking" : ""} ${spin ? "spin" : ""}`} width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <circle cx="24" cy="24" r="22.5" className="ray-body" />
      <g className="ray-eye" style={{ transform: `rotate(${look}deg)`, transformOrigin: "24px 24px" }}>
        <circle cx="24" cy="24" r="12.5" className="ray-ring" />
        <path d="M24 24 L45 15.5 A22.5 22.5 0 0 1 45 32.5 Z" className="ray-beam" />
        <circle cx="28" cy="24" r="5.4" className="ray-pupil" />
      </g>
      <rect x="4" y="2" width="40" height="22" className="ray-lid" />
    </svg>
  );
}
