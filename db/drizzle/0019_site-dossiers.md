# 0019 — Site development budgets and private documents

## Preconditions
- Requires schema version 0018 and the existing partner, location, proposal, milestone, app-user and audit masters.
- Run only through the project's migration runner against an explicitly labeled development/test target. No production DDL is performed by the application.
- Confirm proposal-to-location links point to the same partner before opening their dossier; the API rejects ambiguous legacy links.

## Postconditions
- Four additive tables persist canonical dossiers, cost items, private document metadata and review events.
- Each proposal/location can have at most one dossier. A dossier must reference at least one target.
- Money is whole VND, non-negative and at most 1 trillion per item. Document metadata permits PDF/JPEG/PNG up to 10 MiB.
- All parent and milestone references have foreign keys. The API additionally enforces milestone ownership, current tenant scope, immutable submitted records and optimistic versions.
- No existing rows are rewritten or deleted; the four tables begin empty. Verify zero orphan references, uniqueness and valid state transitions after application.

## Lock and timeout expectations
- Creates four empty tables and indexes. FK validation takes short locks on existing referenced masters; avoid concurrent schema migrations.
- No backfill. The migration runner owns transaction and advisory-lock behavior. Use its configured statement/lock timeouts and retry the whole migration on lock timeout.

## Estimated rows
- Zero initial rows. API limits each dossier to 200 cost items and 200 upload reservations/documents, with the most recent 100 history events returned.

## Backup and restore rehearsal
- Not rehearsed; development migration application is blocked until the dedicated migration connection is configured. Existing checkpoint recovery remains available. Production restore rehearsal and publish approval are separate gates.

## Rollback or forward-fix
- Keep additive tables and financial/document history. Disable dossier navigation/endpoints if necessary and correct through a forward-fix migration.
- Do not drop documents or cost records after use. Uploaded bytes remain in private App Storage; PostgreSQL stores paths and metadata only.
