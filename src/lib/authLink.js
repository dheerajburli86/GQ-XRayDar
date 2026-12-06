// Pure helpers for the password-reset flow (kept apart from the React component so they can be tested).

export function readRecoveryLink(loc = typeof window !== "undefined" ? window.location : { hash: "", search: "" }) {
  const hash = String(loc.hash || ""), q = new URLSearchParams(String(loc.search || ""));
  const th = q.get("token_hash");
  return { tokenHash: th && (q.get("type") || "recovery") === "recovery" ? th : null, implicit: /(^|[#&])type=recovery(&|$)/.test(hash) };
}

/** What the person is told when the auth server refuses to send (rate limit, address not allowed, ...). */
export function resetErrorText(error) {
  const m = `${error?.code || ""} ${error?.message || ""}`;
  if (error?.status === 429 || /rate.?limit|too many|over_email/i.test(m)) return "Too many reset emails were requested just now. Wait a few minutes (the limit is per hour), or ask an XRayDar admin to set a temporary password for you.";
  if (/not authorized|not allowed|sending.*(disabled|failed)|smtp|error sending/i.test(m)) return "The reset email could not be sent from here. Ask an XRayDar admin to set a temporary password for you (People & access).";
  return error?.message || "Could not send the reset email. Try again.";
}
