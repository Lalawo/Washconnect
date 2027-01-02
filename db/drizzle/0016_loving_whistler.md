# 0016 — Persist Site Development Tasks

## Preconditions

- Apply migrations through 0015 before 0016; the repository migration runner applies the journal in order.
- No source-data backfill or prerequisite row state is required.
- Before using the task endpoints, confirm the standard site tables and partner assignments exist.

## Postconditions

- `site_development_tasks` stores development work and required launch checklist items linked to a partner and at least one proposal or location.
- `site_development_task_events` stores append-only task creation and update history.
- Task status, task type, priority, and sort order are constrained to supported values.
- No existing location, proposal, milestone, or customer rows are rewritten.

## Lock and timeout expectations

- Creates two new tables, foreign keys, checks, and indexes; no existing table is altered.
- DDL locks are limited to the newly created tables and should be brief.
- No data backfill, long-running batch, or resumable operation is required.

## Estimated rows

- Zero existing rows are affected.
- New task and event rows are created only by approved proposal transitions or authorized task/checklist actions.

## Backup and restore rehearsal

- No non-production backup/restore rehearsal was run during implementation.
- This migration is additive and does not rewrite existing records. Verify the development migration status and task endpoints after applying it; production schema changes remain part of the Publish flow.

## Rollback or forward-fix

- Disable the new Site Development screens and endpoints to stop using the added tables while keeping the schema in place.
- Correct any issues with a forward-compatible migration; do not remove the task tables in the same cutover.
