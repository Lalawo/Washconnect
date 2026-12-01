---
name: Clean workspace builds
description: A clean container needs workspace declaration outputs generated before artifact type-checking.
---

Before type-checking the full monorepo in a clean container, force-build TypeScript project references so dependent packages have current declaration files. Otherwise artifact checks can fail with TS6305 even though the same root build passes in an already-used workspace.

**Why:** The workspace can retain generated library declarations between editor builds; a clean Railway/Docker build starts without those outputs.

**How to apply:** In external-host Docker build stages, run `tsc --build --force` after installing dependencies and before the root build/typecheck.
