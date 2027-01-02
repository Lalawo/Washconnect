# 0039 — Configuration releases and device sync state

## Preconditions

- Migration 0038 is applied.

## Postconditions

- `config_releases` and `config_release_devices` exist and are empty.
- `devices.sync_state` is null until a kiosk or gateway reports.

## Dropped constraints

- None.

## Lock and timeout expectations

- Short ACCESS EXCLUSIVE lock on `devices` for one nullable column, without a rewrite. The new tables are empty.

## Estimated rows

- None changed.

## Backup and restore rehearsal

- Rehearsed with `verify:migrations` on PostgreSQL 16: fresh install, adoption, backup and restore.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new tables and column and keeps working.
