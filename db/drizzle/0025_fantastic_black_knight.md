# 0025 — Site development master profile and configurable bay types

## Preconditions

- Migration `0024_mysterious_shooting_star` is recorded and the schema matches its snapshot.
- Existing bay type values remain valid strings; the migration does not rewrite bay or model records.
- Development database access is available before applying the migration.

## Postconditions

- Each location stores an extensible development profile with safe defaults for older site records.
- Site forms can persist English name, site type/category, timezone, staffing estimate, additional contacts, holiday hours, and management notes.
- Wash Model requirements and site bays can use new bounded bay type codes without application code changes.
- No customer, vehicle, order, payment, site, partner, or operational rows are deleted or rewritten.

## Approved constraint changes

- `location_bays_type_check` — remove the fixed five-value bay-type allowlist; the API continues validating bounded non-empty codes.
- `wash_model_bay_requirements_type_check` — remove the same fixed allowlist from Wash Model requirements so custom site bay types can be configured.

## Lock and timeout expectations

- PostgreSQL briefly locks `locations`, `location_bays`, and `wash_model_bay_requirements` while adding one JSONB column and dropping two check constraints.
- Adding the column with a constant default should not require a full table rewrite on supported PostgreSQL versions.

## Estimated rows

- One JSONB column is added to each existing location with a default profile.
- No other tables or rows are inserted, updated, or removed.

## Backup and restore rehearsal

- Apply to a development database first and confirm location counts remain unchanged.
- Verify an existing site reads with default profile values, then create/update a profile with contacts and holiday schedule.
- Confirm built-in and custom bay type codes can be saved in both Wash Model requirements and site bay configuration.
- Production schema changes remain a separate publish/migration gate.

## Rollback or forward-fix

- If the UI is disabled, keep the profile column; older site records retain their existing master fields.
- The two removed allowlists cannot safely be restored after custom bay codes are stored; use a forward validation rule instead of rewriting site configuration.
- Preserve existing location and bay records during any correction.
