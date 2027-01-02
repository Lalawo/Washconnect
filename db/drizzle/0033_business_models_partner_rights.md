# 0033 — Business models and partner rights

## Preconditions

- Migration 0032 is applied; `partner_types` holds COMPANY_OWNED, FRANCHISE and MANAGED_OPERATOR.

## Postconditions

- New tables: `business_models` (BM01 to BM03, one per partner type) and `partner_service_authorizations`.
- `organizations` gains a business model and a legal profile. The model is filled only where every partner of the organization already has the same type.
- Every service that a partner's station sells today is authorized for that partner, and every wash model in use has a partner permission unless a permission record (also an inactive one) already exists. No station setting changes.
- No column is added to a table that the launch approval fingerprint reads, so approved stations stay approved.

## Dropped constraints

- `franchise_contracts_type_check` is replaced in the same transaction by a check with the same name that also accepts `partnership`. Every existing value stays valid.

## Lock and timeout expectations

- `ALTER TABLE` on `organizations` and `franchise_contracts` takes a short ACCESS EXCLUSIVE lock on small tables. Expected under one second; a 5 second lock timeout is ample.

## Estimated rows

- Three business models; about one authorization per partner and service sold, one permission per partner and wash model used (hundreds at most).

## Backup and restore rehearsal

- Rehearsed by installing 0000–0033 on an empty PostgreSQL 16 database and by applying 0033 alone on a database already at 0032.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new tables and columns. It cannot read a contract of type `partnership`; change those to `franchise` before rolling the application back.
- Otherwise fix problems with a later migration.
