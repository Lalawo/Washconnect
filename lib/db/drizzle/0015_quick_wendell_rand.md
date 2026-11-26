# 0015 — site development master data

## Preconditions

- Schema version 0014 is applied.
- Existing location and proposal records may have no legal, property, capacity, or coordinate details; new fields use safe defaults or remain nullable.
- A proposal brand, when provided, must be active for its partner at submission and approval time.

## Postconditions

- Locations and site proposals store development model, legal identity, property tenure, site area, capacity, coordinates, and opening date.
- Proposals can reference a brand; brand ownership is validated by the application against active partner-brand assignments.
- New records require an active standardized Wash Model, while historical records remain unchanged.
- Coordinates are either both absent or within latitude/longitude bounds; site-area and capacity values cannot be negative.
- No records are backfilled with guessed legal, location, or operating details.

## Lock and timeout expectations

- Adds nullable or defaulted columns, one foreign key, and check constraints on `locations` and `franchise_location_proposals`.
- PostgreSQL uses metadata locks for these additive operations; there is no table rewrite or bulk update. Apply using the project's migration runner and its configured timeouts.

## Estimated rows

- Zero rows are rewritten by a data backfill; existing row counts remain unchanged.
- No separate row-count estimate was queried because this migration performs no row-by-row data updates.

## Backup and restore rehearsal

- No backup/restore rehearsal was performed for this development change.
- Production backup, restore, and migration approval remain separate gates before publishing.

## Rollback or forward-fix

- Prefer a forward-fix; the added columns and constraints are additive and can remain if the application change is disabled.
- Do not drop the new columns, foreign key, or constraints in the same release.
