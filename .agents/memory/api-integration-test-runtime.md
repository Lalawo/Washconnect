---
name: API integration test runtime
description: Runtime constraint for executing API integration tests in this pnpm workspace.
---

Integration tests import workspace packages whose exports point directly to TypeScript source. Node's built-in TypeScript stripping does not resolve some directory imports in that source.

**Why:** Direct Node execution failed on a workspace source directory import, while bundling the test as CommonJS resolved it and kept package dependencies resolvable from the API artifact.

**How to apply:** When executing these TypeScript integration tests, bundle workspace imports first, keep package dependencies resolvable from the API artifact, and run with test concurrency set to 1 because the tests share database fixtures. Do not rely on Node's native type stripping alone.
