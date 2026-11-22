# 0005 — Add customer addresses and consent history

## Preconditions

- The existing customer schema and migrations `0001`–`0004` are applied.
- These are additive tables; no existing customer rows need to be rewritten or backfilled.
- The migration runner verifies its target and migration state before applying DDL.

## Postconditions

- Customers can have multiple typed addresses, with at most one default per address type.
- Consent decisions are stored as separate rows with purpose, policy version, source, actor, and server timestamp.
- Consent rows reference their customer and, for withdrawals, the prior consent event; history is never updated or deleted by the application.
- Address and consent records cannot be removed by deleting a customer.

## Lock and timeout expectations

- The migration creates two tables and their indexes and foreign keys. It does not lock or rewrite existing customer data.
- Locks are limited to the newly created objects; the migration runner's configured statement and lock timeouts apply.
- No backfill or batch processing is required.

## Estimated rows

- Zero existing rows are affected. The migration creates empty tables; future rows are written only by customer-address and consent APIs.

## Backup and restore rehearsal

- The repository's disposable-database migration verification installs the complete journal and rehearses custom-format backup and restore.
- Development verification should confirm both tables, indexes, and constraints after migration.
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- Keep the additive tables and disable the application routes if the feature must be paused.
- Prefer a forward-fix for any constraint or application issue so consent evidence is not removed.
- Do not drop consent history or change existing customer identifiers as part of a rollback.
