# 0035 — Service prices by vehicle type, price policies and service bays

## Preconditions

- Migration 0034 is applied.

## Postconditions

- `service_price_records.vehicle_prices` exists and is empty: every existing price still covers all vehicle types.
- New empty tables `service_price_policies` and `station_service_bays`. Without rows nothing is restricted.
- `location_service_assignments.sales_channels` and `wash_services.sales_channels` hold all three channels, which is today's behaviour.

## Dropped constraints

- None.

## Lock and timeout expectations

- Short ACCESS EXCLUSIVE locks on `service_price_records`, `location_service_assignments` and `wash_services`. The added columns have constant defaults, so no table is rewritten. Expected under one second.

## Estimated rows

- None inserted or changed.

## Backup and restore rehearsal

- Rehearsed with `verify:migrations` on PostgreSQL 16: fresh install, adoption, backup and restore.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new columns and tables. It would sell every vehicle type at the general price, so prefer a forward fix once prices by vehicle type exist.
