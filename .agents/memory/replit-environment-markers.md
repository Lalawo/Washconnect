---
name: Replit environment markers
description: Which environment markers reliably distinguish the editor from a published deployment.
---

Do not use `REPLIT_ENVIRONMENT=production` by itself as a production safety gate. The workspace editor can expose that value while its app and database are still in development.

**Why:** A post-merge guard rejected a development-only migration script even though the process was not deployed and its `DATABASE_URL` pointed to the Replit development database.

**How to apply:** For local tooling, check `NODE_ENV` and `REPLIT_DEPLOYMENT` rather than `REPLIT_ENVIRONMENT` alone, and still verify the actual database target before migrations.
