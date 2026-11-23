# 0008 — Shared service and amenity catalog

## Preconditions

- Migration `0007_large_ultimatum` has been applied.
- This migration is additive and does not rewrite existing rows. Confirm the migration ledger is at version 0007 or later before applying it.
- Check that no tables named `service_catalog_items` or `location_service_assignments` already exist outside the migration ledger.

## Postconditions

- A shared catalog stores coded service and amenity definitions without prices.
- Location assignments reference an existing location and catalog item and retain enabled state, status, and effective dates.
- Assignment identifiers are unique per location, catalog item, and effective start date; date ranges cannot end before they start.
- The migration inserts no data rows. Verify both new tables are present and contain zero rows immediately after migration.

## Lock and timeout expectations

- Creates two tables, two foreign keys, four check constraints, and three indexes; no existing table rows are rewritten.
- PostgreSQL takes brief catalog locks while creating each table and index. No backfill or long-running data lock is expected.
- Use the normal migration statement and lock timeouts. Stop and investigate if lock acquisition is not prompt; do not retry with elevated lock timeouts.

## Estimated rows

- Zero existing rows are affected. Both tables start empty; future row counts depend on Super Admin catalog entries and partner station assignments.

## Backup and restore rehearsal

- No backup/restore rehearsal was run as part of this code change. The migration is additive, but environment owners must complete their normal non-production backup and restore rehearsal before any production migration approval.

## Rollback or forward-fix

- Prefer a forward-fix for any application or data issue. The application can be rolled back while leaving these additive tables unused.
- Do not drop either table after records have been written. If the schema itself needs correction, add a compatible forward migration and preserve assignment history.
