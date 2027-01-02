# 0022 — Partner tax identification

## Preconditions

- The `partners` table exists at schema version 0021.
- The tax-code column is additive and starts empty; existing partner and site rows are not rewritten.
- Confirm there are no existing partner tax codes before applying this migration.

## Postconditions

- `partners.tax_code` is nullable for legacy and unverified records.
- Non-null partner tax codes are unique; the API validates the 10-digit legal-entity format.
- Partner IDs, site assignments, proposals, and operating history remain unchanged.

## Lock and timeout expectations

- PostgreSQL takes a brief metadata lock to add a nullable column and unique constraint.
- No table rewrite or row backfill is performed.

## Estimated rows

- One table alteration; zero existing rows are updated.
- The development database currently contains 340 partner rows.

## Backup and restore rehearsal

- Development-only schema update; no production database was changed.
- Verify the added field and partner/site counts after applying the migration.

## Rollback or forward-fix

- Keep the nullable field if the UI release needs to be disabled; older clients can continue using the existing fields.
- If the unique constraint causes an unexpected conflict, inspect partner tax-code values and apply a forward-fix; do not remove partner or site records.
