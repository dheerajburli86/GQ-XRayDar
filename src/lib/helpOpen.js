// Open an ⓘ help card from anywhere (left menu, home widgets): {id} uses the help catalogue ("page:<key>", "term:<key>"),
// {entry} passes a ready card ({title, what, why, how}). HelpLayer listens for the event and shows the same popup.
export function openHelp(e, { id, entry, label, hover = false, side = null } = {}) {
  if (!hover) { e?.preventDefault?.(); e?.stopPropagation?.(); }
  const r = e?.currentTarget?.getBoundingClientRect?.();
  const x = r ? r.right : (e?.clientX ?? 200), y = r ? (side === "right" ? r.top : r.bottom) : (e?.clientY ?? 200);
  window.dispatchEvent(new CustomEvent("gqta-help-open", { detail: { id, entry, label, x, y, hover, side } }));
}
/** Props for a small ⓘ button: the card opens on hover (owner, 9 Dec 2026: "hovering should be enough") and on click. */
export const helpIconProps = (card) => ({
  className: "nav-i", type: "button", "aria-label": `What is ${card?.title || "this"}?`,
  onMouseEnter: (e) => card && openHelp(e, { entry: card, hover: true }),
  onFocus: (e) => card && openHelp(e, { entry: card, hover: true }),
  onClick: (e) => { e.preventDefault(); e.stopPropagation(); if (card) openHelp(e, { entry: card }); },
  onMouseDown: (e) => e.stopPropagation(),
  draggable: false,
});
