# Current schema alignment

**As-built review:** 2026-11-23  
**Scope:** Maps the implemented PostgreSQL/Drizzle model to the Car Wash Management Platform prompt. This document describes the repository schema, not a claim that all target business screens or integrations are complete.

The target architecture and planned domain fields remain in [`car-wash-management-platform-design.md`](../car-wash-management-platform-design.md). This page records the implemented model, the compatibility boundary, and the gaps that should guide later portal work.

## Canonical master codes

The platform now stores these Super Admin-controlled master catalogs:

| Catalog | Fixed codes |
|---|---|
| `platform_wash_models` | `SELF_WASH`, `AUTOMATIC_WASH` |
| `vehicle_types` | `MOTORCYCLE`, `CAR` |
| `partner_types` | `COMPANY_OWNED`, `FRANCHISE`, `MANAGED_OPERATOR` |

Each catalog code is a primary key and is also constrained to the approved values. `wash_models.platform_model_code`, `vehicles.canonical_vehicle_type_code`, and `partners.partner_type_code` reference the corresponding catalog with `ON DELETE RESTRICT` and lookup indexes.

These references are nullable during the compatibility period. The development database contains 340 existing partners whose type is not represented in the old schema, so the migration does not guess a classification. Existing wash-model codes are also left intact. The development database's nine vehicle rows had known aliases and were mapped in the new canonical field (`motorcycle`, `scooter`, and `big_bike` → `MOTORCYCLE`; `car` → `CAR`); the legacy `vehicle_type` values remain unchanged. Unknown future legacy values remain unclassified rather than being coerced.

The current write contracts still use legacy fields in several portal flows. Before making these references mandatory, the partner, vehicle, and location-configuration APIs and forms must be switched to read and write the canonical codes, and all remaining partner/wash-model rows must be reviewed. This task does not perform that cutover.

## ERD — implemented core relationships

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ PARTNERS : owns
  PARTNER_TYPES o|--o{ PARTNERS : classifies
  PARTNERS o|--o{ LOCATIONS : manages
  BRANDS o|--o{ LOCATIONS : brands
  PARTNERS ||--o{ PARTNER_BRANDS : uses
  BRANDS ||--o{ PARTNER_BRANDS : linked
  COUNTRIES ||--o{ PROVINCES : contains
  REGIONS ||--o{ PROVINCES : groups
  PROVINCES ||--o{ DISTRICTS : contains
  DISTRICTS ||--o{ WARDS : contains
  PROVINCES o|--o{ LOCATIONS : locates
  LOCATIONS ||--o{ LOCATION_WASH_MODELS : enables
  WASH_MODELS ||--o{ LOCATION_WASH_MODELS : selected
  PLATFORM_WASH_MODELS o|--o{ WASH_MODELS : classifies
  LOCATIONS ||--o{ LOCATION_ZONES : contains
  LOCATION_ZONES ||--o{ LOCATION_BAYS : contains
  VEHICLE_TYPES o|--o{ VEHICLES : canonical_type
  USERS ||--o{ VEHICLE_CUSTOMER_LINKS : relates
  VEHICLES ||--o{ VEHICLE_CUSTOMER_LINKS : relates
  VEHICLES ||--o{ VEHICLE_PLATE_HISTORY : records
  BRANCHES ||--o{ WASH_VISITS : legacy_branch
  LOCATIONS o|--o{ WASH_VISITS : canonical_location
  USERS o|--o{ WASH_VISITS : customer
  VEHICLES o|--o{ WASH_VISITS : vehicle
  WASH_VISITS ||--o{ WASH_VISIT_STATUS_HISTORIES : changes
  WASH_VISITS ||--o{ WASH_ORDERS : orders
  WASH_VISITS ||--o{ VISIT_QUALITY_CHECKS : quality
  WASH_VISITS ||--o| VISIT_HANDOVERS : handover
  SERVICE_CATALOG_ITEMS ||--o{ LOCATION_SERVICE_ASSIGNMENTS : assigned
  LOCATIONS ||--o{ LOCATION_SERVICE_ASSIGNMENTS : offers
  LOYALTY_PROGRAMS o|--o{ SERVICE_PACKAGES : groups
  SERVICE_PACKAGES ||--o{ CUSTOMER_PACKAGE_ENTITLEMENTS : issues
  CUSTOMER_PACKAGE_ENTITLEMENTS ||--o{ PACKAGE_LEDGER : records
  SERVICE_PACKAGES ||--o{ SERVICE_PACKAGE_BRANCHES : eligible_at
  BRANCHES ||--o{ SERVICE_PACKAGE_BRANCHES : allows
  COMMERCIAL_ORDERS ||--o{ COMMERCIAL_ORDER_LINES : contains
  COMMERCIAL_ORDERS ||--o{ PAYMENT_RECEIPTS : receives
  PAYMENT_RECEIPTS ||--o{ PAYMENT_ALLOCATIONS : allocates
  COMMERCIAL_ORDERS ||--o{ REFUND_REQUESTS : refunds
  PAYMENT_RECEIPTS o|--o{ REFUND_REQUESTS : source
  REFUND_REQUESTS o|--o{ PAYMENT_LEDGER : records
  COMMERCIAL_ORDERS ||--o{ PAYMENT_LEDGER : records
  BRANCHES ||--o{ OPERATION_SHIFTS : operates
  OPERATION_SHIFTS o|--o{ BRANCH_TRANSACTIONS : groups
  BRANCHES ||--o{ DAILY_SETTLEMENTS : closes
  BRANCHES ||--o| BRANCH_SETTLEMENT_TERMS : configures
  APP_USERS ||--o{ USER_ROLE_ASSIGNMENTS : assigned
  ROLES ||--o{ USER_ROLE_ASSIGNMENTS : grants
  ROLES ||--o{ ROLE_PERMISSIONS : contains
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : assigned
  APP_USERS ||--o{ USER_DATA_SCOPES : scoped
  APP_USERS o|--o{ AUDIT_LOGS : acts
```

The ERD omits some columns and secondary references for readability. `wash_visits.branch_id` is still required for the legacy integer-branch workflows while `location_id` is nullable for the canonical UUID tenancy model. The legacy `vehicles.customer_id` pointer is not a foreign key; active ownership/customer relationships are represented by `vehicle_customer_links`.

## Data dictionary by domain

| Domain | Implemented tables and purpose | Current boundaries / gaps |
|---|---|---|
| Platform, organization, partner, brand | `organizations`, `partners`, `partner_brands`, `brands`, `partner_types` | `partners.organization_id` is required; partner type is now a constrained but nullable code during classification. Partner contracts and franchise territories are separate in `franchise_contracts` and `franchise_territories`. |
| Geography and Wash Site | `countries`, `regions`, `provinces`, `districts`, `wards`, `locations`, `location_status_histories` | Location geography uses FKs and composite parent checks. `locations.legacy_branch_id` uniquely bridges to the older integer `branches` model. Address normalization and geographic boundary geometry are not present. |
| Wash model and site setup | `platform_wash_models`, `wash_models`, `location_wash_models`, `location_operating_hours`, `location_zones`, `location_lanes`, `location_bays` | The canonical two-value catalog is separate from legacy operational model records. A location selects a legacy `wash_models` row; its canonical mapping is nullable until reviewed. |
| Customer and vehicle master | `users`, `vehicles`, `vehicle_types`, `vehicle_customer_links`, `vehicle_plate_history`, `customer_addresses`, `customer_consents` | Customers and vehicles are centralized, not duplicated per partner/site. `vehicle_customer_links` records relationships; `vehicles.customer_id` remains a required legacy pointer without an FK. Customers do not yet have a dedicated non-login `customers` table. |
| Business customers | `customer_businesses`, `customer_business_departments`, `customer_business_members`, `customer_business_locations`, `customer_business_vehicles` | Business membership, location and vehicle associations are separate; active business-vehicle assignment is unique. |
| Shared services and location availability | `service_catalog_items`, `location_service_assignments`, `wash_services` | The shared service/amenity catalog and location assignment are normalized. Legacy `wash_services` still stores branch-specific price and pricing rules on the service row; full effective-dated price tables are not present. |
| Programs, packages and benefits | `loyalty_programs`, `loyalty_program_versions`, `loyalty_program_events`, `service_packages`, `service_package_branches`, `customer_package_entitlements`, `package_ledger`, `package_vouchers`, `package_voucher_redemptions`, `membership_benefits`, `memberships` | Entitlements and redemption ledger are separate from package definitions. Program applicability still uses `partner_ids` and `branch_ids` arrays in `loyalty_programs`; normalized eligibility joins are not present. |
| Visit and wash execution | `wash_visits`, `wash_orders`, `wash_visit_events`, `wash_visit_status_histories`, `visit_quality_checks`, `visit_reworks`, `visit_handovers`, `visit_exit_validations` | Visit state history, quality, rework, handover and exit checks are separate records. `wash_orders.services` stores immutable service-name/price snapshots in JSON; the order also retains legacy payment summary fields. |
| Devices and recognition | `devices`, `device_events`, `device_maintenance`, `anpr_events`, `anpr_review_decisions`, `vehicle_recognition_results` | Device/ANPR data is separate from vehicle visits. Production gateway control, machine adapters, and verified machine command/event history are not implemented. |
| Sales, payments and cash | `commercial_orders`, `commercial_order_lines`, `payment_receipts`, `payment_allocations`, `refund_requests`, `payment_ledger`, `payment_methods`, `payment_providers`, `partner_payment_methods`, `location_payment_methods`, `operation_shifts`, `branch_transactions` | Sales terms and line snapshots, payment receipts/allocations, refunds, and payment ledger are distinct. `branch_transactions` is the legacy site cash ledger; no payment-provider webhook/reconciliation tables exist. |
| Settlement | `branch_settlement_terms`, `daily_settlements` | Current settlement rows are keyed by branch/day. Partner-level periodic settlement and commission items are not present (tracked separately in the project task list). |
| RBAC, scope and audit | `app_users`, `roles`, `permissions`, `role_permissions`, `user_role_assignments`, `user_data_scopes`, `audit_logs` | Role, permission and scope entities are separate. `user_data_scopes.scope_type/scope_id` are polymorphic, so tenant integrity is enforced by API policy/tests rather than a direct FK. Audit rows preserve portal, partner/location, action, entity and before/after JSON. |
| Incidents and alerts | `incident_tickets`, `incident_comments`, `incident_evidence`, `incident_activity`, `alerts` | Incident activity is separate from the source operation. Notification preferences/templates and a general-purpose outbox are not present. |

## Transaction and history rules

- The new `commercial_orders` and `commercial_order_lines` contain terms and line snapshots; `payment_receipts`, `payment_allocations`, `refund_requests`, and `payment_ledger` remain separate transaction records.
- Package definition and balance are separate: `service_packages` → `customer_package_entitlements` → append-style `package_ledger`.
- Operational state is separate from order/payment state: visits, status history, quality checks, handovers and exit validations are independent tables.
- `daily_settlements` is a dated calculation record; it is not the payment ledger and does not replace branch transactions.
- Existing integer IDs and legacy tables remain in place. No rows are deleted, primary keys rewritten, or history overwritten in the master-code migration.

## Test coverage and remaining gaps

- Migration rehearsal covers fresh install, baseline adoption, drift detection and restore. The new rehearsal also checks the fixed catalogs, rejects invalid master references, and verifies the backfill preserves legacy type values.
- `artifacts/api-server/test/tenancy.integration.test.ts` exercises partner scope, partner/site access and Super Admin audit behavior.
- `artifacts/api-server/test/access-control.test.ts`, `operations.integration.test.ts`, `devices-bi.integration.test.ts`, and `customer-directory.integration.test.ts` cover role/scope helpers and existing domain access.
- Current portal write contracts still accept some legacy type strings and do not yet populate all canonical code fields. Keep the new FKs nullable until the API/UI cutover and existing partner/wash-model classification are completed.
