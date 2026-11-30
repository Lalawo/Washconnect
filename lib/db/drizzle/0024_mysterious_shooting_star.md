# 0024 — Dynamic Wash Model governance and configuration

## Preconditions

- Migration `0023_sweet_aqueduct` is recorded and the schema matches its snapshot.
- Existing Wash Model codes are uppercase identifiers and existing lifecycle values are `active` or `suspended`.
- Existing vehicle-profile Wash Model codes are the legacy two-model values; no data rows are deleted or rewritten by this migration.

## Postconditions

- Wash Model codes accept validated dynamic identifiers, and lifecycle states include draft, active, inactive, retired, and suspended.
- Vehicle profiles can reference dynamically approved Wash Model codes instead of only the original two examples.
- Governance metadata and version snapshots can be stored for each platform Wash Model.
- Existing Wash Model records receive safe defaults for the new master fields; the defaults preserve their current active state and mark them approved.
- No customer, vehicle, order, payment, site, partner, or operational history rows are deleted.

## Approved constraint changes

- `platform_wash_models_code_check` — replace the two-code allowlist with a bounded uppercase identifier pattern so new Wash Model masters can be created safely.
- `platform_wash_models_status_check` — expand the lifecycle values without changing any existing record.
- `vehicle_type_profiles_wash_models_check` — remove the hardcoded two-code allowlist; API validation and dynamic master lookups remain the source of supported values.

## Lock and timeout expectations

- PostgreSQL briefly locks the Wash Model and vehicle-profile tables while replacing three check constraints and adding metadata columns.
- One governance table, indexes, and foreign keys are created. No full-table rewrite is expected from these nullable-safe/defaulted additions.

## Estimated rows

- One new version table and its indexes.
- Existing Wash Model and vehicle-profile row counts are unchanged; no backfill writes are required for version snapshots.

## Backup and restore rehearsal

- Run against the development database first and confirm the existing model and vehicle-profile counts are unchanged.
- Verify the new governance table, model metadata columns, revised checks, and normal API reads before testing dynamic model creation.
- Production approval remains a separate publish/migration gate.

## Rollback or forward-fix

- Keep the additive metadata and version table if the UI is disabled; older reads can continue using the existing model fields.
- The removed two-model vehicle-profile restriction cannot be restored safely after new model codes are used; use a forward-fix validation rule instead of deleting or rewriting those profiles.
- If a new Wash Model cannot be used, mark it inactive or retired. Do not remove referenced model masters or historical versions.
