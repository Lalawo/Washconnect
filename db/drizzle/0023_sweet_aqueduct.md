# 0023 — Partner Master and Site Setup Center

## Preconditions

- Migration `0022_tricky_cobalt_man` is recorded and the development schema matches its snapshot.
- The `partners`, `locations`, `location_wash_models`, and `app_users` tables exist.
- The new partner fields are additive, default to empty or draft, and do not rewrite existing partner records.

## Postconditions

- Partner profiles can store legal registration, representative, website, and limited settlement details; only the last four account digits are stored.
- A site setup progress row can be persisted for each site.
- Versioned configuration templates and their application history can be stored without customer, vehicle, order, payment, ANPR, credential, or physical hardware identifiers.
- Existing partner, location, and transactional rows are unchanged.

## Lock and timeout expectations

- PostgreSQL creates three new tables and briefly updates the `partners` table catalog while adding nullable-safe defaulted columns and checks.
- No table rewrite, row deletion, or external service call is expected.

## Estimated rows

- Three new tables; zero existing rows are updated or removed.
- New progress, template, and application rows are created only through the corresponding application workflows.

## Backup and restore rehearsal

- Development-only migration, using Replit's development database.
- Verify partner counts and site counts are unchanged, inspect new partner defaults, and confirm the new tables and constraints before running API integration tests.

## Rollback or forward-fix

- Keep the additive fields and tables if the feature is disabled; older application routes can continue reading existing columns.
- Prefer a forward-fix if a check or foreign key needs adjustment. Do not delete partner/site records or template application history to reverse this release.
