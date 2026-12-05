# 0028 — Device credentials, kiosk machine sessions, machine commands, wallet payment intents, bank webhooks and kiosk credits

## Preconditions

- Migration 0027 is applied.
- `devices`, `branches`, `locations`, `location_bays`, `wash_visits`, `wash_orders` and `branch_transactions` exist (all created by earlier migrations).
- No existing data is read or rewritten; nothing needs to be checked before the writes.

## Postconditions

- Six new, empty tables exist: `device_credentials`, `machine_sessions`, `machine_commands`, `payment_intents`, `payment_webhook_events`, `kiosk_credits`.
- A device can have at most one open machine session (`pending_payment`, `paid`, `washing`) — enforced by `machine_sessions_device_open_unique`.
- A visit belongs to at most one machine session; kiosk create requests are idempotent per device (`machine_sessions_create_idempotency_unique`).
- Each gateway transaction is stored once (`payment_webhook_events_provider_tx_unique`), so webhook retries cannot double-record money.
- Existing tables, columns, constraints and rows are unchanged. Staff-operated visits behave exactly as before.

## Lock and timeout expectations

- `CREATE TABLE` / `CREATE INDEX` on new empty tables: no waits on existing data.
- Each `ADD CONSTRAINT ... FOREIGN KEY` on a new table briefly takes a SHARE ROW EXCLUSIVE lock on the referenced existing table (`devices`, `branches`, `locations`, `location_bays`, `wash_visits`, `wash_orders`, `branch_transactions`). Validation scans only the new empty table, so each lock is held for milliseconds. Run with `lock_timeout = '5s'`; on timeout simply re-run (the whole migration is one transaction).

## Estimated rows

- 0 rows inserted or updated. All new tables start empty.

## Backup and restore rehearsal

- Rehearsed through `verify:migrations` (fresh database, upgrade from 0027, and backup/restore round-trip on a disposable PostgreSQL).
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- Additive only. If the kiosk feature must be disabled, revoke device credentials (or leave `SEPAY_WEBHOOK_*` / `CASSO_WEBHOOK_SECRET` unset so webhooks are refused); the empty or partly-filled tables are harmless to the rest of the application.
- Do not drop the tables once money has been recorded through `payment_webhook_events` / `kiosk_credits`; use a forward migration to adjust.
