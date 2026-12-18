// Event catalogue and job runner rules (blueprint section 13). Pure helpers: backoff, lease, dead-letter decision, catalogue.
export const EVENTS = {
  "transaction.received": { next: ["transaction.validated"] }, "transaction.validated": { next: ["transaction.approved", "transaction.rejected"] },
  "transaction.approved": { next: ["transaction.posted"] }, "transaction.posted": { next: ["position.updated", "cash.updated", "nav.dirty"] },
  "transaction.reversed": { next: ["position.updated", "cash.updated", "nav.dirty"] }, "cash.updated": { next: ["cash.forecast.refresh"] },
  "position.updated": { next: ["nav.dirty"] }, "price.loaded": { next: ["nav.dirty"] }, "fx.loaded": { next: ["nav.dirty"] },
  "nav.dirty": { next: [] }, "nav.approved": { next: ["performance.refresh", "risk.refresh"] }, "recon.completed": { next: [] }, "period.closed": { next: [] },
};
export const JOB_KINDS = ["OUTBOX_DELIVER", "CASH_FORECAST", "NAV_DIRTY", "PERFORMANCE", "RISK", "RECON", "SETTLEMENT_SWEEP"];
export const RETRY = { maxAttempts: 5, baseMs: 2000, factor: 4, maxMs: 15 * 60 * 1000, leaseMs: 5 * 60 * 1000 };

export const backoffMs = (attempt, cfg = RETRY) => Math.min(cfg.maxMs, cfg.baseMs * cfg.factor ** Math.max(0, attempt - 1));
/** Outcome of a failed attempt: retry with a delay, or dead-letter once the attempts are used. */
export function afterFailure(job, now = Date.now(), cfg = RETRY) {
  const attempts = (job.attempts || 0) + 1;
  return attempts >= cfg.maxAttempts ? { status: "DEAD", attempts, next_run_at: null } : { status: "RETRY", attempts, next_run_at: new Date(now + backoffMs(attempts, cfg)).toISOString() };
}
export const leaseExpired = (job, now = Date.now()) => !!job.lease_until && new Date(job.lease_until).getTime() < now;
export const claimable = (job, now = Date.now()) => (job.status === "PENDING" || job.status === "RETRY") && (!job.next_run_at || new Date(job.next_run_at).getTime() <= now) || (job.status === "RUNNING" && leaseExpired(job, now));
export const nextEvents = (type) => EVENTS[type]?.next || [];
/** Idempotent handler key: the same event delivered twice maps to the same key so the handler can upsert. */
export const handlerKey = (event, handler) => `${event.id}:${handler}`;
