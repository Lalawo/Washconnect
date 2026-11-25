---
name: API integration test runtime
description: Runtime constraint for executing API integration tests in this pnpm workspace.
---

Integration tests import workspace packages whose exports point directly to TypeScript source. Node's built-in TypeScript stripping does not resolve some directory imports in that source. A reliable one-off runner bundles the test as CommonJS with esbuild; bundle `pg` as well because it is a database-workspace dependency and is not resolvable from the API test directory.

**Why:** Direct Node execution failed on a workspace source directory import, and externalizing `pg` from an API test bundle failed package resolution. CommonJS bundling resolves workspace TypeScript and keeps bundled database code available to the test.

**How to apply:** When executing these TypeScript integration tests, bundle the workspace source to CommonJS first and bundle `pg`; keep API-local dependencies external only when they resolve from the output's package directory. Do not rely on Node's native type stripping alone.
