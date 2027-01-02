# 0007 — Franchise applications and territory rights

## Preconditions

- The prior schema is version 0006.
- Partners and administrative geography already exist in the tenancy schema.
- Existing partner, location, payment, and financial records are not modified.

## Postconditions

- Franchise applications have independent applicant, review, and decision records linked optionally to existing partners.
- Contract terms, development rights, and committed location counts are stored separately from territory rights and payment transactions.
- Territory rows reference a partner, a contract, and a valid province/district/ward hierarchy.
- Review and configuration history is recorded in the existing audit log with actor and timestamp; application contact data and document reference values are not copied into audit snapshots.
- The migration creates no proposals, construction checklists, royalty rows, or payment transactions.

## Lock and timeout expectations

- Creates three new tables, indexes, foreign keys, and checks; existing business tables are read only.
- No existing records are scanned, rewritten, or backfilled.
- DDL locks apply only to the newly created tables.

## Estimated rows

- Application, contract, and territory tables start empty.
- No existing partner or station rows are changed.

## Backup and restore rehearsal

- This additive migration has not been applied to production and no production backup or restore was performed.
- Before publishing, use the standard database publish flow and verify the new tables in a non-production environment.

## Rollback or forward-fix

- Prefer a forward-fix and leave additive franchise records intact.
- Do not drop tables after applications, contracts, territories, or audit events have been recorded.
- No payment, royalty, site-development, or transaction data is part of this migration.
