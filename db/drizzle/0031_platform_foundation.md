# 0031 — Platform foundation: organization types, user invitations, system settings

## Preconditions

- Migration 0030 is applied (`organizations`, `app_users` and `roles` exist).
- None of `organization_types`, `user_invitations`, `system_settings` exists, and `organizations` has no `organization_type_code` column. No existing data is read or rewritten.

## Postconditions

- New tables: `organization_types` (4 seeded rows), `user_invitations` (empty), `system_settings` (empty; every setting keeps its built-in default until it is changed).
- `organizations.organization_type_code` is NULL for every existing row; the row count of `organizations` is unchanged.
- No column is added to a table that the launch approval fingerprint reads (locations, bays, wash models, services, prices, hours, tasks, staff), so approved stations stay approved.

## Lock and timeout expectations

- `ALTER TABLE organizations ADD COLUMN` (nullable, no default) and its foreign key take a short ACCESS EXCLUSIVE lock on a small table. New tables are not in use yet. Expected well under one second; a 5 second lock timeout is ample.
- No backfill.

## Estimated rows

- 4 rows inserted into `organization_types`; 0 rows updated.

## Backup and restore rehearsal

- Rehearsed by installing 0000–0031 on an empty PostgreSQL 16 database and by applying 0031 alone on a database already at 0030.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The change is additive: the previous application version ignores the new tables and the new column, so rolling back the application needs no database change.
- Fix problems with a later migration. Do not drop the tables once invitations or settings have been recorded.
