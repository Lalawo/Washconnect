# CAR WASH MANAGEMENT PLATFORM
## Thiết kế kiến trúc, dữ liệu và 3 portal — bản review 1

**Trạng thái:** Chờ người dùng duyệt thiết kế trước khi triển khai  
**Phạm vi tài liệu:** Kiến trúc logic, domain, ERD, dữ liệu, API, quyền, workflow, migration và kế hoạch kiểm thử.  
**Phạm vi thay đổi trong lượt này:** Chỉ thêm tài liệu thiết kế; không sửa code, schema, dữ liệu hay workflow.

> Đây là blueprint mục tiêu, không phải mô tả trạng thái đã triển khai. ERD và data dictionary đối chiếu schema đang chạy được cập nhật tại [`docs/data-model/current-schema-alignment.md`](data-model/current-schema-alignment.md).

---

## 1. Tóm tắt quyết định

Nền tảng mục tiêu là một SaaS quản lý rửa xe tập trung cho nhiều tổ chức, đối tác, thương hiệu và địa điểm. Ba portal dùng chung một PostgreSQL, một API và cùng master data; chỉ khác giao diện, quyền và phạm vi dữ liệu:

1. **Super Admin Portal** — quản trị toàn nền tảng, đặt tại WashConnect.
2. **Partner Portal** — quản lý hoạt động của một đối tác; đề xuất làm route group riêng trong WashConnect để tái sử dụng frontend hiện có, không tạo backend/database riêng.
3. **Staff Portal** — thao tác tại địa điểm rửa xe, đặt tại SmartWash và tối ưu cho máy tính bảng.

Đề xuất kiến trúc là **modular monolith**, chia domain trong cùng API server và database. Không tạo ba bản sao của master data hoặc ba backend độc lập.

### Các điểm cần duyệt trước khi code

- Blueprint yêu cầu UUID cho khóa chính, trong khi dữ liệu hiện tại dùng serial integer. Migration phải theo hướng bổ sung và đối chiếu ID, không đổi khóa hàng loạt trong một lần.
- Blueprint chỉ cho phép ba portal. SmartWash hiện có một số màn hình ví, hội viên và lịch sử hướng tới khách hàng; cần xác nhận giữ chúng như màn hình khách hàng bên trong Staff Portal hay ngừng sau khi chuyển dữ liệu.
- Partner Portal chưa tồn tại trong code hiện tại.
- Cơ chế đăng nhập hiện tại là bản demo, chưa có token ký số, RBAC hoặc data scope đủ an toàn để dùng cho SaaS đa đối tác.
- Cần chốt đối tác thanh toán, giao thức máy rửa/ANPR, quy tắc hoa hồng và kỳ đối soát trước khi thiết kế các tích hợp chạy thật.

---

## 2. Hiện trạng dự án đã kiểm tra

| Hạng mục | Hiện trạng |
|---|---|
| Repo | pnpm monorepo |
| Frontend | React + Vite |
| Super Admin / vận hành | `artifacts/washconnect`, hiện có dashboard, vận hành, trạm, thiết bị, giao dịch, dịch vụ, khách hàng, hội viên, nhân sự, báo cáo và cài đặt |
| Staff / khách hàng hiện hữu | `artifacts/smartwash`, có đăng nhập/đăng ký, kiosk, rửa xe, quét xe, ví, hội viên, phiên rửa, kỹ thuật viên và một số trang quản trị |
| Backend | Một Express 5 API server tại `artifacts/api-server` |
| API contract | OpenAPI; client React Query và Zod server schemas được sinh bằng Orval |
| Database | PostgreSQL với Drizzle ORM |
| Bảng hiện có | `users`, `branches`, `wash_boxes`, `wash_sessions`, `transactions`, `vehicles`, `devices`, `memberships`, `service_steps`, `alerts`, `wash_services`, `wash_visits`, `wash_orders`, `wash_visit_events` |
| Khóa hiện tại | Phần lớn là serial integer; có một số `public_id` dạng text |
| Tenant | Có `branches`; chưa có đầy đủ Organization, Partner, Brand, Location hierarchy hoặc data-scope assignments |
| Workflow hiện có | Có wash visit/order, service pricing, session, thiết bị, membership/wallet ở mức ứng dụng đơn giản |
| RBAC | Chưa có permission matrix và scope middleware toàn API |
| Tích hợp | ANPR, telemetry và thao tác thiết bị còn có phần mô phỏng; chưa có adapter đa giao thức hoàn chỉnh |

### Cảnh báo bảo mật hiện tại

Auth route hiện hash mật khẩu bằng Base64 và tạo bearer token bằng Base64 JSON không ký. Đây là cơ chế demo, không phải bảo vệ mật khẩu hoặc token an toàn. Không mở rộng quyền Partner/Staff trên cơ chế này; thay bằng cơ chế xác thực an toàn, session/token có xác minh, rate limit, thu hồi phiên và audit trước khi đưa RBAC ra production.

### Khoảng cách với blueprint

| Yêu cầu blueprint | Khoảng cách hiện tại | Hướng thiết kế |
|---|---|---|
| SaaS đa Organization/Partner/Brand/Location | Mới có Branch | Bổ sung hierarchy tenant và các bảng liên kết |
| UUID PK | Nhiều bảng serial integer | Dùng UUID cho canonical schema mới; giữ mapping legacy trong giai đoạn chuyển đổi |
| Ba portal và RBAC | Hai frontend artifact, chưa có Partner Portal; auth demo | Tách shell theo portal, dùng chung API, enforce quyền ở backend |
| Customer/Vehicle master và ownership history | `users`/`vehicles` đơn giản | Tách customer identity, vehicle master và lịch sử sở hữu |
| Package, allocation, entitlement ledger | Có trang/package đơn giản; chưa có ledger đầy đủ | Thiết kế package sale và quyền sử dụng bất biến |
| Visit → nhiều Order → Tasks → QC/Handover/Exit | Hiện có một order trên một visit | Chuyển sang 1:N và workflow có lịch sử trạng thái |
| Payment, finance, commission, settlement | Giao dịch đơn giản | Tách sales, payment allocation, financial ledger và settlement |
| Device integration đa giao thức | Thiết bị hiện tại mức cơ bản/demo | Adapter interface, demo/live mode và event xác nhận hoàn tất |
| Audit, notifications, BI | Chưa đủ domain/read models | Bổ sung sau các domain giao dịch cốt lõi |

---

## 3. Kiến trúc đích

```text
Super Admin Portal ─┐
Partner Portal ─────┼── REST /api/v1 ── Modular Monolith API ── PostgreSQL
Staff Portal ───────┘                       │
                                           ├── Domain services
                                           ├── RBAC + data-scope policy
                                           ├── Integration adapters
                                           ├── Audit / notifications
                                           └── Reporting read models
```

### 3.1 Nguyên tắc

- Một database nghiệp vụ tập trung; domain được tách bằng module/code ownership và naming convention, không nhân bản dữ liệu theo portal.
- Dùng cùng API cho ba portal. UI không phải lớp bảo mật; backend kiểm tra permission và scope ở mọi request.
- Giữ React/Vite, Express, PostgreSQL, Drizzle và OpenAPI generator đang có; không thay framework.
- API mới đi dưới `/api/v1`. Giữ endpoint `/api` hiện hữu làm compatibility layer trong giai đoạn chuyển đổi, rồi loại bỏ khi không còn client cũ.
- UUID cho khóa chính của entity mới; `NUMERIC` cho tiền; timestamp lưu UTC; ngày nghiệp vụ dùng kiểu DATE; JSONB chỉ dùng cho payload có cấu trúc biến động.
- Master data dùng status và soft delete khi hợp lý; giao dịch/ledger không xóa vật lý.
- Các thay đổi tiền và entitlement đi qua ledger append-only, idempotency key và transaction database.
- Lưu file trong object storage; PostgreSQL chỉ lưu metadata và storage path.
- Credential tích hợp lưu qua secret manager; database chỉ chứa credential reference.

### 3.2 Cấu trúc module đề xuất

Trong API server, phân module theo domain, mỗi module sở hữu route, validation, service và repository. Tách logic nghiệp vụ khỏi Express handlers:

```text
api-server/src/modules/
  identity/
  organization/
  partner/
  location/
  customer/
  vehicle/
  recognition/
  service-catalog/
  program/
  package/
  wallet/
  visit/
  order/
  execution/
  machine/
  payment/
  finance/
  staff/
  access-control/
  incident/
  audit/
  integration/
  reporting/
```

Không bắt buộc chia thành nhiều microservice; chia thành package/domain độc lập trong một process và database cho đến khi có số liệu vận hành chứng minh cần tách.

---

## 4. Thiết kế 3 portal

### 4.1 Super Admin Portal — WashConnect

- Dashboard toàn nền tảng
- Organization, Partner, Brand, Location
- Customer, Enterprise, Vehicle
- ANPR và AI recognition review
- Service, pricing, availability, compatibility
- Program, package, allocation, wallet/entitlement
- Wash operations monitoring
- Machine/device và bảo trì
- Payment, refund, finance, settlement
- Staff, role, permission, data scope
- Reports/BI
- Exception, incident, audit, notification
- System configuration, integration configuration

Super Admin có scope PLATFORM; thao tác có ảnh hưởng tài chính hoặc quyền phải audit.

### 4.2 Partner Portal — route group mới trong WashConnect

- Dashboard Partner
- Organization và locations của Partner
- Customer, vehicle trong phạm vi được cấp
- Recognition review theo policy
- Service và giá của Partner
- Program/package, sales và allocation
- Wallet/entitlement trong phạm vi cho phép
- Wash operations và machine
- Staff/shift
- Payment, refunds, finance và reports
- Exception, settings

Partner không được đọc hoặc ghi dữ liệu của Partner khác bằng cách thay ID trong URL, query, body hay export.

### 4.3 Staff Portal — SmartWash

Thiết kế ưu tiên thao tác nhanh trên tablet/desktop tại Location:

- Dashboard ca làm
- Vehicle arrival / ANPR review
- Reception và condition notes
- Customer/vehicle lookup
- Service selection, compatibility
- Package/wallet validation
- Wash order
- Manual, self-service và automatic workflow
- Task assignment và execution
- QC, rework, handover
- Exit validation và visit closure
- Payment/cashier, shift reconciliation
- Machine status và daily reports

Staff chỉ thấy Location được phân công và chỉ chạy hành động nằm trong role. Customer wallet/membership/session views đang có trong SmartWash không được biến thành portal thứ tư theo blueprint; đề xuất trước mắt đưa chúng thành màn hình hồ sơ/thu ngân trong Staff Portal. Nếu cần trải nghiệm khách hàng tự đăng nhập, đó là thay đổi phạm vi cần duyệt riêng.

### 4.4 Trạng thái UI

Mọi list/detail/create/edit/workflow screen cần có loading, empty, error, validation và permission-denied state. Danh sách phải có search/filter/pagination theo kích thước dữ liệu; bulk action chỉ bật khi có policy và audit tương ứng. Không tạo nút không có API hoặc trạng thái lưu thật.

---

## 5. ERD logic

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ PARTNERS : owns
  PARTNERS ||--o{ LOCATIONS : manages
  PARTNERS ||--o{ PARTNER_BRANDS : has
  BRANDS ||--o{ PARTNER_BRANDS : linked
  LOCATIONS ||--o{ LOCATION_ZONES : contains
  LOCATION_ZONES ||--o{ LOCATION_BAYS : contains
  LOCATIONS ||--o{ VEHICLE_VISITS : receives
  CUSTOMERS ||--o{ VEHICLE_OWNERSHIPS : owns_over_time
  VEHICLES ||--o{ VEHICLE_OWNERSHIPS : ownership_history
  VEHICLES ||--o{ VEHICLE_VISITS : arrives
  VEHICLE_VISITS ||--o{ VEHICLE_RECEPTIONS : records
  VEHICLE_VISITS ||--o{ WASH_ORDERS : has
  WASH_ORDERS ||--|{ WASH_ORDER_ITEMS : contains
  WASH_ORDER_ITEMS ||--o{ WASH_TASKS : executed_as
  SERVICES ||--o{ SERVICE_PRICES : priced_by
  SERVICES ||--o{ SERVICE_VEHICLE_COMPATIBILITIES : compatible_with
  PROGRAMS ||--o{ PACKAGES : offers
  PACKAGES ||--o{ PACKAGE_BENEFITS : grants
  PACKAGE_SALES ||--o{ PACKAGE_ALLOCATIONS : allocated_as
  PACKAGE_ALLOCATIONS ||--o{ PACKAGE_ENTITLEMENTS : grants
  PACKAGE_ENTITLEMENTS ||--o{ ENTITLEMENT_RESERVATIONS : reserves
  PACKAGE_ENTITLEMENTS ||--o{ PACKAGE_REDEMPTIONS : redeems
  WASH_ORDERS ||--o{ PAYMENT_ALLOCATIONS : paid_by
  PAYMENT_TRANSACTIONS ||--o{ PAYMENT_ALLOCATIONS : allocates
  LOCATIONS ||--o{ WASH_MACHINES : installs
  WASH_MACHINES ||--o{ MACHINE_SESSIONS : runs
  MACHINE_SESSIONS ||--o{ MACHINE_EVENTS : emits
  MACHINE_SESSIONS ||--o{ MACHINE_COMMANDS : receives
  PARTNERS ||--o{ PARTNER_COMMISSIONS : earns
  PARTNERS ||--o{ PARTNER_SETTLEMENTS : settled
  EMPLOYEES ||--o{ EMPLOYEE_LOCATION_ASSIGNMENTS : assigned
  USERS ||--o{ USER_ROLE_ASSIGNMENTS : receives
  ROLES ||--o{ USER_ROLE_ASSIGNMENTS : grants
  ROLES ||--o{ ROLE_PERMISSIONS : contains
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : assigned
  USERS ||--o{ USER_DATA_SCOPES : scoped
  USERS ||--o{ AUDIT_LOGS : acts
```

### Cardinality rules

- One Partner manages many Locations; a Partner may use multiple Brands through `partner_brands`.
- One Location has Zones, Bays, Machines and Visits.
- Customer and Vehicle are related through effective-dated ownership, not by a single permanent `vehicle.customer_id`.
- One Visit may contain multiple Wash Orders. One Order has many Items; an Item may generate multiple Tasks.
- Package sale, package allocation, entitlement and redemption are separate entities. A sale does not itself represent spendable balance.
- One Payment Transaction can be allocated to several Sales Orders; one Sales Order can receive partial/mixed payments.
- Machine command acknowledgement is not evidence that a wash completed; completion needs a verified machine event or authorized staff confirmation.

---

## 6. Domain inventory and data dictionary

### 6.1 Shared field conventions

| Field | Type / rule |
|---|---|
| `id` | UUID PK generated by database |
| `organization_id`, `partner_id`, `brand_id`, `location_id` | UUID FK where the entity is scoped |
| `created_at`, `updated_at` | TIMESTAMPTZ UTC; `updated_at` only on mutable master/operational records |
| `created_by`, `updated_by` | UUID FK to users where an actor is meaningful |
| `status` | Controlled value; allowed transitions documented per entity |
| Money | `NUMERIC(19,4)` or an agreed currency precision; never FLOAT |
| External identifier | Provider-scoped `external_id`, unique with provider/config |
| JSONB | Only for external payloads, flexible config or versioned snapshots; not for relational state |
| Deletion | `deleted_at` for eligible master data; never physical delete ledger/history records |

New canonical tables use UUID PKs. Existing integer IDs remain available through the migration compatibility map until all clients and FKs have moved.

### 6.2 Platform, organization, partner, brand, location and geography

| Table | Key fields and relationships |
|---|---|
| `organizations` | `id`, `organization_code`, `organization_name`, `organization_type_id`, `parent_organization_id`, tax/legal fields, address/contact, status; parent organization is optional |
| `organization_types` | `id`, unique `type_code`, name, status |
| `organization_hierarchies` | parent/child organization IDs, effective dates, status; no duplicate active parent-child edge |
| `organization_documents` | organization ID, file asset ID, document type/number, valid dates, status |
| `organization_contacts` | organization ID, contact type, name, phone/email, primary flag |
| `organization_status_histories` | organization ID, old/new status, actor, reason, changed_at; append-only |
| `partners` | `id`, `organization_id`, unique partner code, partner type, onboarding date, commission policy, contract/status/notes |
| `partner_types` | Super Admin-controlled codes: `COMPANY_OWNED`, `FRANCHISE`, `MANAGED_OPERATOR` |
| `partner_contracts` | partner ID, contract number, effective dates, terms reference, status |
| `partner_documents` | partner ID, file asset, document type, validity, status |
| `partner_brands` | partner ID + brand ID, effective dates, status; unique active pair |
| `brands` | unique brand code, name, logo asset, description, status |
| `partner_commission_rules` | partner, optional location/service/program, commission type/value, effective range, status |
| `partner_status_histories` | partner ID, old/new status, actor, reason, changed_at |
| `locations` | partner ID, brand ID, unique location code within partner, name/type, address/geography, contact, opening date, status |
| `location_types` | unique type code, name, status |
| `platform_wash_models` | Super Admin-controlled canonical codes: `SELF_WASH`, `AUTOMATIC_WASH`; existing `wash_models` rows remain a compatibility layer until classified |
| `location_wash_models` | location/model pair, enabled, effective dates, status; unique active pair |
| `location_operating_hours` | location, weekday/date override, open/close time, effective range |
| `location_zones` | location, zone code/name/type/status |
| `location_bays` | location, zone, bay code/type, wash model, optional machine, status |
| `location_lanes` | location, lane code/name, direction, ANPR device link, status |
| `location_status_histories` | location, old/new status, actor, reason, timestamp |
| `countries`, `provinces`, `districts`, `wards` | stable geography codes, localized names, parent IDs, status |
| `addresses` | normalized address parts plus geography references; reused by partner, location and customer where appropriate |
| `geographic_boundaries` | geography entity, boundary type, geometry reference/version; optional GIS feature |

### 6.3 Customer, enterprise and vehicle

| Table | Key fields and relationships |
|---|---|
| `customers` | customer code/type, name, phone, email, birth date/gender where permitted, tax code, status/source, registered_at |
| `customer_enterprises` | customer, enterprise organization, employee code/department/position, effective dates, status |
| `customer_addresses` | customer, address type, address/geography, primary flag |
| `customer_consents` | customer, consent type/value, source/date, revoked_at; immutable history |
| `enterprise_departments` | enterprise organization, department code/name, parent department, status |
| `enterprise_employees` | enterprise, customer, employee code, department/position, validity/status |
| `vehicles` | vehicle code, license/normalized plate, category/type/brand/model/color/energy, dimensions, status, first/last visit |
| `vehicle_types` | Super Admin-controlled codes: `MOTORCYCLE`, `CAR`; legacy subtypes such as scooter remain separate details, not additional platform types |
| `vehicle_brands`, `vehicle_models`, `vehicle_colors`, `vehicle_energy_types` | configurable master values with codes/status; models link to brand |
| `vehicle_dimensions` | vehicle type/model and min/max dimension values with unit |
| `vehicle_ownerships` | vehicle, customer, ownership type, primary flag, effective_from/to, verification status |
| `vehicle_plate_histories` | vehicle, old/new plate, effective date, reason, verifier |
| `vehicle_classification_logs` | vehicle, old/new category/type, source/confidence/reason, verifier/time; predictions never overwrite verified master data automatically |

**Constraints:** normalized plate is indexed; plate is not a primary key. Ownership validity ranges for the same vehicle must not overlap for multiple primary owners.

### 6.4 ANPR and recognition

| Table | Key fields and relationships |
|---|---|
| `anpr_devices` | device code/name, partner/location/lane, manufacturer/model, protocol/direction/type, status, heartbeat, config |
| `anpr_events` | device, partner/location, event type/time, raw and normalized plate, confidence, image asset IDs, vehicle/visit links, processing status, raw payload |
| `vehicle_recognition_results` | ANPR event, predicted category/type/brand/model/color and confidence, model version, verification state and verified values |
| `recognition_review_tasks` | event, review type/priority, assigned user, status, verified result, resolution and audit fields |
| `recognition_logs` | event, processing stage, request/version/status/duration/error metadata |

**Constraint:** ANPR event is immutable evidence. Correction creates a review result/history, not a destructive edit of raw payload.

### 6.5 Services, pricing and programs

| Table | Key fields and relationships |
|---|---|
| `service_categories`, `service_types` | code/name/status |
| `services` | unique service code, name/category/type, description, wash model, duration, staff/machine requirements, status |
| `service_addons` | service/add-on service pair, mandatory, quantity bounds, status |
| `service_prices` | service, optional location/model/vehicle category/type, currency, base price, effective dates, status |
| `service_price_histories` | previous/new price, effective date, actor, change reason; append-only |
| `service_vehicle_compatibilities` | service and category/type, dimensional bounds, compatibility status/notes |
| `service_location_availability` | service, location, wash model, enabled/effective range/status |
| `service_workflows` | service, version, task/checklist template links, status |
| `service_checklist_templates`, `service_checklist_items` | versioned checklist and ordered required items/input types |
| `program_categories`, `program_types` | code/name/status |
| `programs` | code/name, owner organization, description, validity/sales dates, target customer, status/approval/version |
| `program_benefits` | program, benefit type/name/value/unit, conditions, status |
| `program_rules` | program, rule type/operator/value/priority/status |
| `program_eligibilities` | normalized eligibility rules linking program to customer, vehicle, service, partner, location, channel and schedule |
| `program_partners`, `program_locations`, `program_vehicle_eligibilities`, `program_customer_eligibilities`, `program_service_eligibilities`, `program_sales_channels`, `program_schedules` | effective-dated join tables; unique active relationship per program and target |
| `program_approvals`, `program_versions` | immutable approvals and snapshots by version |

Pricing selection precedence must be deterministic: exact location + model + vehicle specificity, then broader partner/platform price. Overlapping active prices at identical specificity are rejected.

### 6.6 Packages, sales and allocation

| Table | Key fields and relationships |
|---|---|
| `package_categories`, `package_types` | code/name/status |
| `packages` | code/name/category/type/program, scope, quantity/credit, validity rule, price/currency, sales dates/status |
| `package_benefits` | package, benefit/service, quantity/credit/discount/unlimited, validity/priority/status |
| `package_benefit_rules` | benefit rule type/operator/value and priority |
| `package_prices`, `package_price_histories` | package and optional partner/location price, effective dates, immutable price history |
| `package_eligibilities` | customer/vehicle/location/partner/service rules |
| `package_vehicle_compatibilities` | package and vehicle category/type/dimension bounds |
| `package_location_rules`, `package_partner_rules`, `package_customer_rules`, `package_service_rules` | scoped package eligibility joins |
| `package_sales` | sale number, package, sales order, customer/vehicle/enterprise, partner/location, quantity, price/discount/tax/total, purchased/expiry, status |
| `package_purchase_orders` | purchase/sales-order association and workflow |
| `customer_packages`, `vehicle_packages`, `corporate_packages` | owner-specific purchase balances and validity; corporate package includes purchased/allocated/redeemed/available pool |
| `package_allocations` | package, customer/corporate package, customer/vehicle/enterprise/employee, quantity/credit, date, expiry, status, allocator |
| `package_transfers`, `package_renewals`, `package_refunds` | source/destination, requested/approved/completed state, reason, quantity/value, actor history |

### 6.7 Wallet and entitlement

| Table | Key fields and relationships |
|---|---|
| `wallets` | unique wallet code/type, optional customer/vehicle/enterprise/partner, currency/status |
| `wallet_ledger` | wallet, transaction type, reference, credit/debit, `balance_after`, currency, idempotency key, actor/time |
| `package_entitlements` | package/sale/allocation/benefit, owner references, service, total/reserved/redeemed/remaining quantity, validity/status |
| `entitlement_reservations` | entitlement/order, quantity, `RESERVED/CONFIRMED/RELEASED/EXPIRED`, timestamps, idempotency key |
| `package_redemptions` | entitlement/order/item/vehicle/customer/service, quantity/value, status, redeemed/reversed times |
| `entitlement_ledger` | entitlement, transaction type, reference, quantity/balance after, idempotency key, description/time |
| `wallet_adjustment_requests` | wallet, requested adjustment/reason, approver/status, resulting ledger reference |

**Invariant:** balance is derived/reconciled from immutable ledger entries; no direct balance update endpoint. Reserve entitlement before order confirmation; confirm only after transaction success; release on cancellation/failure.

### 6.8 Vehicle visit, reception, order, task, QC, handover and exit

| Table | Key fields and relationships |
|---|---|
| `vehicle_visits` | visit number, partner/location/vehicle/customer, entry/exit ANPR refs and plate snapshots, entry/exit time, status, total orders/amount/paid/outstanding |
| `vehicle_receptions` | visit/customer/vehicle, reception staff, requests, condition/damage/reception notes, photo assets, confirmation/status/time |
| `vehicle_visit_events` | visit, event type/time, actor/source/description/metadata |
| `vehicle_visit_status_histories` | visit, previous/new status, actor, reason, changed_at |
| `wash_orders` | order number, visit/partner/location/customer/vehicle/wash model, order type/status, subtotal/discount/tax/total/paid/outstanding, package redemption amount, currency and lifecycle times |
| `wash_order_items` | order/service, service code/name/category/model snapshots, quantity, unit price, discount/tax/line total, estimated/actual duration, status |
| `wash_order_entitlements` | order/item/entitlement, reserved/redeemed quantity/value/status |
| `wash_order_status_histories` | order, old/new status, actor/reason/time |
| `wash_tasks` | order/item, task code/name, wash model, bay/machine/staff, status/priority/duration, start/complete/notes |
| `wash_task_assignments` | task/staff/assigner and scheduled/start/complete/status |
| `wash_task_checklists`, `wash_execution_logs` | task checklist answers and immutable execution events/photos |
| `wash_quality_checks` | order/task, inspector, checklist result, pass/fail/rework, notes/time |
| `wash_rework_orders` | order, failed quality check, reason/task, assigned staff, status/times |
| `vehicle_handovers` | visit/order/customer/vehicle/staff, condition/photos, customer confirmation/signature reference, notes/time |
| `vehicle_handover_photos` | handover and file asset references |
| `vehicle_exits` | visit/ANPR/vehicle, plate snapshot/image, exit staff, validation status/reason/time |
| `vehicle_exit_validations` | exit, rule, pass/fail, evidence and reviewer |
| `visit_closure_records` | visit, closure status, checklist snapshot, actor/time; only one successful closure |

**Visit closure gate:** vehicle matches; no active orders/tasks; required QC and handover complete; payment/entitlement settled or explicitly policy-approved; exit validation passes.

### 6.9 Machine and device

| Table | Key fields and relationships |
|---|---|
| `machine_types`, `machine_brands`, `machine_models` | configurable catalog with protocol capability and status |
| `wash_machines` | code/name, partner/location/bay, type/brand/model, serial number, wash model, install date, operational/connection status, heartbeat/config |
| `machine_programs` | machine/program code/name, duration, price, compatibility rules/status |
| `machine_vehicle_compatibilities` | machine/program and vehicle category/type/dimension limits |
| `machine_sessions` | machine/order/task/vehicle/program, session number/status, request/start/complete times, result/error/external ID |
| `machine_commands` | machine/session, command type/payload/status/request ID, send/ack times, response/error |
| `machine_events` | machine/session, event type/time/payload/source |
| `machine_maintenance_records`, `machine_maintenance_schedules`, `machine_error_logs` | maintenance history/plans and machine errors |

Each machine brand implements an adapter interface: `connect`, `health`, `sendCommand`, `verifyEvent`, `normalizeTelemetry`. Demo and Live adapters share domain contracts. A command is not treated as successful wash completion without a verified completion event or approved staff confirmation.

### 6.10 Sales, payment, finance and settlement

| Table | Key fields and relationships |
|---|---|
| `sales_orders` | order number/type, customer/enterprise/vehicle/partner/location, optional wash order/package sale, subtotal/discount/tax/total/paid/outstanding, currency/status/actor |
| `sales_order_items` | order, item type/reference, immutable code/name snapshot, quantity, unit/discount/tax/line total |
| `payment_methods`, `payment_gateways` | method/provider/type/status and configuration reference |
| `payment_transactions` | transaction number, sales order, partner/location, method/gateway, amount/currency/type/status, external ID, unique idempotency key and lifecycle times |
| `payment_allocations` | payment transaction, sales order, amount/type/time |
| `payment_gateway_transactions`, `payment_webhook_events`, `payment_reconciliations` | provider transaction, signed callback event, processing state/error, reconciliation batch |
| `refund_requests`, `refund_transactions` | request/approval/reason and immutable provider refund result |
| `customer_deposits`, `accounts_receivable`, `invoices` | deposits, receivable balances and invoice snapshots |
| `partner_commissions` | partner/location/order/item, gross, type/rate/commission, platform fee/subsidy/payable/status |
| `partner_settlements` | partner/period, service/package/redemption totals, fees/adjustments/refunds/net payable/currency/status and approval/payment times |
| `partner_settlement_items` | settlement references to commission/order and gross/fee/adjustment/net values |
| `financial_ledger` | transaction number/type/source/reference, debit/credit/currency/account, partner/location/time; append-only |

Payment callbacks require signature verification, replay protection and unique `(gateway_id, external_event_id)`. Sales revenue, package sales and entitlement redemption value are separate reporting dimensions.

### 6.11 Staff, shift, RBAC and security

| Table | Key fields and relationships |
|---|---|
| `employees` | code, organization/partner, name/contact, position/type, hire/termination dates, status |
| `employee_types`, `employee_positions`, `employee_skills` | employee master and verified skill level |
| `employee_location_assignments` | employee, partner/location, role, effective dates/status |
| `work_shifts`, `employee_shifts` | location shift definition and employee schedule/clock-in/out/status |
| `shift_reconciliations` | shift, opening/cash sales/refunds/expected/actual/variance/supervisor/status |
| `users` | login identity, employee link, username/email/password hash/status/last login |
| `roles` | role code/name, portal type, scope type, status |
| `permissions` | unique permission code, module/action/description |
| `role_permissions` | role/permission/allowed; unique pair |
| `user_role_assignments` | user/role plus organization/partner/location and effective range |
| `user_data_scopes` | user/scope type/id/access level/effective range |
| `login_histories`, `security_events` | login and security audit events |

Role assignment and data scope are both required. Roles alone do not grant cross-tenant access.

### 6.12 Exceptions, notifications, audit, files, integrations and BI

| Table group | Main tables / purpose |
|---|---|
| Exception/incident | `exception_types`, `operation_exceptions`, `incident_tickets`, `incident_comments`, `incident_attachments`, `incident_resolution_histories` |
| Notifications | `notifications`, `notification_templates`, `notification_preferences` |
| Audit | `audit_logs` with actor, portal, tenant scope, action/module/entity, before/after JSON snapshots, IP/user-agent/time |
| File/media | `file_assets` stores metadata and object-storage path; bytes stay outside PostgreSQL |
| Integration | `integration_configs`, `integration_logs`, `api_clients`, `webhook_subscriptions`, `webhook_delivery_logs` |
| BI/read models | `daily_location_operation_summaries`, `daily_partner_revenue_summaries`, `service_sales_summaries`, `package_sales_summaries`, `package_redemption_summaries`, `vehicle_visit_summaries`, `machine_utilization_summaries`, `staff_productivity_summaries` |

Suggested read views: daily operations/location, partner revenue, service sales, package sales/redemption, vehicle visits/retention, machine utilization, staff productivity, payment reconciliation and partner settlement.

---

## 7. Constraints, indexes and data integrity

### Global

- UUID primary key per canonical entity; every FK has matching type and `ON DELETE RESTRICT` by default for transactional entities.
- `created_at`/`updated_at` are `TIMESTAMPTZ`; amount columns use NUMERIC with currency.
- Partial unique indexes for one active version of effective-dated rules.
- All list endpoints have a deterministic sort and bounded pagination.
- Tenant FK columns are included in high-volume indexes and query predicates.

### Required unique/index rules

- `organizations.organization_code` unique.
- `partners.organization_id + partner_code` unique; external partner IDs unique per provider.
- `locations.partner_id + location_code` unique.
- `brands.brand_code` unique; active `partner_brands.partner_id + brand_id` unique.
- `customers.customer_code` unique; phone uniqueness policy must be explicitly chosen for household/corporate sharing.
- `vehicles.normalized_plate` indexed, not PK; plate history retained.
- `anpr_events.device_id + provider_event_id` unique where provider supplies an event ID.
- `services.service_code` unique; price lookup indexed by service, location, wash model, vehicle type, effective range.
- Only one active price at an identical specificity for a time interval.
- `packages.package_code` unique; sales order number and package sale number unique.
- `wallet_ledger.idempotency_key` unique within wallet/provider context.
- `entitlement_reservations.idempotency_key` unique; one reservation per order item/entitlement where applicable.
- `vehicle_visits.visit_number`, `wash_orders.order_number`, `sales_orders.order_number`, `payment_transactions.transaction_number`, `settlement_number`, `ticket_number`, and `exception_number` unique.
- `payment_transactions.idempotency_key` unique; gateway event unique by gateway + external event ID.
- `payment_allocations` prevent total allocations exceeding captured payment amount.
- `financial_ledger` and `wallet_ledger` have no UPDATE/DELETE application path.
- Effective periods use `effective_from < effective_to`; overlapping active rules for the same key are rejected.
- Check nonnegative money/quantity, valid currency, and legal status transitions at both API and DB boundary where practical.

### Concurrency

Package redemption uses row locks or serializable transaction for balance validation, one idempotency key per request, and a unique reservation for an order line. Do not rely on a frontend balance check. Visit/order creation and duplicate plate validation run in a database transaction.

---

## 8. Status and workflow model

| Entity | Suggested lifecycle |
|---|---|
| Organization/Partner/Location | `draft → pending_review → active → suspended → closed` |
| Service/Program/Package | `draft → pending_approval → active → paused → expired/archived` |
| Vehicle visit | `arrived → recognition_review → reception → service_selection → ordered → in_service → qc → handover → exit_validation → closed`; exception branch can pause any eligible state |
| Wash order | `draft → confirmed → queued → in_progress → qc_pending → completed`; alternative `cancelled` or `rework_required` |
| Task | `pending → assigned → in_progress → completed`; `blocked/cancelled` require reason |
| Entitlement reservation | `reserved → confirmed` or `released/expired`; redemption is a separate ledger transaction |
| Payment | `initiated → pending → captured/failed`; refund is a separate request and transaction |
| Settlement | `draft → calculated → reviewed → approved → paid`; adjustments are appended, not edits to posted rows |
| Machine command | `queued → sent → acknowledged → verified`; timeout/failure remains explicit |
| Exception/incident | `open → assigned → investigating → resolved → closed`; reopening writes history |

Transitions are server-side commands, not arbitrary client `status` patches. Every transition records actor, timestamp, reason and relevant snapshot.

---

## 9. API design

### 9.1 Common contract

- Prefix: `/api/v1`.
- Every endpoint defines method/path, request/response schema, permission, scope, errors and idempotency behavior.
- Use generated OpenAPI → Zod → React Query client. Validate body, params, query and response.
- Standard response errors: `400` validation, `401` unauthenticated, `403` outside scope/permission, `404` missing entity, `409` uniqueness/concurrency conflict, `422` invalid domain transition, `429` rate limit.
- List endpoints accept `cursor` or `page/pageSize`, `sort`, filters and return a stable pagination envelope.
- Mutating commands accept `Idempotency-Key` when retry could create duplicates.

### 9.2 Endpoint map

| Domain | Representative endpoints | Permission/scope |
|---|---|---|
| Identity | `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me` | Public login; authenticated self |
| Organization | `GET/POST /organizations`, `GET/PATCH /organizations/{id}` | Platform admin; org scope |
| Partner | `GET/POST /partners`, `GET/PATCH /partners/{id}`, `POST /partners/{id}/status` | Platform admin; partner self for allowed fields |
| Brand/Location | `GET/POST /brands`, `GET/POST /locations`, `GET/PATCH /locations/{id}`, `POST /locations/{id}/wash-models` | Platform or assigned partner/location |
| Customer/Vehicle | `GET/POST /customers`, `GET/PATCH /customers/{id}`, `/vehicles`, `/vehicles/{id}/ownerships` | Scope policy; personal fields minimized |
| Recognition | `POST /recognition/events`, `GET /recognition/events`, `POST /recognition/events/{id}/review` | Assigned location; raw event immutable |
| Service/Pricing | `/services`, `/services/{id}`, `/service-prices`, `/service-compatibilities` | Platform/partner manage scope |
| Program/Package | `/programs`, `/packages`, `/package-sales`, `/package-allocations`, approval commands | Partner scope; platform approval policy |
| Wallet/Entitlement | `GET /wallets/{id}`, `POST /wallets/{id}/adjustment-requests`, `POST /entitlements/{id}/reservations`, `/confirm`, `/release`, `/redeem` | Owner and location scope; ledger permission |
| Visit/Reception | `POST /visits`, `GET /visits`, `GET /visits/{id}`, `POST /visits/{id}/reception`, `/events` | Assigned location |
| Orders/Tasks | `POST /visits/{id}/orders`, `POST /orders/{id}/confirm`, task assign/start/complete commands | Assigned location, role-specific |
| QC/Handover/Exit | `POST /orders/{id}/quality-checks`, `POST /visits/{id}/handover`, `POST /visits/{id}/exit-validation`, `POST /visits/{id}/close` | Location; permission per workflow |
| Machines | `/machines`, `/machines/{id}/health`, `POST /machines/{id}/commands`, `/machine-sessions` | Location + machine-control permission |
| Payment/Refund | `/sales-orders`, `/payments`, `/payment-webhooks/{provider}`, `/refund-requests`, `/reconciliations` | Cashier/finance; webhook signature |
| Finance | `/commissions`, `/settlements`, `POST /settlements/{id}/approve`, `/pay` | Partner finance or platform finance |
| Staff/Shift | `/employees`, `/location-assignments`, `/shifts`, `/employee-shifts`, `/shift-reconciliations` | Partner/Location scope |
| RBAC | `/roles`, `/permissions`, `/user-role-assignments`, `/user-data-scopes` | Platform security admin; self-service read only |
| Exceptions/Audit | `/exceptions`, `/incidents`, `/audit-logs` | Scope-filtered; audit read permission |
| Notifications/Files | `/notifications`, `/notifications/{id}/read`, `/files/presign`, `/integrations` | Recipient/tenant scope |
| BI | `/reports/location-operations`, `/reports/partner-revenue`, `/reports/machine-utilization` | Read models filtered by data scope |

---

## 10. RBAC and data-scope matrix

Permission is the intersection of **portal role**, **action**, **tenant scope**, and **effective time**. A valid role without a matching scope grants no row access.

| Capability | Super Admin | Partner Admin/Manager | Location Manager | Staff/Cashier/Technician |
|---|---|---|---|---|
| Manage Organization/Partner | Full platform | View own partner; limited edit | None | None |
| Manage Location/Brand | Full platform | Own partner only | Assigned location settings per permission | None |
| Customer/Vehicle | All by policy with audit | Own/authorized customers | Customers served at location | Only records needed for assigned work |
| Service/Package | Global master and approval | Partner catalog/prices within policy | Select active compatible items | Select eligible items only |
| Wallet/Entitlement | Review/adjust with approval | Own partner; adjustment workflow | Reserve/redeem per order | Redeem only; no manual adjustment |
| Visit/Order/Task | Monitor and exception handling | Partner locations | Full assigned location workflow | Assigned work actions only |
| Machine | Platform configuration/monitoring | Own machines | Operate/maintenance by role | Read health; command only if permission |
| Payment/Refund | Platform finance | Partner finance | Collect/refund request | Collect within shift; no approve |
| Settlement | Approve/monitor all | View own; submit dispute | None | None |
| Staff/RBAC | Assign all scopes/roles | Manage own employees per allowed role | Schedule assigned location | Self profile/shift |
| Audit/Reports | Platform-wide | Partner-filtered | Location-filtered | Limited operational reports |

### Enforcement rules

1. Resolve authenticated principal and active role assignments server-side.
2. Resolve permitted organization/partner/brand/location IDs from effective `user_data_scopes`.
3. Inject scope predicate into every repository query; never trust a client-supplied partner/location ID.
4. Verify both source and destination scope for move/transfer operations.
5. Apply scope to export, search, counts, nested detail, websocket subscriptions and background jobs.
6. Deny by default and test cross-tenant access with two distinct seeded partners.

---

## 11. Data migration strategy

No migration is run as part of this design review.

### Phase A — inventory and mapping

- Snapshot current development and production schema separately; classify existing data and route consumers.
- Map `branches → locations`, current `users → customers/employees`, `vehicles`, `wash_sessions`, `wash_visits`, `wash_orders`, `wash_services`, devices and memberships to canonical domains.
- Identify fields that are snapshots versus current master data.
- Build a legacy-ID mapping table for old serial IDs to new UUID IDs; retain source table and source ID.

### Phase B — additive schema

- Add canonical UUID tables and FKs without dropping or renaming existing tables.
- Backfill with deterministic idempotent jobs; record row counts and unresolved references.
- Add constraints as `NOT VALID` where available, validate after cleanup.
- Do not enable destructive dual-write until reconciliation is passing.

### Phase C — API compatibility

- Introduce `/api/v1` and adapt legacy `/api` routes to canonical services.
- Shadow-read and compare results; observe discrepancy metrics.
- Switch portal modules one at a time behind feature flags.
- Keep rollback path to the previous route/read model until signoff.

### Phase D — cutover and cleanup

- Reconcile counts, sums, balances, sessions, references and tenant scopes.
- Freeze writes for short cutover if required; record exact checkpoint and rollback criteria.
- Retain legacy tables read-only for the agreed period; drop only after explicit approval and verified backups.

Production migration, data deletion, credential changes and publication all require separate approval.

---

## 12. Phased implementation plan and review gates

| Phase | Scope | Exit criteria |
|---|---|---|
| 0. Architecture signoff | Resolve portal mapping, tenant/customer sharing, ID strategy, payment/machine providers, access policy | Approved ERD, dictionary, role matrix, API contract and migration approach |
| 1. Identity and tenancy | Secure authentication, organization/partner/brand/location, RBAC, scope middleware, audit | Cross-tenant negative tests pass for all scoped endpoints |
| 2. Customer and vehicle | Customer/enterprise, vehicle master, ownership/plate history, geography | Search/registration/history and scope rules pass |
| 3. Service and commerce master | Services, prices, compatibility, programs, packages, eligibility and approval | No overlapping price; applicable vehicle/model/location rules tested |
| 4. Visits and execution | ANPR review, reception, visit, multiple orders, tasks, QC, handover, exit | End-to-end staff workflow and exception paths pass |
| 5. Entitlement and finance | Package sales/allocation, wallet/entitlement ledgers, payment, refunds, commission/settlement | Idempotency/concurrency/reconciliation tests pass |
| 6. Machine/integrations | Demo/live adapters, telemetry, commands/events, maintenance | Command acknowledgment cannot falsely complete a wash |
| 7. Reporting and operations | Read models, notification, incident, audit, BI | Reports reconcile against immutable transaction data |

### Not included in Phase 0

Building every module from the blueprint, running migrations, changing existing auth, connecting payment/ANPR/machine providers, creating a Partner Portal UI, or deploying. These begin only after the design is reviewed.

---

## 13. Required test plan

### Data and API

- Foreign key and tenant-scope tests for Organization → Partner → Brand → Location.
- Unique codes and effective date overlap tests for locations, vehicles, prices, packages and assignments.
- Validation and status-transition tests for every command endpoint.
- Pagination, search and export must remain within the caller's scope.
- Migration idempotency, row-count reconciliation, FK reconciliation and rollback rehearsal.

### Business workflows

- Organization/Partner/Location creation and approval.
- Service compatibility and price precedence.
- Vehicle registration, plate history, ownership changes and recognition review.
- One Visit with multiple Orders and services.
- Package purchase, allocation, transfer, refund, expiry, reservation and redemption.
- Concurrent redemption of last entitlement; only one request can succeed.
- Cash, QR/card/wallet/package, partial and mixed payment, duplicate webhook, refund and reconciliation.
- Manual/self-service/automatic operation, machine offline/failure, command timeout and verified completion event.
- QC pass/fail, rework, handover, exit validation and closure.
- Shift cash reconciliation, commission and settlement approval.

### Security and resilience

- Super Admin, Partner and Staff role matrix tests.
- Cross-partner and cross-location ID substitution tests on list/detail/mutation/export.
- Revoked/expired role assignment and token tests.
- Duplicate idempotency-key replay and provider webhook replay.
- Ledger immutability and reversal-only correction.
- Audit record coverage for permission, payment, adjustment, transfer and machine commands.

---

## 14. Open decisions for review

1. **Three-portal boundary:** Confirm customer wallet/membership routes in SmartWash become Staff Portal screens or are removed from this product scope.
2. **Portal hosting:** Accept Partner Portal as a role-specific route group in WashConnect, or require a distinct frontend artifact while retaining the same API/database.
3. **Tenant ownership:** Can a customer be shared across Partners, and what personal data may each Partner see?
4. **UUID migration:** Accept additive UUID canonical tables plus legacy mapping, rather than rewriting current integer PKs in place?
5. **Settlement:** Define commission base, platform fee, package sale/redemption accounting, payout cadence and rounding.
6. **Providers:** Select payment gateways, ANPR hardware/providers and machine brands/protocols; otherwise live adapters remain unconfigured.
7. **Data retention:** Define retention for images, raw recognition payloads, audit, financial records and customer consent.
8. **Currency/timezone:** Confirm operating country/currency and whether each Location has its own business timezone while timestamps remain UTC.

---

## 15. Review checklist

- [ ] Chấp thuận mục tiêu SaaS đa Partner/Brand/Location.
- [ ] Chấp thuận cách phân vai trò của WashConnect, SmartWash và Partner Portal.
- [ ] Chốt xử lý các trang khách hàng hiện có để không tạo portal thứ tư.
- [ ] Chấp thuận UUID canonical schema và migration additive có legacy mapping.
- [ ] Chốt chính sách chia sẻ Customer/Vehicle giữa Partner.
- [ ] Chốt payment, commission, settlement và refund rules.
- [ ] Chốt adapter/provider ANPR và máy rửa.
- [ ] Duyệt data dictionary, ERD, API/versioning và role matrix.
- [ ] Chỉ sau khi duyệt mới bắt đầu Phase 1; production changes cần approval riêng.

