# 0037 — Promotions, order discounts and cancellation

## Preconditions

- Migration 0036 is applied.

## Postconditions

- New empty tables `promotions`, `promotion_vouchers` and `promotion_redemptions`.
- Every existing order has `discount_amount` 0 and no cancellation data, so its total keeps its meaning.

## Dropped constraints

- None.

## Lock and timeout expectations

- Short ACCESS EXCLUSIVE locks on `wash_orders`: constant defaults, so no table is rewritten. The new check scans the table once and the new index on `created_at` blocks writes while it is built; run outside peak hours if the table is large.

## Estimated rows

- None inserted or changed.

## Backup and restore rehearsal

- Rehearsed with `verify:migrations` on PostgreSQL 16: fresh install, adoption, backup and restore.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new columns and tables and keeps working.
