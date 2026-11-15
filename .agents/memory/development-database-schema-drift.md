---
name: Development database schema drift
description: A development database may not include columns present in the current service schema.
---

The configured development database's `wash_services` table did not include `pricing_rules` even though the current source schema defines it.

**Why:** Order-confirmation tests query service pricing rules; changing a database schema during a test-only task would mutate shared development state.

**How to apply:** Before adding API tests that confirm orders against this database, check whether its schema matches the source. Use isolated fixtures or apply an explicitly requested migration rather than silently changing the database.
