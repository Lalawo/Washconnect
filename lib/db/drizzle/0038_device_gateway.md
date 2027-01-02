# 0038 — Station gateway

## Preconditions

- Migration 0037 is applied.

## Postconditions

- `devices.gateway_device_id` and `devices.live_state` are null and `devices.simulated` is false for every existing device.
- Communication protocol `WC_MCU` exists.

## Dropped constraints

- None.

## Lock and timeout expectations

- Short ACCESS EXCLUSIVE lock on `devices`. The columns are nullable or have a constant default, so the table is not rewritten.

## Estimated rows

- One row added to `communication_protocols`.

## Backup and restore rehearsal

- Rehearsed with `verify:migrations` on PostgreSQL 16: fresh install, adoption, backup and restore.
- Take the provider backup before the production deploy; production approval is a separate gate.

## Rollback or forward-fix

- The previous application version ignores the new columns and keeps working.
