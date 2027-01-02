# 0036 — Kiosk software version and vehicle classification results

## Preconditions

- Migration 0035 is applied.

## Postconditions

- New empty table `vehicle_classification_results`.
- `devices.software_version` is empty until a device reports its version. `anpr_events.image_path` and `wash_visits.vehicle_type_code` are null for every existing row.

## Dropped constraints

- None.

## Lock and timeout expectations

- Short ACCESS EXCLUSIVE locks on `devices`, `anpr_events` and `wash_visits`. The added columns are nullable or have a constant default, so no table is rewritten. The new foreign key on `wash_visits` scans the table once to validate null values.

## Estimated rows

- None inserted or changed.

## Backup and restore rehearsal

- Rehearsed with `verify:migrations` on PostgreSQL 16: fresh install, adoption, backup and restore.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new columns and table and keeps working.
