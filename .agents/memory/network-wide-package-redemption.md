---
name: Network-wide package redemption
description: Product rule for packages that customers may use at multiple wash stations.
---

Package entitlements belong to the customer or vehicle, not the station where the package was purchased. Redemption is allowed only at sites, for vehicles, services, and wash models explicitly included by the package rules. The system must reserve a benefit during order confirmation, commit the redemption only after service completion, release it on cancellation, and attribute the completed service to the location and partner that performed it.

**Why:** the user expects customers to buy a package once and use it at different eligible car-wash stations across regions.

**How to apply:** validate eligibility centrally on the server, use an idempotent shared entitlement ledger to prevent duplicate use, and keep package sales separate from partner settlement for redeemed services.
