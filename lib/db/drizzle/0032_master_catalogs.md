# 0032 — Standard catalogs: vehicles, wash models, devices, machines, protocols

## Preconditions

- Migration 0031 is applied; `vehicle_types`, `vehicle_type_profiles`, `platform_wash_models`, `wash_models`, `wash_model_vehicle_types` and `devices` exist.
- None of the new tables exists yet.

## Postconditions

- New tables: `communication_protocols`, `equipment_categories`, `equipment_manufacturers`, `device_types`, `device_models`, `machine_types`, `machine_models`, `vehicle_brands`, `vehicle_models`, `vehicle_classification_mappings`. Manufacturers, models and brands start empty.
- `vehicle_types` keeps MOTORCYCLE and CAR, gains OTHER, and each type carries a standard code (2W, 4W, OTHER) beside its own code.
- Vehicle profiles for light trucks, heavy trucks and buses move from CAR to OTHER. Nothing else about them changes, and no order, price or vehicle row is rewritten.
- `platform_wash_models.operation_mode` is filled from the same words the application matched until now, so existing stations keep behaving as before.
- The ten standard wash models exist as drafts. Their `wash_models` rows are suspended, so no station or partner can choose them before an administrator approves them.
- No column is added to a table whose full rows the launch approval fingerprint reads, so approved stations stay approved.

## Dropped constraints

- `vehicle_types_code_check` allowed only MOTORCYCLE and CAR. It is replaced in the same transaction by a format check with the same name; both existing codes stay valid.
- `vehicle_type_profiles_class_mapping_check` forced every truck and bus onto CAR, which the catalog no longer wants. The API now checks that the vehicle type exists and matches the price group, and the foreign key to `vehicle_types` stays.

## Lock and timeout expectations

- `ALTER TABLE` on `vehicle_types`, `vehicle_type_profiles`, `platform_wash_models` and `devices` takes a short ACCESS EXCLUSIVE lock on small tables. Constant defaults do not rewrite them. Expected under one second; a 5 second lock timeout is ample.

## Estimated rows

- About 60 rows inserted; `platform_wash_models`, `vehicle_types` and truck or bus profiles updated (tens of rows).

## Backup and restore rehearsal

- Rehearsed by installing 0000–0032 on an empty PostgreSQL 16 database and by applying 0032 alone on a database already at 0031.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new tables and columns. Its vehicle page can only show MOTORCYCLE and CAR, so after rolling the application back, truck and bus profiles must be moved back to CAR: `UPDATE vehicle_type_profiles SET wash_type_code = 'CAR' WHERE wash_type_code = 'OTHER'`.
- Otherwise fix problems with a later migration.
