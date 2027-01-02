# <version> — <short purpose>

## Preconditions

- State the required prior schema version and the exact source-data conditions.
- State how any prerequisite data is checked before writes begin.

## Postconditions

- State the schema and data invariants that must hold after the migration.
- Include row-count, orphan, uniqueness, or ledger reconciliation checks where relevant.

## Lock and timeout expectations

- Identify tables/operations that take locks, expected lock duration, and statement/lock timeout.
- Describe batch size and resume behavior for backfills.

## Estimated rows

- Estimate affected rows and explain how the estimate was obtained.

## Backup and restore rehearsal

- Record the non-production backup/restore rehearsal and the verification used.
- Production backup, restore, and migration approval are separate operational gates.

## Rollback or forward-fix

- Prefer a forward-fix or compensating migration when data has been written.
- Explain how to disable the application change while keeping the additive schema compatible.
- Do not change or remove a primary key, table, or column in the same cutover.
