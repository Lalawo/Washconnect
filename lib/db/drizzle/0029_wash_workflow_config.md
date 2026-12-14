# 0029 — Wash workflow, stage duration and timer configuration; kiosk self-wash and cash

## Preconditions

- Migration 0028 is applied (`machine_sessions` exists).
- `platform_wash_models` contains `SELF_WASH` and `AUTOMATIC_WASH` (seeded by 0010). If either is missing the seed `INSERT ... SELECT` statements simply insert fewer rows; the `wash_workflows` insert would fail on the foreign key, so check with `select model_code from platform_wash_models where model_code in ('SELF_WASH','AUTOMATIC_WASH')` (expect 2 rows) before running.
- No existing data is read or rewritten apart from adding nullable/defaulted columns to `machine_sessions`.

## Postconditions

- New tables: `wash_stages`, `wash_workflows`, `wash_workflow_versions`, `wash_workflow_stages`, `wash_workflow_assignments`, `wash_stage_duration_overrides`, `wash_session_steps`, `wash_stage_timer_events`, `wash_workflow_change_logs`.
- Seed: 9 stages, 3 workflows (`WF-SELF-001`, `WF-AUTO-001`, `WF-AUTO-002`), each with one published version 1 (5 + 6 + 6 stages) and one active PLATFORM assignment (self and automatic standard are defaults, ±20% overrides allowed).
- `machine_sessions` gains `wash_model`, `workflow_version_id`, `workflow_snapshot` (all nullable) and `cash_received integer not null default 0`; existing rows get NULL / 0.
- At most one draft and one published version per workflow; stage sequence numbers are unique per version; assignment scope columns match `scope_type`.
- Seeds use `ON CONFLICT DO NOTHING` / `NOT EXISTS`, so re-running is harmless.

## Lock and timeout expectations

- `CREATE TABLE` / `CREATE INDEX` on new tables: no waits on existing data.
- `ALTER TABLE machine_sessions ADD COLUMN` with a constant default is metadata-only on PostgreSQL 11+; it takes a brief ACCESS EXCLUSIVE lock on `machine_sessions` (a kiosk-only table introduced in 0028, few rows).
- The two new CHECK constraints on `machine_sessions` validate existing rows (NULL / 0 pass) with a short scan of that small table.
- Foreign keys from new tables briefly take SHARE ROW EXCLUSIVE locks on `platform_wash_models`, `app_users`, `partners`, `locations`, `machine_sessions`. Run with `lock_timeout = '5s'`; on timeout re-run (single transaction).

## Estimated rows

- Inserted: 9 stages + 3 workflows + 3 versions + 17 workflow stages + 3 assignments = 35 rows. Updated: 3 version totals. Counted from the seed lists in this file.

## Backup and restore rehearsal

- Rehearsed through `verify:migrations` (fresh database, upgrade from 0028, backup/restore round-trip on a disposable PostgreSQL).
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- Additive only. To disable the feature keep the tables and stop using them: kiosks fall back to package metadata when no workflow resolves.
- Do not drop `wash_session_steps` / `wash_stage_timer_events` once sessions have run (they are the execution history); use a forward migration to adjust.
