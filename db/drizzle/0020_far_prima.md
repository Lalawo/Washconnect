# 0020 — Franchise fee schedules and charges

## Preconditions
- Requires schema version 0019 and existing partner, app-user, location, wash-visit and wash-order masters.
- Apply only to an explicitly labeled development/test target through the migration runner. Production changes remain a separate Replit publish operation.
- Existing completed wash orders are read as the royalty source; fee schedules and charges are not backfilled.

## Postconditions
- Adds one editable fee schedule per partner and an immutable, uniquely keyed charge snapshot per partner, charge type and exact period.
- Royalty snapshots use total service-order value for exited wash visits and preserve the rate/base used; annual site-fee snapshots preserve the configured annual amount and active-site count at generation time.
- Charges move only through draft, approved, paid-with-manual-reference or void states; no gateway, cash collection or external transfer is triggered.
- No existing rows are changed or deleted. Verify both new tables start empty, foreign-key references are valid, and the per-partner schedule uniqueness and per-period charge uniqueness hold.

## Lock and timeout expectations
- Creates two empty tables and indexes and adds foreign keys referencing existing masters. No existing rows are rewritten; expected locks are limited to catalog creation/FK validation.
- No backfill. The migration runner provides transaction and advisory-lock behavior; retry the migration after a lock timeout rather than splitting its statements.

## Estimated rows
- Zero initial rows in both new tables. Runtime schedules are limited to one per partner; generated charge history grows only as an administrator creates billing periods.

## Backup and restore rehearsal
- Not rehearsed. This additive development migration does not alter existing financial or service records; use existing development checkpoint recovery if needed. Production backup and publish are separate gates.

## Rollback or forward-fix
- Prefer a forward-fix and disable the new menu/routes if needed. Keep fee schedule and charge snapshots once used as financial history.
- Do not drop charge history or rewrite amounts already reviewed or recorded as paid.
