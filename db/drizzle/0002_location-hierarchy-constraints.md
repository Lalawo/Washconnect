# 0002 — Enforce location geography parent relationships

## Preconditions

- Migration `0001_geography-location-master` is applied and the database reports a clean tracked schema.
- The district, ward, and location district/ward fields were introduced empty; no district or ward rows are seeded from unverified sources.

## Postconditions

- A location's district must belong to its selected province, and its ward must belong to its selected district.
- District/province and ward/district composite reference indexes support those foreign keys.
- No location, district, ward, or legacy branch row is deleted or rewritten.

## Lock and timeout expectations

- Two unique indexes and two foreign keys are added to the new/nullable hierarchy columns.
- The development migration is bounded to new geography tables and nullable location fields; the migration runner takes its normal advisory lock.
- Index creation is expected to be immediate while the new hierarchy tables are empty.

## Estimated rows

- Zero existing rows need updating. The new unique indexes cover zero districts and wards; the two location reference columns remain null.

## Backup and restore rehearsal

- The disposable-database migration verification checks fresh install, clean re-run, drift detection, backup, restore, and fixture retention.
- Development application verification confirms the existing 34 provinces and 1,700 locations remain present.
- Production schema changes remain a separate approved Publish operation.

## Rollback or forward-fix

- Keep the constraints additive and compatible with nullable district/ward assignments.
- If validation reveals a bad source row in a future geography import, correct or stage that data before linking locations; do not remove existing primary keys or location records.
- Disable the new UI path if needed while retaining these compatible constraints.
