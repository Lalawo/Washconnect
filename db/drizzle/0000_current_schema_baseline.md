# Current schema baseline

## Preconditions

- The WashConnect architecture review has been approved for this migration foundation.
- For a fresh database, no application tables exist; apply the versioned SQL with `migration:run`.
- For an existing database, `migration:status` must report `BASELINE_READY`. The baseline command compares the public tables, columns, types, nullability, primary keys, foreign keys, and declared indexes/unique constraints against the checked-in Drizzle snapshot.
- Existing data and application objects must remain untouched. Adoption records only the baseline checksum and version after a separate operator confirms the schema match.

## Postconditions

- All 61 baseline tables and their represented columns and constraints exist on a fresh database.
- The database records this migration's checksum and timestamp in `drizzle.__drizzle_migrations`.
- `migration:status` reports `TRACKED` with no schema mismatch.

## Lock and timeout expectations

- Fresh-install DDL is additive `CREATE TABLE` and index/constraint creation.
- The migration runner takes a PostgreSQL advisory lock so two migration processes cannot apply changes concurrently.
- Existing-database adoption only creates or fills the Drizzle migration metadata table in one transaction; it does not replay baseline DDL.
- Do not run this baseline against a production database. There is no production migration command in this project.

## Estimated rows

- No rows are copied, updated, or deleted. Fresh-install table row counts are zero.

## Backup and restore rehearsal

- CI runs the current-schema adoption on a disposable PostgreSQL database, adds a fixture row, creates a custom-format dump, restores it into a second disposable database, and checks schema state and fixture retention.
- For an existing non-production database, take and verify the database provider's backup before adoption. Do not create an in-app or scheduled production dump.

## Rollback or forward-fix

- The baseline has no down migration. If a fresh install fails, discard only that disposable database and correct the migration before retrying.
- If an existing development database fails adoption, leave its data and schema unchanged, reconcile the schema mismatch, then retry.
- After adoption, correct additive schema issues with a reviewed forward migration. Never rewrite legacy primary keys or drop tables/columns as part of baseline adoption.
