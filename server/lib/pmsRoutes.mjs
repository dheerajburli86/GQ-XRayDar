// REST /api/v1 for the PMS backend (blueprint section 12). Decimals travel as strings; every write takes an Idempotency-Key where it matters.
import { HttpError } from "./http.mjs";

export function registerPmsRoutes(r, { svc, auth, readJson, need, ready }) {
  const P = "/api/v1";
  const user = async (req, perm = "pms_read") => { const u = await auth.web(req); need(u, perm); if (!(await ready())) throw new HttpError(503, "the PMS backend tables are not installed yet", { code: "NOT_INSTALLED" }); return u; };
  const qs = (url, k, d = null) => url.searchParams.get(k) ?? d;
  const body = (req) => readJson(req, 5_000_000);
  const wrap = (fn) => async (req, p, url) => { try { return await fn(req, p, url); } catch (e) { throw svc.asHttp(e); } };
  const R = (m, path, perm, fn) => r[m](`${P}${path}`, wrap(async (req, p, url) => fn(await user(req, perm), req, p, url)));

  R("get", "/policy", "pms_read", async () => ({ policy_version: svc.policy.version || "pms-policy-1.0.0-default", decisions: svc.decisions, chart_of_accounts: svc.chart }));
  R("get", "/consolidated", "pms_read", async (u, req, p, url) => svc.consolidated(u, { currency: qs(url, "currency", "INR"), asOf: qs(url, "as_of") || undefined }));
  R("get", "/portfolios", "pms_read", async (u) => ({ portfolios: await svc.listPortfolios(u) }));
  R("post", "/portfolios", "pms_write", async (u, req) => ({ portfolio: await svc.createPortfolio(u, await body(req)) }));
  R("post", "/portfolios/:id/access", "pms_write", async (u, req, p) => ({ access: await svc.grant(u, p.id, await body(req)) }));
  R("post", "/portfolios/:id/accounts", "pms_write", async (u, req, p) => ({ account: await svc.addAccount(u, p.id, await body(req)) }));
  R("get", "/portfolios/:id/accounts", "pms_read", async (u, req, p) => ({ accounts: await svc.listAccounts(u, p.id) }));
  R("post", "/instruments", "pms_write", async (u, req) => ({ instrument: await svc.upsertInstrument(u, await body(req)) }));
  R("post", "/fx-rates", "pms_write", async (u, req) => svc.loadFx(u, (await body(req)).rates || []));
  R("post", "/prices", "pms_write", async (u, req) => svc.loadPrices(u, (await body(req)).prices || []));

  // transactions
  r.post(`${P}/portfolios/:id/transactions`, wrap(async (req, p) => {
    const u = await user(req, "pms_write"); const b = await body(req);
    const out = await svc.submitTransaction(u, { ...b, portfolio_id: p.id }, { idempotencyKey: req.headers["idempotency-key"] || null, requestId: req.headers["x-request-id"] || null });
    if (out.rejected) throw new HttpError(422, "validation failed", { code: "VALIDATION_FAILED", errors: out.errors, transaction_id: out.transaction.id });
    return out;
  }));
  R("get", "/portfolios/:id/transactions", "pms_read", async (u, req, p, url) => ({ transactions: await svc.listTransactions(u, p.id, { state: qs(url, "state"), limit: Number(qs(url, "limit", 200)) }) }));
  R("get", "/transactions/:id", "pms_read", async (u, req, p) => svc.getTransaction(u, p.id));
  R("post", "/transactions/:id/approve", "pms_write", async (u, req, p) => svc.approveTransaction(u, p.id, await body(req)));
  R("post", "/transactions/:id/reject", "pms_write", async (u, req, p) => svc.rejectTransaction(u, p.id, await body(req)));
  R("post", "/transactions/:id/reverse", "pms_write", async (u, req, p) => svc.reverseTransaction(u, p.id, await body(req)));
  R("post", "/portfolios/:id/imports", "pms_write", async (u, req, p) => svc.importBatch(u, p.id, await body(req)));
  R("post", "/imports/:id/approve", "pms_write", async (u, req, p) => svc.approveImport(u, p.id));

  // cash
  R("get", "/portfolios/:id/cash", "pms_read", async (u, req, p, url) => svc.cashView(u, p.id, qs(url, "as_of") || undefined));
  R("get", "/portfolios/:id/cash/forecast", "pms_read", async (u, req, p, url) => svc.cashForecast(u, p.id, qs(url, "as_of") || undefined));
  R("post", "/portfolios/:id/cash/holds", "pms_write", async (u, req, p) => ({ hold: await svc.addHold(u, p.id, await body(req)) }));
  R("post", "/portfolios/:id/settlements/confirm", "pms_write", async (u, req, p) => svc.settle(u, p.id, await body(req)));

  // positions, corporate actions, ledger, periods
  R("get", "/portfolios/:id/positions", "pms_read", async (u, req, p, url) => svc.positions(u, p.id, qs(url, "as_of") || undefined));
  R("get", "/portfolios/:id/ledger/trial-balance", "pms_read", async (u, req, p, url) => svc.trial(u, p.id, qs(url, "as_of") || undefined));
  R("post", "/corporate-actions", "pms_write", async (u, req) => ({ corporate_action: await svc.addCorporateAction(u, await body(req)) }));
  R("post", "/corporate-actions/:id/apply", "pms_write", async (u, req, p) => svc.applyCorporateAction(u, p.id));
  R("post", "/portfolios/:id/periods/close", "pms_write", async (u, req, p) => ({ period: await svc.closePeriod(u, p.id, await body(req)) }));
  R("post", "/portfolios/:id/periods/reopen", "pms_write", async (u, req, p) => ({ period: await svc.reopenPeriod(u, p.id, await body(req)) }));

  // NAV, performance, risk
  R("post", "/portfolios/:id/nav-runs", "pms_write", async (u, req, p) => svc.runNav(u, p.id, (await body(req)).as_of || undefined));
  R("get", "/portfolios/:id/nav-runs", "pms_read", async (u, req, p) => ({ runs: await svc.listNav(u, p.id) }));
  R("get", "/nav-runs/:id", "pms_read", async (u, req, p) => svc.getNav(u, p.id));
  R("post", "/nav-runs/:id/submit", "pms_write", async (u, req, p) => svc.submitNav(u, p.id));
  R("post", "/nav-runs/:id/approve", "pms_write", async (u, req, p) => svc.approveNav(u, p.id));
  R("post", "/nav-runs/:id/restate", "pms_write", async (u, req, p) => svc.restateNav(u, p.id, await body(req)));
  R("post", "/portfolios/:id/performance-runs", "pms_write", async (u, req, p) => svc.runPerformance(u, p.id, (await body(req)).as_of || undefined));
  R("post", "/portfolios/:id/risk-runs", "pms_write", async (u, req, p) => svc.runRisk(u, p.id, (await body(req)).as_of || undefined));
  R("post", "/portfolios/:id/limits", "pms_write", async (u, req, p) => ({ limit: await svc.setLimit(u, p.id, await body(req)) }));

  R("post", "/portfolios/:id/archive", "pms_write", async (u, req, p) => svc.archivePortfolio(u, p.id, await body(req)));
  R("post", "/portfolios/:id/reverse-all", "pms_write", async (u, req, p) => svc.reverseAll(u, p.id, await body(req)));

  // investors, units, fees, attribution
  R("post", "/portfolios/:id/investors", "pms_write", async (u, req, p) => ({ investor: await svc.addInvestor(u, p.id, await body(req)) }));
  r.post(`${P}/portfolios/:id/unit-transactions`, wrap(async (req, p) => svc.requestUnitTxn(await user(req, "pms_write"), p.id, await body(req), { idempotencyKey: req.headers["idempotency-key"] || null })));
  R("post", "/unit-transactions/:id/approve", "pms_write", async (u, req, p) => svc.decideUnitTxn(u, p.id, true, await body(req)));
  R("post", "/unit-transactions/:id/reject", "pms_write", async (u, req, p) => svc.decideUnitTxn(u, p.id, false, await body(req)));
  R("get", "/portfolios/:id/units", "pms_read", async (u, req, p, url) => svc.unitRegister(u, p.id, qs(url, "as_of") || undefined));
  R("post", "/portfolios/:id/fees/schedule", "pms_write", async (u, req, p) => svc.setFeeSchedule(u, p.id, await body(req)));
  R("post", "/portfolios/:id/fees/accrue", "pms_write", async (u, req, p) => svc.accrueFees(u, p.id, (await body(req)).up_to || undefined));
  R("get", "/portfolios/:id/fees", "pms_read", async (u, req, p, url) => svc.feeView(u, p.id, qs(url, "as_of") || undefined));
  R("get", "/portfolios/:id/attribution", "pms_read", async (u, req, p, url) => svc.attribution(u, p.id, { from: qs(url, "from"), to: qs(url, "to"), benchmark: qs(url, "benchmark", "NIFTY500") }));

  // reconciliation, audit, operations
  R("get", "/portfolios/:id/gross-net", "pms_read", async (u, req, p, url) => svc.grossNet(u, p.id, qs(url, "as_of") || undefined));
  R("get", "/portfolios/:id/reconciliations", "pms_read", async (u, req, p) => svc.reconView(u, p.id));
  R("get", "/waiting", "pms_read", async (u) => ({ items: await svc.waiting(u) }));
  R("post", "/portfolios/:id/reconciliations", "pms_write", async (u, req, p) => svc.reconcile(u, p.id, await body(req)));
  R("post", "/reconciliation-exceptions/:id/resolve", "pms_write", async (u, req, p) => ({ exception: await svc.resolveRecon(u, p.id, await body(req)) }));
  R("get", "/portfolios/:id/audit", "pms_read", async (u, req, p, url) => ({ events: await svc.auditLog(u, p.id, { limit: Number(qs(url, "limit", 200)) }) }));
  R("get", "/admin/outbox", "admin", async (u) => svc.outboxStatus(u));
}
