// Open an ⓘ help card from anywhere (left menu, home widgets): {id} uses the help catalogue ("page:<key>", "term:<key>"),
// {entry} passes a ready card ({title, what, why, how}). HelpLayer listens for the event and shows the same popup.
export function openHelp(e, { id, entry, label } = {}) {
  e?.preventDefault?.(); e?.stopPropagation?.();
  const r = e?.currentTarget?.getBoundingClientRect?.();
  const x = r ? r.right : (e?.clientX ?? 200), y = r ? r.bottom : (e?.clientY ?? 200);
  window.dispatchEvent(new CustomEvent("gqta-help-open", { detail: { id, entry, label, x, y } }));
}
