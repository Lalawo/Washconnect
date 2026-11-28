# 0021 — Vehicle type profiles

## Preconditions
- Requires the existing `vehicle_types` compatibility master and `platform_wash_models` catalogue; the new profile maps detailed body styles to the existing motorcycle/car compatibility codes.
- Apply only to an explicitly approved development target through the migration runner. Do not apply to production as part of this change.

## Postconditions
- Adds an empty detailed vehicle-type master for body style, seating, dimensions, payload, permitted wash models, inspection requirements, effective dates and active/suspended status.
- Enforces class-to-compatibility mapping, valid dimensions and seat ranges, allowed wash-model codes, unique type codes and valid effective-date ranges.
- No existing customer, vehicle, wash-model or site records are changed or deleted.

## Lock and timeout expectations
- Creates one table, indexes, checks and a foreign key. No backfill or rewrite of existing rows; expected locks are limited to catalogue creation and foreign-key validation.
- Retry through the migration runner after a lock timeout rather than splitting the migration statements.

## Estimated rows
- Zero initial rows. Vehicle type profiles are entered through the Super Admin master-data screen.

## Backup and restore rehearsal
- Not rehearsed. This additive development migration does not modify existing records; use the development checkpoint recovery flow if recovery is needed. Production backup and publish are separate gates.

## Rollback or forward-fix
- Prefer a forward-fix or temporarily disable the new menu and API route. Do not drop profiles after they have been assigned to customer or vehicle records in a future release.
