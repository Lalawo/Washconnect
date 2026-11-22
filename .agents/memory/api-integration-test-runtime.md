---
name: API integration test runtime
description: Runtime constraint for executing API integration tests in this pnpm workspace.
---

Integration tests import workspace packages whose exports point directly to TypeScript source. Node's built-in TypeScript stripping does not resolve some directory imports in that source.

**Why:** Direct Node execution failed on a workspace source directory import, while bundling the test as CommonJS resolved it and kept package dependencies resolvable from the API artifact.

**How to apply:** When executing these TypeScript integration tests, use a runner that bundles workspace imports first or add a dedicated TypeScript test runner; do not rely on Node's native type stripping alone.
