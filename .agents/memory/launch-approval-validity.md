---
name: Launch approval validity
description: Why opening approval is configuration-bound and retained as immutable audit decisions
---

Opening approval applies to the configuration that was reviewed. A later material configuration change requires resubmission; an ACTIVE status alone is not permission to accept new work.

**Why:** The launch safeguard must prevent a partner from obtaining approval for one setup and then operating a different, unreviewed setup.

**How to apply:** Keep launch checks shared between review, activation and operational entry points. Keep completion and exit paths available for work already in progress.

The reviewed configuration includes the full master profile, especially legal entity, registration, premises/lease and geographic details. Pricing dependencies are only the winning effective prices of services the site actually offers.

**Why:** Omitting legal/premises fields permits unreviewed changes to remain approved; hashing unrelated platform prices can stop otherwise unchanged sites across the network.

**How to apply:** Exclude lifecycle status and bookkeeping timestamps from the profile comparison. Resolve site-over-partner-over-platform pricing before comparison; do not include unrelated or overridden records.

Launch submissions and decisions are append-only audit events rather than mutable checklist status. Preserve the complete event history when extending this workflow.

**Why:** Checklist completion is partner-editable and cannot serve as the final Super Admin signature. Reusing the established audit store retains actor, time and reasons without requiring an independent approval database.

**How to apply:** Do not infer final approval from a checked “final readiness” item or overwrite earlier decisions. New configuration areas that affect opening readiness should participate in the reviewed-configuration comparison.
