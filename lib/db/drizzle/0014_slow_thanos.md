# 0014 — site proposal wash model and map details

## Preconditions

- Schema version 0013 is applied.
- The migration is additive and does not require reference data to be present.
- `wash_model_id` remains nullable for historical proposals that predate model selection. New proposal creation requires an active, standardized model in the API.

## Postconditions

- Locations and proposals can store Google Maps URLs and site contact details.
- Proposals can reference a wash model; existing rows are left unclassified rather than assigned an invented model.
- New approvals create the location and its initial effective wash-model assignment in one transaction.
- Existing proposals without a wash model or a valid Google Maps URL must be updated before resubmission or approval.

## Lock and timeout expectations

- Adds columns and one index to `locations` and `franchise_location_proposals`; PostgreSQL takes brief metadata locks.
- No table rewrite or backfill is performed. Use the normal migration statement and lock timeouts configured by the migration runner.

## Estimated rows

- No existing rows are updated. Four columns are added to each target table; one nullable foreign key and one index are added to proposals.

## Backup and restore rehearsal

- No backup/restore rehearsal was performed for this development change. Production backup and restore verification remain required operational gates before deployment.

## Rollback or forward-fix

- Prefer a forward-fix. The additive columns can remain if the application change is disabled.
- Do not drop the new columns or foreign key in the same release; preserve existing data and compatibility.
