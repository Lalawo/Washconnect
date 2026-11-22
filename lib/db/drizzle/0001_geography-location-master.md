# 0001 — Geographic hierarchy and location configuration

## Preconditions

- The current-schema baseline is tracked and `migration:status` reports no drift.
- The existing development database was checked before this migration: 34 province rows and 1,700 locations, all with a province assignment and valid `active` status.
- The `VN` country code is the canonical country for this Vietnam-wide product. The migration creates it once, backfills every existing province to it, and leaves district/ward tables empty rather than inventing administrative data.

## Postconditions

- Existing province and location primary keys and rows remain unchanged; all 34 provinces reference Vietnam.
- Existing locations receive one initial status-history record each; new location geography columns remain nullable until verified source data is entered.
- Countries, districts, wards, wash models, location model assignments, effective-dated opening hours, zones, lanes, bays, and location status history are available with their declared constraints.
- Re-running the migration is prevented by the versioned migration checksum and journal.

## Lock and timeout expectations

- The migration creates additive tables and indexes, adds nullable location columns, backfills 34 province rows and 1,700 location-history rows, then makes the province country reference required.
- PostgreSQL briefly locks `provinces` for the country column and `locations` for status-history reads; the known backfill is small. The migration runner serializes application with its advisory lock.
- No batch resume is needed because this bounded backfill runs in the migration transaction.

## Estimated rows

- Development baseline: 34 province updates, 1 Vietnam country row, and 1,700 initial location-status rows.
- New geography and configuration tables begin empty. No district or ward rows are fabricated.
- A fresh baseline database has zero locations and provinces, so its data backfill inserts no status-history rows and updates no provinces.

## Backup and restore rehearsal

- Run `pnpm --filter @workspace/db run verify:migrations` against the disposable test database; it exercises fresh install, baseline adoption, drift checks, and custom-format backup/restore without touching development or production.
- After applying to development, verify the province and location counts, country assignment, status-history count, and clean `migration:status`.
- Production migration and provider backup approval are separate; this project migration runner cannot target production.

## Rollback or forward-fix

- Do not drop the added tables or columns to roll back application code. The application can stop using the new fields while the additive schema remains.
- If a backfill or constraint check fails, the migration transaction must leave the prior schema and data intact. Correct with a reviewed forward-fix and re-run the development checks.
- Existing province/location primary keys and source records must not be rewritten or deleted.
