# 0006 — Store private payment receipt attachments

## Preconditions

- The existing sales schema and migrations `0000`–`0005` are applied.
- No existing receipt rows need to be rewritten or backfilled.
- The migration runner verifies the selected target and migration state before applying DDL.

## Postconditions

- Receipt evidence metadata is stored separately and references exactly one payment receipt.
- The object path is unique; file bytes remain in private object storage and are never stored in PostgreSQL.
- Deleting a receipt with linked evidence is restricted, preserving the reference.

## Lock and timeout expectations

- The migration creates one table, one index, and one unique index; it does not rewrite existing receipt data.
- Locks are limited to the newly created objects. No backfill or batch processing is required.

## Estimated rows

- Zero existing rows are affected. New attachment rows are created only when a receipt is submitted with uploaded evidence.

## Backup and restore rehearsal

- The repository's disposable-database migration verification should confirm fresh install, baseline upgrade, and backup/restore behavior.
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- Keep the additive table and disable attachment submission or viewing if the feature must be paused.
- Prefer a forward-fix so evidence references are not dropped.
