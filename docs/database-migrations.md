# WashConnect database migration runbook

## Scope and safety boundary

This workflow versions database changes, checks the recorded schema state, and rehearses installs and recovery on disposable PostgreSQL databases. It does not migrate production. The migration runner and direct Drizzle `push`/`migrate` commands require both `DB_MIGRATION_TARGET` and `MIGRATION_DATABASE_URL`, accept only `development` or `test`, and never fall back to `DATABASE_URL`.

Production changes remain a separate, explicitly approved operation. For Replit-managed production databases, use the supported Publish schema review/apply flow; do not run the project's migration or push commands against production. Production approval is not implied by approval of the architecture or this development workflow.

## Versioned changes

- `lib/db/drizzle/0000_current_schema_baseline.sql` is the versioned baseline generated from the current Drizzle schema.
- `meta/_journal.json` and the versioned snapshots are committed with each SQL migration.
- The runner serializes migration attempts with a PostgreSQL advisory lock and checks the recorded checksum and actual schema before reporting a clean state.
- Each SQL migration must have a same-named Markdown companion with preconditions, postconditions, lock/timeout expectations, estimated rows, backup/restore rehearsal, and rollback/forward-fix notes.
- Run `pnpm --filter @workspace/db run check:migrations` before review. It checks the Drizzle journal/snapshots, requires the operational notes, and blocks destructive DDL in migrations after the baseline.
- Generate future schema migrations with `pnpm --filter @workspace/db run generate -- --name <purpose>`. Review the SQL and snapshot, add the companion operations note, and keep each change additive and compatible.

## Inspect and apply in development

Use an explicitly selected development database URL. Do not use a production URL:

```sh
DB_MIGRATION_TARGET=development \
MIGRATION_DATABASE_URL="$DATABASE_URL" \
pnpm --filter @workspace/db run migration:status
```

For an empty development database, apply the reviewed migration journal:

```sh
DB_MIGRATION_TARGET=development \
MIGRATION_DATABASE_URL="$DATABASE_URL" \
pnpm --filter @workspace/db run migration:run
```

For a database already created from the current Drizzle schema, first require `migration:status` to report `BASELINE_READY`; then explicitly adopt the baseline:

```sh
DB_MIGRATION_TARGET=development \
MIGRATION_DATABASE_URL="$DATABASE_URL" \
pnpm --filter @workspace/db run migration:baseline -- --confirm-current-schema
```

Adoption checks the current public schema against the baseline snapshot and writes only the migration checksum/version metadata. It does not replay baseline DDL, update application data, or drop objects. If the schema differs, the command stops; reconcile the difference before retrying.

`push` exists only as a development compatibility aid. It requires the same explicit target and URL, and it is not a substitute for reviewed migrations. The former `push-force` command is intentionally unavailable.

## CI and recovery rehearsal

The database migration workflow uses an isolated PostgreSQL service and checks:

1. A fresh database installs the versioned baseline and reaches a clean tracked state.
2. Re-running the migration is safe and leaves the state unchanged.
3. A database built from the current schema can adopt the baseline without losing a fixture row.
4. The schema status command detects an untracked extra table.
5. A custom-format backup restores into another isolated database with the schema and fixture row intact.

The rehearsal creates and removes only its uniquely named temporary test databases. It does not connect to project development or production databases. Never use an application startup hook or deployment build step to run DDL.

## Compatibility and change policy

- Prefer expand → backfill → switch reads/writes → contract, with each stage independently reviewed and reversible at the application layer.
- Keep changes additive while old and new application versions may be running together.
- Backfills must be idempotent, resumable, batched, and reconciled before switching reads or writes.
- Correct already-written data with a forward-fix or compensating transaction; do not rely on destructive downgrade scripts.
- Do not rewrite existing primary keys or remove tables/columns in one migration. A later contract step requires a separate plan and approval.
- Every production migration, data deletion, or recovery action requires separate approval and a verified provider-managed backup/restore plan.
