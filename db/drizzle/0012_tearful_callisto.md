# 0012 — Add scoped service price history and approvals

## Preconditions

- Migration `0011_thin_robin_chapel` is applied.
- `service_catalog_items`, `partners`, `locations`, and `app_users` exist at the journaled schema version.
- The migration creates an empty price-history table; it does not infer or copy prices from legacy wash services.

## Postconditions

- Price proposals are tied to one catalog item and exactly one platform, partner, or location scope.
- Effective dates, non-negative prices, proposal authors, review authors, and review reasons are stored.
- Scope foreign keys and scope/date uniqueness indexes prevent orphaned and duplicate-start records.
- Existing wash service prices and order snapshots are unchanged.

## Lock and timeout expectations

- Creates one table, five foreign keys, four checks, five indexes, and no data backfill.
- Locks are limited to metadata operations on the new table; existing service and order tables are not rewritten.
- Price interval checks use transaction-scoped advisory locks on the individual scope and catalog item.

## Estimated rows

- Zero existing rows are modified; the new table begins empty.
- Future row volume is one row per proposed price change, retained as history.

## Backup and restore rehearsal

- Run the isolated migration rehearsal against a disposable test database before merging.
- Verify the new table checks, scope foreign keys, unique starts, and application read/write behavior.
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- The migration is additive. Disable the pricing API and UI while leaving the table in place if an application rollback is needed.
- Keep recorded proposals and review history; use a forward-fix for any data or policy correction.
