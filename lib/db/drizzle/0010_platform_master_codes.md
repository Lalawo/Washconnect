# 0010 — Canonical platform master codes

## Preconditions

- The existing `partners`, `vehicles`, and `wash_models` tables are retained.
- Existing partner classifications are not inferable from the current schema. `partner_type_code` is added nullable; no partner is assigned a guessed type.
- Existing `vehicles.vehicle_type` values are preserved as written. The additive canonical field is backfilled only for known aliases: motorcycle/scooter/big_bike → `MOTORCYCLE`; car → `CAR`.
- Existing `wash_models` rows and their location assignments are not renamed, suspended, merged, or deleted. They remain unclassified until an administrator maps them to a canonical platform model.

## Postconditions

- `partner_types` contains the fixed codes `COMPANY_OWNED`, `FRANCHISE`, and `MANAGED_OPERATOR`.
- `vehicle_types` contains the fixed codes `MOTORCYCLE` and `CAR`.
- `platform_wash_models` contains the fixed codes `SELF_WASH` and `AUTOMATIC_WASH`.
- Partner, vehicle, and existing wash-model records can reference their authorized master through nullable, indexed foreign-key columns. Invalid non-null codes are rejected by foreign keys.
- Customer profiles, vehicles, visits, orders, payment/operation ledgers, packages, settlements, and audit history are not deleted or overwritten.

## Lock and timeout expectations

- The migration creates three small catalogs, adds nullable columns and foreign keys, and creates three indexes on existing master tables.
- The only data update is a set-based backfill of the new vehicle classification column for recognizable legacy values. The raw `vehicle_type` field is unchanged.
- Table/index operations should complete quickly at the current development scale. Review lock duration against production table size during the Publish schema review.

## Estimated rows

- Development snapshot: 340 partners and 9 vehicles. Partner codes are intentionally left null pending classification; all 9 known vehicle values map to the canonical category without changing their legacy values.
- Six existing wash-model codes in the development snapshot do not match the fixed canonical codes and remain unchanged/unmapped.
- Production row counts may differ; no fixed row count is assumed by the SQL.

## Backup and restore rehearsal

- Run the isolated `@workspace/db` migration rehearsal against a disposable test database before merging.
- Verify fresh installation, baseline upgrade, the fixed catalog values, foreign-key rejection of invalid codes, and the existing fixture-row restore.
- Production schema application remains the user's reviewed Publish operation; do not run migration commands against production.

## Rollback or forward-fix

- The migration is additive and deliberately leaves legacy columns and rows in place.
- If a catalog label or recognized alias is wrong, correct it with a reviewed forward migration; do not remove the new catalogs or rewrite legacy values.
- If an existing record needs classification, review it and set its nullable master-code field explicitly. Do not infer partner type or merge/rename existing wash-model rows automatically.
