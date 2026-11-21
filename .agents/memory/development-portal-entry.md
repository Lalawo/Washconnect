---
name: Development portal entry
description: The expected sign-in behavior for portal previews while developing this app.
---

In development, users should enter a portal with one click and without a username or password.

**Why:** the user requested direct portal access during development.

**How to apply:** provide a development-only portal role switch and keep production authentication enabled; development headers or session flags must not grant access in production.
