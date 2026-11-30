---
name: Site configuration templates
description: Safety boundary for copying wash-site configuration between locations.
---

Configuration templates may copy only active, reusable operational settings. Effective dates must be rebased for the destination site. Never copy customers, vehicles, visits/orders, payments, ANPR events, provider credentials, physical serial numbers, or device bindings.

**Why:** A template should accelerate site setup without duplicating private business history or binding a new site to another site's physical hardware.

**How to apply:** When adding template sections, whitelist reusable configuration fields and require a preview plus explicit confirmation before applying them.
