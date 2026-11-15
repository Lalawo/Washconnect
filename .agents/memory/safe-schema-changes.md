---
name: Safe schema changes
description: Preserving existing database rows when applying schema changes.
---

When Drizzle asks to truncate a populated table to add a unique constraint, stop rather than accepting data loss. Prefer a non-destructive migration, a safe backfill followed by a constraint, or an application-level invariant when appropriate.

**Why:** A development push warned that adding a unique membership-card constraint could require truncating existing rows.

**How to apply:** Review the exact migration plan before applying schema changes to any populated table; never treat a tool's truncate prompt as routine.
