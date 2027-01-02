# 0011 — Archive merged customer and vehicle records

## Preconditions

- Migration `0010_platform_master_codes` is applied.
- Existing customer, vehicle, service, package, visit, and audit rows are retained. The new merge-reference fields begin empty; no records are classified or merged during migration.
- Before applying this migration, verify both `users` and `vehicles` are at the schema version recorded by the migration journal.

## Postconditions

- Customer and vehicle records can point to the surviving record and record when the merge occurred.
- Self-merges are rejected by check constraints; the survivor foreign key prevents deleting a referenced record.
- The migration does not edit account identifiers, service history, vehicle history, balances, or ANPR events.

## Lock and timeout expectations

- Adds two nullable timestamp columns, two nullable integer columns, two self-referencing foreign keys, and two check constraints.
- No backfill or row rewrite is requested. Expect brief metadata locks while altering the two master tables; review lock duration against production table size before applying.

## Estimated rows

- Zero existing rows are updated. The two new reference columns remain null until an administrator confirms a merge.

## Backup and restore rehearsal

- Run the isolated migration rehearsal against a disposable test database before merging.
- Verify fresh installation, baseline upgrade, self-merge rejection, and rejection of deleting a referenced survivor.
- Production backup, restore, and migration approval remain separate operational gates.

## Rollback or forward-fix

- This migration is additive. Disable the merge UI and API to stop new writes while retaining compatibility with the added nullable fields.
- Do not drop merge references after any record has been archived. Use a reviewed forward-fix or compensating merge operation instead.
