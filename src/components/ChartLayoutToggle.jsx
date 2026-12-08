// One chart or 2 / 3 / 4 charts per row: the same control, in the same place (right under the period selector), on the
// Chart lab and the multi-tile screen, so single and multi-chart viewing are one view (Shankar Sir, Dec 2026).
export function ChartLayoutToggle({ value, onChange }) {
  return (
    <div className="row layout-toggle" style={{ gap: 6, marginTop: 6, alignItems: "center" }}>
      <span className="small muted">Layout</span>
      <div className="seg" title="One big chart, or 2, 3 or 4 charts per row">
        {[[1, "▣ 1 chart"], [2, "◫ 2 per row"], [3, "▥ 3 per row"], [4, "▦ 4 per row"]].map(([n, l]) => <button key={n} className={value === n ? "on" : ""} onClick={() => onChange(n)}>{l}</button>)}
      </div>
    </div>
  );
}
