---
name: OpenAPI date query strings
description: Orval generation behavior for date-only query parameters in this workspace
---

For date-only query parameters, define the OpenAPI value as a string with a `YYYY-MM-DD` pattern rather than `format: date`. In this workspace, `format: date` generated a `z.date()` validator, but Express query values arrive as strings, so valid requests would be rejected.

**Why:** The query parser does not convert URL strings to JavaScript `Date` objects before applying generated Zod schemas.

**How to apply:** Validate the date string shape in generated schema, then validate calendar correctness and convert it to the intended timezone boundaries in the route.
