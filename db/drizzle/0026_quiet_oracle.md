# 0026 — Versioned administrative geography and network territories

## Preconditions

- Migration 0025 follows migration 0024 and must be applied first.
- This migration creates new tables only; it does not copy, delete, or rewrite legacy province, district, ward, partner, site, customer, vehicle, order, or payment rows.

## Postconditions

- Administrative versions, versioned provinces and wards, internal territories, territory assignments, partner coverage, historical site addresses, territory history, and province snapshots have separate tables.
- Existing partners, application users, locations, and legacy provinces remain the canonical shared entities and are referenced rather than duplicated.
- Composite foreign keys prevent a ward from being linked to a different province or administrative version.

## Lock and timeout expectations

- Creates additive tables, constraints, and indexes. It does not take rewrite locks on existing business tables.

## Estimated rows

- Zero existing business rows are changed. The migration creates ten empty tables.

## Backup and restore rehearsal

- Apply in Development and verify table/constraint presence before loading any official administrative data.
- Imported geography must identify its official source and effective date. Do not fabricate names, codes, or map boundaries.

## Rollback or forward-fix

- Keep the additive tables if the UI is disabled. Correct future schema issues with a forward migration; do not drop historical geography or coverage records.
