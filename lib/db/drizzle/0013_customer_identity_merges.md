# 0013 — Preserve safe sign-in recovery after customer merges

## Preconditions

- Migration `0012_tearful_callisto` is applied.
- `users` exists with stable customer IDs and Clerk identity IDs are never used as credentials.
- No data backfill is required; the new recovery registry starts empty.

## Postconditions

- A detached sign-in identity can be matched later using only its SHA-256 hash.
- Recovery records point to the current retained customer and the customer row from which the identity was detached.
- Identity hashes are unique, and referenced customer records cannot be deleted while recovery history depends on them.
- No Clerk user ID, session, token, password, or other credential is copied into this table.

## Lock and timeout expectations

- Creates one empty table, two foreign keys, and two unique indexes.
- Locks are metadata-only on the new table; there is no rewrite, backfill, or lock on existing customer rows.
- The merge transaction inserts at most one recovery record per merge and updates pointers for earlier recovery records when a survivor is merged again.

## Estimated rows

- Zero rows are changed during migration.
- One row is added only when a merge detaches a linked sign-in identity; ordinary merges and vehicle merges add none.

## Backup and restore rehearsal

- Not performed for this schema-only additive change; the table is empty at migration time and no existing data is rewritten.
- Production backup, restore rehearsal, and Publish schema approval remain separate operational gates.

## Rollback or forward-fix

- The migration is additive. Disable identity-aware customer merging and recovery lookups if the application change must be rolled back, leaving the table in place.
- Preserve recorded identity hashes and use a forward-fix for any incorrect recovery pointer; do not delete identity recovery history as part of an application rollback.
