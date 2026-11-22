# 0003 — Constrain location status and address hierarchy

## Preconditions

- Migrations `0001_geography-location-master` and `0002_location-hierarchy-constraints` are applied.
- Before adding the status check, the development database was inspected: all 1,700 existing locations use `active`; district and ward columns are null.

## Postconditions

- Location status is restricted to `unassigned`, `active`, `suspended`, or `maintenance`.
- A district requires a province, and a ward requires a district; the composite foreign keys from migration 0002 enforce matching parents.
- Existing location IDs, province assignments, and status values remain unchanged.

## Lock and timeout expectations

- PostgreSQL scans `locations` to validate three check constraints and briefly takes the normal `ALTER TABLE` lock.
- The development table contains 1,700 rows. No data rewrite or batch job is required.

## Estimated rows

- Zero rows are updated. The checks validate the existing 1,700 locations and newly added null district/ward fields.

## Backup and restore rehearsal

- The disposable-database migration verification covers installation of the complete journal and custom-format backup/restore.
- Development verification checks all existing locations still satisfy the checks and migration status is clean.
- Production changes remain subject to the separate Publish schema review.

## Rollback or forward-fix

- Keep the checks while application code evolves; all accepted values are already used by the current portal.
- If a future status or address rule changes, add a compatible constraint migration after validating and correcting source rows. Do not delete locations or change their primary keys.
