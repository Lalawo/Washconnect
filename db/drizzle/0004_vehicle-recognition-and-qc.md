# 0004 — Add location-scoped recognition and visit workflow records

## Preconditions

- Schema version `0003_location-status-and-address-checks` must be applied.
- The `locations.legacy_branch_id` link is the only allowed bridge for backfilling a visit's location. Before applying, check for multiple locations per legacy branch and count visits that can be mapped; do not guess a location for unmatched branches.
- The migration only fills `wash_visits.location_id` when an exact legacy branch mapping exists. Existing visits without a mapping remain on the legacy branch path.

## Postconditions

- `wash_visits.location_id` is populated only from its exact linked location; new workflow records require a matching `(visit_id, location_id)` pair.
- Existing mapped visits receive a baseline status-history row. New recognition, QC, rework, handover, exit, and status records retain location, actor, timestamp, and relevant reason.
- External ANPR events are unique by location, source, and external event ID. Recognition results and manual review decisions are separate immutable records.
- The `operations.exit_override` permission exists and is initially granted only to the built-in platform Super Admin role.
- Verify there are no location/visit or event/result/review orphans and that status history has one baseline per mapped pre-existing visit.

## Lock and timeout expectations

- Adding nullable visit columns and the permission seed take short metadata/write locks.
- The location backfill and baseline history insert scan `wash_visits`; they update only rows with an exact location link and do not delete or rewrite visit/order data. Row count must be checked immediately before any production rollout.
- New-table indexes are built on empty tables. The composite visit/location uniqueness index scans the existing `wash_visits` table; production rollout requires a fresh estimate and the configured migration statement/lock timeouts.
- The migration is a single versioned unit. It is not safe to rerun manually after partial application; use the migration runner's recorded version or a reviewed forward-fix.

## Estimated rows

- Development inspection on 2026-11-22 found 1 existing visit, 0 visits with a linked location, and 0 statuses outside the supported workflow. The current development migration therefore backfills 0 visits and creates 0 baseline rows.
- Recompute those counts against the target environment before any production change. Production estimates and approval are separate.

## Backup and restore rehearsal

- Rehearse through `pnpm --filter @workspace/db run verify:migrations` on a disposable non-production database, including fresh install, adoption of the existing baseline, this upgrade, drift detection, backup restore, and post-restore schema checks.
- No production backup, restore, or migration is authorized by this file.

## Rollback or forward-fix

- The migration is additive. To disable the new workflow, revert the application routes/UI while retaining the new tables and nullable columns.
- Correct data using a reviewed forward-fix or compensating migration. Do not drop workflow records or remove/rewrite the legacy visit IDs.
