---
name: Node test runner paths
description: A workspace-specific Node 24 test discovery issue with paths emitted from pnpm package scripts.
---

Use absolute paths (for example, `$PWD/node_modules/.cache/tests/example.test.js`) when invoking Node 24's `--test` from a pnpm package script. Relative paths that exist under the package directory were reported as missing; absolute paths ran normally.

**Why:** This project compiles TypeScript test files into a package-local cache before passing them to Node's built-in test runner.

**How to apply:** When adding or changing package-level test scripts, build the absolute file paths after the script has entered the package directory and pass them explicitly to `node --test`.
