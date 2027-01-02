# 0030 — Shared station queue for several kiosks and several bays

## Preconditions

- Migration 0029 is applied.
- No existing row is rewritten; nothing needs to be checked before the writes.

## Postconditions

- `machine_sessions` gains `kiosk_device_id`, `ticket_no`, `queued_at`, `called_at`, `planned_seconds` (all nullable) and `missed_calls integer not null default 0`; existing rows get NULL / 0 and keep working as single-bay sessions.
- `machine_sessions.status` also accepts `queued`: a paid car waiting for any compatible bay. It is outside `machine_sessions_device_open_unique`, so a kiosk can sell again while earlier cars wait. A called car moves to the machine of its bay, so that index still guarantees one car per machine.
- One partial index supports the station queue.
- Bay settings for the queue live in `devices.configuration.bay`, not in `location_bays`, so approved site launches stay valid.

## Dropped constraints

- `machine_sessions_status_check` is replaced in the same transaction by a wider check with the same name (adds `queued`). Every existing value stays valid.

## Lock and timeout expectations

- `ADD COLUMN` is metadata-only on PostgreSQL 11+. The check, foreign key and index scan `machine_sessions` once under a short ACCESS EXCLUSIVE lock (a kiosk-only table introduced in 0028, few rows). The foreign key briefly takes SHARE ROW EXCLUSIVE on `devices`.
- Run with `lock_timeout = '5s'`; on timeout re-run (single transaction).

## Estimated rows

- 0 rows inserted or updated.

## Backup and restore rehearsal

- Rehearsed through `verify:migrations` (fresh database, upgrade from 0029, backup/restore round-trip on a disposable PostgreSQL).
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- To disable the feature, set every kiosk back to its own bay on the W-station page and let the open queue run empty. Older application code ignores the new columns; it does not show `queued` cars, so finish or refund them first.
- Do not narrow the status check while a `queued` row exists; use a forward migration.
