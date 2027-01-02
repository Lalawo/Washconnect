# 0034 — Station setup and generated resources

## Preconditions

- Migration 0033 is applied; the device, machine and wash model catalogs of 0032 exist.
- The application version that contains this migration reads the launch approval from a fixed list of columns, so the new column on `locations` does not change any approval.

## Postconditions

- New tables: `resource_profiles`, `resource_profile_items`, `resource_device_requirements`, `station_resource_change_requests`, `station_resource_generations`, `station_resource_generation_items`, `wash_machines`, `device_requirement_assignments`, `device_connection_profiles`, `device_connection_tests`, `resource_validation_records`.
- One station profile and one profile per selectable wash model exist. 2W-HAW, 4W-HW and 4W-DW stay drafts because the roadmap does not define them.
- `locations.operating_model` exists and is empty, `devices.device_type_code` exists. Station status accepts `setup`, `ready` and `closed`. No station changes status.

## Dropped constraints

- `locations_status_check` is replaced in the same transaction by a check with the same name and three more values.
- `location_status_histories_status_check` is replaced in the same transaction by a check with the same name and the same three more values.
- `site_development_tasks_type_check` is replaced in the same transaction by a check with the same name that also accepts `installation`.

## Lock and timeout expectations

- `ALTER TABLE` on `locations`, `location_status_histories`, `devices` and `site_development_tasks` takes a short ACCESS EXCLUSIVE lock and scans these small tables for the new checks. Expected under one second; a 5 second lock timeout is ample.

## Estimated rows

- About 60 seed rows. `devices.device_type_code` is filled for devices that already name a catalog model.

## Backup and restore rehearsal

- Rehearsed by installing 0000–0034 on an empty PostgreSQL 16 database and by applying 0034 alone on a database already at 0033.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version hashes whole rows of `locations`, so it would treat every launch approval as changed and stop sales. Do not roll the application back past this migration without first dropping `locations.operating_model`. Prefer a forward fix.
