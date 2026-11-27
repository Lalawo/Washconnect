---
name: App Storage client compatibility
description: Compatibility constraint for the Replit sidecar object-storage template and Google SDKs.
---

Keep the template's sidecar credential setup intact. The tested compatible SDK majors are `@google-cloud/storage` 7 and `google-auth-library` 9; do not upgrade their majors independently without a live private-object upload/read/copy test.

**Why:** Storage 9 with google-auth-library 11 signed uploads successfully, but metadata reads failed with “Unable to detect a Project Id” because the sidecar template deliberately uses an empty project ID. The compatible majors completed a real upload, private copy, read and cleanup.

**How to apply:** On SDK upgrades, verify more than presigned PUT: include metadata access and immutable private copy. A successful upload alone does not establish that server-side document completion works.
