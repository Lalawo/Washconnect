# 0017 — Normalize Wash Model configuration

## Preconditions

- Requires schema version `0016_loving_whistler`.
- Before applying, verify both platform model rows exist (`SELF_WASH`, `AUTOMATIC_WASH`) and the vehicle master contains `MOTORCYCLE` and `CAR`.
- The legacy model backfill maps `DEMO-WM-DETAILING`, `DEMO-WM-HAND`, and `DEMO-WM-SELF` to `SELF_WASH`; `DEMO-WM-ROLLOVER` and `DEMO-WM-TOUCHLESS` to `AUTOMATIC_WASH`. Verify no location has more than one mapped variant of the same platform type for the same effective date before applying.
- The development snapshot contained 1,701 locations, 1,700 legacy location-model assignments, six legacy model rows, and no service catalog rows. Existing assignment IDs and site counts are retained.

## Postconditions

- Exactly the two fixed platform model codes remain the source of truth; their normalized vehicle, equipment, bay, pricing, workflow, and QC definitions are available.
- Known legacy model variants and their existing location assignments retain their IDs and are classified with a platform model code. Unmapped legacy rows remain intact and nullable.
- Existing location-model rows retain their prior operational status and are marked grandfathered `active`; partner permissions are not granted automatically.
- The proposal-model, site assignment vehicle, bay compatibility, and history tables are additive and start empty.
- Verify there are no duplicate `(location_id, platform_model_code, effective_from)` assignments, orphaned model references, or missing canonical model rows.

## Lock and timeout expectations

- DDL adds tables, nullable/defaulted columns, foreign keys, checks, and indexes. Index creation touches `location_wash_models`; expect a brief write lock during migration.
- Backfills affect at most the existing legacy model rows and their current location assignments. They run as set-based updates and are not batched.
- Run in development first and monitor the migration transaction; do not run alongside bulk site imports.

## Estimated rows

- At the observed development size: six legacy wash models, up to 1,700 current model assignments, and fewer than 30 rows across default model capability/equipment/bay/pricing/workflow/QC definitions. Customer, payment, partner, and site master records are not inserted or deleted.

## Backup and restore rehearsal

- Not yet rehearsed. This is an additive migration and must be applied to development first; production backup, restore, and migration approval are separate operational gates.

## Rollback or forward-fix

- Do not drop the new tables or clear the backfilled classifications during rollback; existing site assignments depend on the legacy records.
- Disable the new configuration and permission endpoints if needed. Correct seed text or classifications through a reviewed forward-fix migration while retaining all assignment IDs and audit history.
