# 0009 — Franchise location development proposals

## Preconditions

- Apply after schema version 0008.
- This is an additive migration. It does not read or rewrite existing business records.
- Before applying, confirm the development and test databases have the expected 0008 migration recorded.

## Postconditions

- Create `franchise_location_proposals`, `franchise_location_milestones`, and `franchise_location_proposal_events`.
- Keep proposals linked to one partner and valid province/district/ward rows; link an approved proposal to at most one location.
- Keep milestone and event records linked to their proposal. Event rows retain the acting user (nullable if the account is later removed), before/after snapshots, and database creation time.
- Verify all three tables, declared foreign keys, status checks, and unique proposal-to-location index with `pnpm --filter @workspace/db run verify:migrations`.
- No backfill or row-count reconciliation is required because the migration creates empty tables.

## Lock and timeout expectations

- The migration creates three empty tables and their indexes/constraints. It does not lock existing operational tables beyond brief foreign-key catalog checks.
- No backfill or batch/resume behavior is needed.

## Estimated rows

- Zero existing rows are changed. New table size begins at zero and grows with location proposals, their milestones, and audit events.

## Backup and restore rehearsal

- Not performed: this work generated the migration only; it did not apply database changes. Rehearse backup and restore in a non-production environment before applying the migration.

## Rollback or forward-fix

- Prefer a forward-fix. The application can be disabled while keeping these additive tables in place.
- Do not drop proposal, milestone, or event data as part of a rollback. Production migration approval and backup/restore are separate operational gates.
