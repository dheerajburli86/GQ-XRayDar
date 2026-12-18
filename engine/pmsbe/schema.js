// Table definitions for the PMS backend (blueprint section 2). ONE source: scripts/gen_pmsbe_sql.mjs turns this into the migration,
// and tests/pmsbe.schema.test.mjs fails if the checked-in SQL drifts from it.
// Column spec: "name type" ; types: t text, n numeric(38,18) money/qty as decimal strings, d date, ts timestamptz, j jsonb, b boolean, i integer.
// Every table also gets: created_at timestamptz default now(). Mutable tables also get updated_at. Immutable tables refuse UPDATE and DELETE.
export const TABLES = {
  portfolio: { cols: "id t, name t, base_currency t, status t, benchmark_id t, calendar_id t, inception_date d, owner_user_id t, policy_version t, meta j", unique: [["name"]], mutable: true },
  account: { cols: "id t, portfolio_id t, name t, kind t, broker t, external_ref t, currency t, status t", unique: [["portfolio_id", "name"]], mutable: true },
  cash_account: { cols: "id t, portfolio_id t, account_id t, currency t, status t", unique: [["portfolio_id", "account_id", "currency"]], mutable: true },
  instrument: { cols: "id t, symbol t, name t, kind t, currency t, exchange t, isin t, lot_size n, multiplier n, tick_size n, status t, meta j", unique: [["symbol", "exchange"]], mutable: true },
  access: { cols: "id t, portfolio_id t, user_id t, level t", unique: [["portfolio_id", "user_id"]], mutable: true },
  import_batch: { cols: "id t, portfolio_id t, source t, file_hash t, status t, rows_total i, rows_ok i, rows_failed i, created_by t, summary j", unique: [["portfolio_id", "file_hash"]], mutable: true },
  import_row: { cols: "id t, batch_id t, row_no i, status t, raw j, errors j, transaction_id t", unique: [["batch_id", "row_no"]], mutable: true },
  txn: { cols: "id t, portfolio_id t, account_id t, cash_account_id t, type t, state t, idempotency_key t, source_system t, source_txn_id t, fingerprint t, trade_date d, settle_date d, instrument_id t, side t, quantity n, price n, gross_amount n, net_amount n, currency t, fx_rate n, charges j, tax_withheld n, payload j, errors j, warnings j, exception j, requested_by t, approved_by t, reverses_id t, posted_at ts, version i", unique: [["idempotency_key"]], mutable: true },
  txn_event: { cols: "id t, txn_id t, from_state t, to_state t, actor t, reason t, detail j", unique: [], mutable: false },
  approval: { cols: "id t, subject_kind t, subject_id t, requested_by t, decided_by t, decision t, reason t, decided_at ts", unique: [["subject_kind", "subject_id", "decided_by"]], mutable: true },
  period: { cols: "id t, portfolio_id t, period_start d, period_end d, state t, closed_by t, closed_at ts", unique: [["portfolio_id", "period_start"]], mutable: true },
  journal: { cols: "id t, portfolio_id t, source_txn_id t, event_type t, business_date d, posting_ts ts, currency_base t, status t, reverses_id t, policy_version t, memo t", unique: [["source_txn_id", "event_type"]], mutable: false },
  journal_line: { cols: "id t, journal_id t, line_no i, account_code t, side t, amount n, currency t, fx_rate n, base_amount n, cash_account_id t, instrument_id t, memo t", unique: [["journal_id", "line_no"]], mutable: false },
  cash_entry: { cols: "id t, cash_account_id t, source_txn_id t, leg t, value_date d, posting_date d, amount n, currency t, movement_type t, settlement_status t, restriction_type t", unique: [["source_txn_id", "leg"]], mutable: false },
  settlement: { cols: "id t, cash_account_id t, source_txn_id t, settlement_key t, expected_amount n, currency t, value_date d, status t, actual_amount n, actual_date d, exception j", unique: [["settlement_key"]], mutable: true },
  cash_hold: { cols: "id t, cash_account_id t, type t, amount n, from_date d, released b, reason t", unique: [], mutable: true },
  cash_snapshot: { cols: "id t, cash_account_id t, as_of d, rule_version t, data j, watermark j", unique: [["cash_account_id", "as_of"]], mutable: true },
  lot: { cols: "id t, portfolio_id t, account_id t, instrument_id t, open_date d, quantity n, unit_cost n, unit_cost_base n, currency t, source_txn_id t, source_movement t, closed b", unique: [["source_movement"]], mutable: true },
  lot_movement: { cols: "id t, lot_id t, txn_id t, kind t, quantity n, native_amount n, base_amount n, movement_key t", unique: [["movement_key"]], mutable: false },
  position_snapshot: { cols: "id t, portfolio_id t, as_of d, instrument_id t, quantity n, book_cost_base n, market_value_base n, data j", unique: [["portfolio_id", "as_of", "instrument_id"]], mutable: true },
  price: { cols: "id t, instrument_id t, observed_at d, price n, currency t, price_type t, source t, quality t, version i", unique: [["instrument_id", "observed_at", "source", "version"]], mutable: false },
  fx_rate: { cols: "id t, from_ccy t, to_ccy t, observed_at d, rate n, rate_type t, source t, version i", unique: [["from_ccy", "to_ccy", "observed_at", "source", "rate_type", "version"]], mutable: false },
  corporate_action: { cols: "id t, instrument_id t, type t, ex_date d, record_date d, pay_date d, ratio n, cash_per_share n, new_instrument_id t, cost_share n, status t, applied_at ts", unique: [["instrument_id", "type", "ex_date"]], mutable: true },
  nav_run: { cols: "id t, portfolio_id t, as_of d, status t, nav n, provisional b, requested_by t, approved_by t, restates_run_id t, restatement_reason t, calc_version t, policy_version t, watermark j, result j", unique: [], mutable: true },
  nav_snapshot: { cols: "id t, run_id t, portfolio_id t, as_of d, nav n, components j", unique: [["run_id"]], mutable: false },
  performance_run: { cols: "id t, portfolio_id t, as_of d, nav_run_id t, calc_version t, result j", unique: [["portfolio_id", "as_of", "nav_run_id"]], mutable: true },
  risk_run: { cols: "id t, portfolio_id t, as_of d, nav_run_id t, calc_version t, result j", unique: [["portfolio_id", "as_of", "nav_run_id"]], mutable: true },
  recon_run: { cols: "id t, portfolio_id t, kind t, as_of d, status t, summary j, created_by t", unique: [], mutable: true },
  recon_exception: { cols: "id t, run_id t, kind t, key t, state t, detail j, resolution_reason t, resolved_by t", unique: [["run_id", "key", "kind"]], mutable: true },
  limit_def: { cols: "id t, portfolio_id t, metric t, comparator t, warn n, breach n, critical n, owner t, active b", unique: [["portfolio_id", "metric"]], mutable: true },
  limit_breach: { cols: "id t, limit_id t, portfolio_id t, severity t, value n, opened_at ts, resolved_at ts, owner t", unique: [], mutable: true },
  outbox: { cols: "id t, type t, aggregate_id t, payload j, status t, attempts i, next_run_at ts, lease_until ts, last_error t, dedupe_key t", unique: [["dedupe_key"]], mutable: true },
  audit_event: { cols: "id t, actor t, action t, subject_kind t, subject_id t, portfolio_id t, detail j, request_id t", unique: [], mutable: false },
  dead_letter: { cols: "id t, outbox_id t, type t, payload j, error t, attempts i", unique: [], mutable: true },
};
export const TYPE = { t: "text", n: "numeric", d: "date", ts: "timestamptz", j: "jsonb", b: "boolean", i: "integer" };
export const colsOf = (name) => TABLES[name].cols.split(",").map((c) => { const [n, t] = c.trim().split(/\s+/); return { name: n, type: t }; });
export const tableName = (n) => `tas_pms_${n}`;
