---
name: Drizzle migration output
description: Drizzle Kit migration directory behavior in this pnpm workspace.
---

Set Drizzle Kit's `out` directory to the package-relative `./drizzle` path. An absolute path was prefixed as though it were relative when the CLI loaded the config, so `drizzle-kit check` looked for a malformed path.

**Why:** The CLI's migration check failed even though generation had written the baseline and snapshot successfully.

**How to apply:** When changing migration output configuration, run both `drizzle-kit generate` and `drizzle-kit check` from the `lib/db` package context.
