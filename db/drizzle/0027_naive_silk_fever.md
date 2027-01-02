# 0027 — Geography version and ward integrity constraints

## Preconditions

- Migration 0026 created the new geography and territory tables.
- All affected tables were introduced empty, so count and metric type changes cannot convert existing business records.

## Postconditions

- Only one administrative version can be active.
- The composite ward/province key required by site-address validation is enforced.
- Snapshot metric counts use integer storage; monetary values remain decimal amounts.

## Lock and timeout expectations

- Adds indexes to newly created, empty tables.

## Estimated rows

- No existing production or development business rows are updated. Snapshot tables are new and empty.

## Backup and restore rehearsal

- Apply in Development, confirm one-active-version uniqueness and the composite ward/province foreign key, then run module tests.

## Rollback or forward-fix

- Keep the additive schema and use a forward migration to adjust constraints if future source requirements change.
