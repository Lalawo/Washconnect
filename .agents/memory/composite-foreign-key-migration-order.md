---
name: Composite foreign key migration order
description: Migration ordering when a composite foreign key references a unique index.
---

Create the referenced composite unique index before applying a composite foreign key that targets those columns. Schema diff output may place indexes after constraints, which fails on a fresh database even if the final schema would be valid.

**Why:** PostgreSQL requires a matching unique key to exist when the foreign key is added; migration statements execute in order.

**How to apply:** When reviewing generated SQL, check every composite `REFERENCES (a, b)` target has a primary key, unique constraint, or unique index earlier in the same migration.
