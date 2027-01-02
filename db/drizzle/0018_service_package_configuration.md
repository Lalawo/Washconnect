# 0018 — Add service and package configuration masters

## Preconditions

- Requires schema version `0017_jazzy_jack_power`.
- Before applying, confirm the canonical `SELF_WASH`, `AUTOMATIC_WASH`, `MOTORCYCLE`, and `CAR` master rows exist.
- Existing service/package IDs, customer entitlements, package ledger entries, sales, and order snapshots must remain unchanged.
- The migration does not depend on service or add-on seed rows; those are separate development data.

## Postconditions

- Service categories and detailed service masters can be maintained separately from location-level service assignments.
- Add-ons support explicit service, wash-model, and vehicle compatibility.
- Packages can store structured service/add-on items, package price history, and separate partner/site sales and redemption permissions.
- Existing package prices receive one initial history row only when no history exists. Existing package records and legacy benefit snapshots are not deleted or rewritten.
- Verify each existing package with a non-negative price has one initial history row, no duplicate item codes exist per package, all new foreign keys are valid, and assignment scopes reference the correct partner/site.

## Lock and timeout expectations

- DDL creates additive tables, constraints, and indexes; it does not alter existing service, package, entitlement, or ledger columns.
- The set-based price-history backfill reads all existing packages and inserts at most one history row per package. It is intentionally idempotent.
- Apply to development first and avoid running alongside package catalog imports or concurrent price edits.

## Estimated rows

- The price-history backfill affects at most the number of existing service packages (10 in the last observed development snapshot). The new master, package-item, and assignment tables start empty.

## Backup and restore rehearsal

- Not yet rehearsed. This is an additive development migration; a production backup, restore rehearsal, and separate deployment approval are required before any production use.

## Rollback or forward-fix

- Do not drop the new tables after data is entered; package items and assignments reference existing service and location records.
- Disable the new configuration endpoints and menu routes if necessary, then correct data through a forward-fix migration while retaining package IDs, price history, assignments, and customer entitlements.
