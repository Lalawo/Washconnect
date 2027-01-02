# 0006 — Payment configuration by scope

## Preconditions

- The prior schema is version 0005.
- The migration adds only payment catalog and assignment tables; it does not modify orders, receipts, refunds, allocations, or the payment ledger.
- Existing payment-method records are not rewritten. Built-in catalog rows are inserted by stable method code and skipped if already present.

## Postconditions

- Platform payment methods and providers can be managed independently of payment transactions.
- A partner can receive only a platform method assignment; a location assignment references a method and is checked by the API against its partner's grant.
- Provider-to-method mappings, partner assignments, and location assignments have unique scope/method pairs and foreign keys.
- No raw credential or token is stored; the provider table can hold only a secret reference name.
- The eight built-in payment method codes exist once each after migration.

## Lock and timeout expectations

- Creates five new tables and indexes. Existing business tables are read only.
- The only data write is eight idempotent inserts into the new, empty catalog table.
- DDL takes locks on the newly created tables only; no batch backfill or long-running update is required.

## Estimated rows

- Up to eight initial payment methods are inserted.
- Provider and scope assignment tables start empty.
- No existing order, receipt, refund, or ledger rows are scanned or changed.

## Backup and restore rehearsal

- This additive migration has not been applied to production and no production backup or restore was performed.
- Before a production publish, use the standard deployment backup/recovery gate and verify the new tables and seeded method count in a non-production database.

## Rollback or forward-fix

- Prefer a forward-fix. The application can stop exposing payment configuration while retaining the additive tables.
- Do not remove tables after they contain assignments; preserve configuration records for review and recovery.
- Transaction records and their history are outside this migration and remain unchanged.
