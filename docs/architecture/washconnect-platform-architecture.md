# WashConnect — kiến trúc và thiết kế dữ liệu toàn nền tảng

**Trạng thái:** Đã duyệt làm cơ sở triển khai nền migration có phiên bản; các quyết định còn mở và thay đổi production vẫn cần duyệt riêng.
**Phạm vi:** Nền tảng quản lý rửa xe đa tổ chức, đối tác và địa điểm tại Việt Nam.
**Nguyên tắc:** Một modular monolith, một PostgreSQL dùng chung, API dùng chung, phân quyền và lọc dữ liệu ở backend. Không tạo database hay backend độc lập theo portal.

---

## 1. Tóm tắt quyết định kiến trúc

1. Giữ pnpm workspace, React/Vite, Express 5, PostgreSQL/Drizzle, Zod và OpenAPI/Orval đang có; tổ chức backend theo domain trong một tiến trình API.
2. Dùng ba **portal quản trị/vận hành**: Super Admin, Partner, Staff. SmartWash hiện có luồng khách hàng và doanh nghiệp; trước khi dời hoặc ngừng các luồng này cần quyết định chúng là trải nghiệm khách hàng bên ngoài ba portal hay sẽ được đưa vào một trong ba portal. Thiết kế này không xóa hoặc chuyển chúng khi chưa duyệt.
3. Lấy `organizations → partners → brands/locations` làm ranh giới tenant. `locations` là địa điểm nghiệp vụ chuẩn; `branches` hiện tại được giữ làm khóa tương thích cho đến khi các module cũ được chuyển đổi.
4. Dữ liệu mới dùng UUID làm PK, `NUMERIC(18,2)` cho tiền, `TIMESTAMPTZ` lưu UTC, JSONB chỉ cho snapshot/payload có cấu trúc thay đổi. Không đổi hàng loạt PK/FK cũ ngay trong một lần migrate.
5. API mới đi theo `/api/v1`. Các route cũ tiếp tục phục vụ qua lớp tương thích trong thời gian chuyển đổi, sau đó mới có mốc ngừng riêng.
6. Số dư tiền và quyền sử dụng là hai sổ khác nhau. Ledger chỉ thêm dòng; sai sót được sửa bằng giao dịch đảo/điều chỉnh có lý do, không sửa/xóa dòng gốc.
7. Thao tác có thể gửi lại từ client cần `Idempotency-Key`; thao tác dùng quota phải giữ reservation và ghi ledger trong cùng transaction khóa hàng.
8. Schema mục tiêu được tạo bằng migration có phiên bản, migration chỉ tiến; rollback dữ liệu dùng migration bù hoặc forward-fix. `drizzle-kit push` hiện chỉ được giữ cho phát triển cục bộ, không dùng thay migration production.

### Các điểm cần người dùng duyệt

- “Ba portal” chỉ ba không gian quản trị/vận hành hay cấm cả trải nghiệm khách hàng/doanh nghiệp hiện có trên SmartWash?
- Có bắt buộc đổi PK số nguyên của bảng cũ sang UUID thật không, hay cho phép giai đoạn tương thích giữ PK cũ và thêm UUID công khai?
- Chọn múi giờ hoạt động theo địa điểm (đề xuất IANA timezone của location; hiện phần lớn ở `Asia/Ho_Chi_Minh`) và lịch chốt kỳ đối soát.
- Nhà cung cấp thanh toán, ANPR/AI và giao thức gateway thiết bị nào sẽ được chọn? Không giả định kết nối trực tiếp khi chưa có quyết định này.
- Dữ liệu địa giới nào là nguồn chuẩn và cách xử lý biến động địa giới; demo hiện có 34 tỉnh/thành được đánh dấu demo.

---

## 2. Kiểm kê hiện trạng

### Công nghệ và cấu trúc

| Thành phần | Hiện trạng quan sát được | Hệ quả cho thiết kế |
|---|---|---|
| Workspace | pnpm workspaces, Node.js 24, TypeScript 5.9 | Giữ nguyên monorepo và cách chia package. |
| Super Admin / Partner | `artifacts/washconnect`, React/Vite, Wouter, React Query | Cùng ứng dụng, route và navigation tách theo role. |
| Staff | `artifacts/smartwash`, React/Vite, Wouter | Dùng cùng API và dữ liệu với WashConnect. |
| Trải nghiệm khách hàng/doanh nghiệp | Cũng đang nằm trong SmartWash tại `/customer` và `/business` | Đây là điểm chưa khớp với cách hiểu “chỉ ba portal”; không tự xóa. |
| API | Express 5 trong `artifacts/api-server`, route modules theo domain, build bằng esbuild | Modular monolith hiện có; chưa phải các service độc lập. |
| Database | PostgreSQL qua Drizzle ORM; schema tập trung ở `lib/db/src/schema` | Nhiều domain đã có; cần mở rộng/migrate tương thích thay vì dựng database mới. |
| API contract | `lib/api-spec/openapi.yaml`; Orval sinh React Query client và Zod | OpenAPI là nguồn hợp đồng; một số API hiện có route `/v1`, một số route cũ chưa version. |
| Đăng nhập | Clerk cho production; RBAC và scope do ứng dụng kiểm tra trong API | Giữ Clerk hiện có. Chế độ phát triển vào portal một click là development-only. |
| Schema rollout | `pnpm --filter @workspace/db run push`; chưa thấy chuỗi migration đã version hóa | Thiết lập quy trình migration và rollback trước production. |

### Module/schema/API hiện có

- Tenancy: organization, partner, brand, location, region, province; location còn `legacy_branch_id`.
- Access control: app user, role, permission, role-permission, assignment, data scope và audit log. Scope hiện có thể là polymorphic `scope_type + scope_id`.
- Customer 360: customer business, department, member, business location, business vehicle, customer-vehicle link, plate history.
- Vehicle: hồ sơ xe, quan hệ khách hàng và lịch sử biển số; chưa thấy domain độc lập cho ANPR event, recognition review và provenance của dự đoán AI.
- Catalog/operations: wash services, branches, wash boxes, visits, wash orders, visit events, sessions, steps và operational finance (shifts, branch transactions, settlement terms, daily settlements).
- Program/package/commerce: loyalty programs và version/event history, service packages/branch scope, customer package entitlement, package ledger, voucher/redemption, membership benefits, sales order/lines, payment receipts/allocations, refund requests, payment ledger.
- Thiết bị: devices, device events và maintenance. Có thao tác mô phỏng trong development; không nên coi phản hồi giả lập là sự kiện hoàn tất rửa thật.
- API route modules hiện có: auth, tenancy, branches, customers, vehicles, operations, service catalog, packages, sales, wallet, membership, devices, operations finance, staff, reports/dashboard và các route vận hành liên quan.
- Portal hiện tại: Super Admin có các menu tenancy, gói/thanh toán, thiết bị, BI, access và operations; Partner có hồ sơ/địa điểm, thiết bị, BI và operations; Staff có ứng dụng SmartWash và route vận hành.

### Các khác biệt/rủi ro cần xử lý có kiểm soát

1. PK đang hỗn hợp: nhiều master tenancy và ACL dùng UUID, trong khi customer, vehicle, branch, service, visit, order, package/entitlement dùng serial/integer. API đã có cả ID số và UUID.
2. `locations` và `branches` cùng biểu diễn địa điểm một phần; `legacy_branch_id` là cầu nối, chưa phải mô hình thống nhất.
3. `users` vừa phục vụ khách hàng vừa có thể bị hiểu như user đăng nhập; target tách identity (`app_users`) khỏi customer/employee/business records.
4. API chưa đồng nhất versioning; không thể chuyển toàn bộ client cùng lúc.
5. Lịch sử ledger/operations có nhiều bảng riêng, nhưng audit trail và luồng transaction chưa bao phủ đồng đều mọi domain.
6. Menu UI đã vượt phạm vi API/DB ở một số domain; cần ghi trạng thái “đã có / một phần / chưa có” thay vì tạo nút thành công giả.

---

## 3. Mục tiêu, ranh giới và cấu trúc ứng dụng

```text
Super Admin Portal ─┐
Partner Portal ─────┼── React/Vite clients ── /api/v1 ── Express modular monolith
Staff Portal ───────┘                                  ├─ Identity & Access
                                                       ├─ Tenancy & Geography
                                                       ├─ Customer & Vehicle
                                                       ├─ Catalog & Programs
                                                       ├─ Packages & Entitlements
                                                       ├─ Visits & Wash Operations
                                                       ├─ Devices & Integrations
                                                       ├─ Payments & Finance
                                                       ├─ Workforce & Shifts
                                                       ├─ Incidents & Notifications
                                                       └─ Reporting
                                                               │
                                       PostgreSQL ──────────────┘
                                  shared master data / transactions
```

### Quy tắc modular monolith

- Mỗi domain sở hữu route, service, schema validation, database tables, permissions, audit events và tests của nó.
- Domain chỉ gọi service/domain khác qua interface nội bộ rõ ràng; không để UI hoặc module ghi trực tiếp vào bảng của domain khác.
- Một business transaction quan trọng dùng một transaction PostgreSQL và cùng correlation ID.
- Outbound integration chạy qua adapter và transactional outbox; không giữ transaction DB mở khi gọi mạng.
- Reporting đọc từ views/summaries được làm mới theo lịch hoặc event; báo cáo không được ghi ngược vào sổ cái.

### Quy tắc tenant và địa điểm

- `organization_id` xác định khách hàng doanh nghiệp vận hành nền tảng/nhóm.
- `partner_id` xác định quyền sở hữu/kinh doanh trong mạng lưới.
- `brand_id` là phạm vi thương hiệu, có thể liên kết nhiều partner qua bảng nối.
- `location_id` là cơ sở rửa thật; `branch_id` cũ chỉ dùng trong giai đoạn chuyển đổi.
- API lấy scope từ server-side access context, không tin `partner_id`, `location_id`, `user_id` do browser gửi lên nếu chưa kiểm tra quan hệ.
- Với bảng giao dịch, ghi scope tại thời điểm phát sinh và kiểm tra lại qua visit/order để tránh truy cập chéo tenant.

---

## 4. Ba portal, menu đích và ma trận quyền

| Portal | Menu mục tiêu | Scope dữ liệu mặc định |
|---|---|---|
| Super Admin | Dashboard; Organization; Partner/Brand; Location/Geography; Customer/Vehicle; ANPR; Service; Program/Package; Allocation/Wallet; Operations Monitor; Device; Payment; Finance/Settlement; Staff/Access; Reports/BI; Incidents; Configuration/Audit | Platform; chỉ thao tác nhạy cảm theo permission, phê duyệt kép hoặc quy tắc kiểm soát tương ứng. |
| Partner | Dashboard; Organization profile; Locations; Customers/Vehicles trong phạm vi được phép; Service/Program/Package; Package Sales/Allocation; Wallet/Entitlement; Wash Operations; Machines; Staff; Payments; Settlement; Reports; Incidents; Settings | Organization/partner/brand/location được gán. Mọi query list/detail/export phải áp scope ở backend. |
| Staff | Dashboard; Arrival/ANPR; Reception; Customer & Vehicle; Service; Package/Wallet; Wash Orders; Manual/Self/Automatic execution; QC/Rework; Handover/Exit; Payment/Cashier; Shift; Machine; Daily Report | Location và role được gán. Mặc định chỉ xem/ghi các visit, order, machine và shift của cơ sở đang làm. |

### RBAC đề xuất

Permission dạng `domain.action`, ví dụ `tenancy.read`, `visit.receive`, `order.create`, `entitlement.redeem`, `refund.approve`, `settlement.close`, `device.command`, `report.export`.

| Persona | Quyền | Không được phép |
|---|---|---|
| Platform Super Admin | Toàn platform; cấp role/scope; cấu hình hệ thống; phê duyệt nhạy cảm; đọc audit toàn mạng lưới | Không sửa/xóa ledger gốc; không tự phê duyệt giao dịch cần người phê duyệt độc lập. |
| Partner Admin/Manager | Quản lý partner/brand/location được cấp, hoạt động, catalog và đối soát theo policy | Không đọc/sửa đối tác khác; không cấp platform role; không truy cập location ngoài scope. |
| Location Manager | Ca, staff assignment, operations, device và báo cáo location được giao | Không thay đổi tổ chức/partner; không xem giao dịch location khác. |
| Receptionist | Tra cứu tối thiểu, tiếp nhận, tạo visit/order, đặt dịch vụ/package trong policy | Không sửa ledger, phê duyệt refund hoặc đóng settlement. |
| Technician | Nhận task, ghi nhận execution/checklist, machine status theo quyền | Không thu tiền, cấp package, chỉnh customer master hoặc xem báo cáo tài chính không cần thiết. |
| Cashier | Nhận payment, đóng ca, đối chiếu receipt tại location | Không xác minh giao dịch ngân hàng khi thiếu chứng từ; không tự duyệt refund do mình yêu cầu/xử lý. |

**Đề xuất bổ sung:** role là template permission; assignment gắn user + role + thời hạn; scope grant dùng FK cụ thể (`organization_id`, `partner_id`, `brand_id`, `location_id`) và CHECK chỉ một scope ID được đặt. Tránh polymorphic FK không thể kiểm tra bằng PostgreSQL. Permission quyết định “được làm gì”; scope quyết định “được làm trên dữ liệu nào”.

### UI screens và hành vi chung

Mỗi module trong menu có thể triển khai theo cùng bộ màn hình, chỉ hiện hành động người dùng được cấp quyền:

| Màn hình / trạng thái | Quy tắc thiết kế |
|---|---|
| Danh sách | Server-side cursor pagination, search có debounce, filter theo status/date/tenant/location và sort allowlist; filter được giữ trong URL để chia sẻ trong cùng scope. |
| Chi tiết | Summary + tab lịch sử/ledger/tài liệu; mọi con số có nguồn và thời điểm cập nhật; liên kết chỉ mở entity người dùng có quyền. |
| Tạo/sửa | Schema validation cùng API, field lỗi gần input; draft chỉ được sửa khi workflow cho phép; submit nhạy cảm có confirmation + reason. |
| Cấu hình | Preview phạm vi/eligibility/price/version trước publish; không sửa snapshot đã phát hành hoặc dùng trong giao dịch. |
| Workflow | State transition theo action endpoint; hiển thị trạng thái, actor, thời gian, bước tiếp theo và quyền đang thiếu. |
| Bulk action | Chỉ cho hành động có thể idempotent và có preview; số lượng/tác động rõ ràng; kết quả từng dòng, audit và giới hạn batch. Không bulk-delete financial/master references. |
| Export | Permission riêng, filter và tenant giống danh sách; audit user + report + range; async job khi dữ liệu lớn; file có expiry. |
| Loading/empty/error | Skeleton khi tải; empty state nêu lý do và action hợp lệ; retry chỉ cho lỗi tạm thời; validation và permission errors không bị biến thành fake success. |
| Permission state | 403 giải thích vai trò/scope cần thiết, không render action bị cấm; 404 dùng cho object ngoài phạm vi để tránh enumeration. |
| Notifications | Toast cho thao tác tức thời, notification inbox cho việc dài hạn/approval; dedupe key tránh gửi lặp. |

### Danh sách màn hình theo portal

| Portal | Danh sách/tra cứu | Chi tiết/tạo/cấu hình | Workflow/filters/actions |
|---|---|---|---|
| Super Admin | Organizations, partners, brands, locations/geography, customers, vehicles, services, programs, packages, sales/payments, entitlements, devices, staff/access, incidents, reports | Create/edit master; organization/partner/location profile; program/package draft & version; payment/refund detail; device/integration config; role/scope editor | Approval queue, location status, allocation, payment verification, refund approval, settlement close, maintenance, report/export, audit search; filter toàn mạng lưới nhưng có permission. |
| Partner | My organization, locations, customer/vehicle (policy-limited), services/programs/packages, allocations, operations, staff, payments/settlements, devices, incidents, reports | Partner/location profile; location service/config; own package sale/allocation; staff scope; payment/settlement statement | Filter theo own brand/location/date/status; assign task/staff; request adjustment; export own period; không có platform CRUD hoặc cross-partner search. |
| Staff | Arrival queue, visits, customers/vehicles, service/price, package/wallet, wash orders/tasks, machines, shifts, exceptions, daily report | Reception; visit/order detail; task checklist; QC/rework; handover/exit; cashier; shift open/close | Queue theo assigned location/model/status; plate/visit lookup; service select; entitlement reserve; start/finish/QC; collect/reconcile; incident create; no global master edit. |

---

## 5. ERD tổng thể

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ PARTNERS : owns
  PARTNERS ||--o{ LOCATIONS : operates
  PARTNERS ||--o{ PARTNER_BRANDS : assigned
  BRANDS ||--o{ PARTNER_BRANDS : licensed
  PROVINCES ||--o{ LOCATIONS : contains
  LOCATIONS ||--o{ LOCATION_WASH_MODELS : enables
  LOCATIONS ||--o{ EMPLOYEE_LOCATION_ASSIGNMENTS : staffs
  CUSTOMERS ||--o{ VEHICLE_OWNERSHIPS : owns
  VEHICLES ||--o{ VEHICLE_OWNERSHIPS : registered
  VEHICLES ||--o{ VEHICLE_PLATE_HISTORIES : plate_history
  ANPR_EVENTS ||--o{ VEHICLE_RECOGNITION_RESULTS : predicts
  VEHICLES o|--o{ VEHICLE_RECOGNITION_RESULTS : candidate
  LOCATIONS ||--o{ VEHICLE_VISITS : receives
  CUSTOMERS o|--o{ VEHICLE_VISITS : customer
  VEHICLES ||--o{ VEHICLE_VISITS : arrives
  VEHICLE_VISITS ||--o{ VEHICLE_RECEPTIONS : records
  VEHICLE_VISITS ||--o{ WASH_ORDERS : contains
  WASH_ORDERS ||--|{ WASH_ORDER_ITEMS : includes
  SERVICES ||--o{ WASH_ORDER_ITEMS : priced_as
  WASH_ORDERS ||--o{ PAYMENT_ALLOCATIONS : paid_by
  PAYMENT_TRANSACTIONS ||--o{ PAYMENT_ALLOCATIONS : allocated
  WASH_ORDERS ||--o{ WASH_TASKS : executed_by
  WASH_TASKS ||--o{ WASH_EXECUTION_LOGS : logs
  WASH_ORDERS ||--o{ WASH_QUALITY_CHECKS : checked
  WASH_ORDERS ||--o{ VEHICLE_HANDOVERS : handed_over
  VEHICLE_VISITS ||--o{ VEHICLE_EXITS : exits
  PROGRAMS ||--o{ PROGRAM_VERSIONS : versions
  PACKAGES ||--o{ PACKAGE_BENEFITS : defines
  CUSTOMERS ||--o{ CUSTOMER_PACKAGES : purchases
  PACKAGES ||--o{ CUSTOMER_PACKAGES : issued_as
  CUSTOMER_PACKAGES ||--o{ ENTITLEMENT_LEDGER : records
  CUSTOMER_PACKAGES ||--o{ ENTITLEMENT_RESERVATIONS : reserves
  SALES_ORDERS ||--o{ SALES_ORDER_ITEMS : contains
  SALES_ORDERS ||--o{ PAYMENT_TRANSACTIONS : receives
  PAYMENT_TRANSACTIONS ||--o{ PAYMENT_LEDGER : posts
  PARTNERS ||--o{ PARTNER_SETTLEMENTS : receives
  PARTNER_SETTLEMENTS ||--|{ PARTNER_SETTLEMENT_ITEMS : details
  APP_USERS ||--o{ USER_ROLE_ASSIGNMENTS : assigned
  ROLES ||--o{ ROLE_PERMISSIONS : grants
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : contains
  APP_USERS ||--o{ USER_SCOPE_GRANTS : scoped
  LOCATIONS ||--o{ MACHINES : hosts
  MACHINES ||--o{ MACHINE_EVENTS : reports
  MACHINES ||--o{ MACHINE_SESSIONS : operates
  FILE_ASSETS ||--o{ INCIDENT_ATTACHMENTS : attached
```

### ERD theo domain

```mermaid
erDiagram
  ORGANIZATION ||--o{ PARTNER : parent
  PARTNER ||--o{ LOCATION : operates
  PARTNER ||--o{ PARTNER_CONTRACT : contracts
  PARTNER ||--o{ PARTNER_COMMISSION_RULE : commission_policy
  PARTNER ||--o{ PARTNER_BRAND : brand_scope
  LOCATION ||--o{ LOCATION_ZONE : contains
  LOCATION_ZONE ||--o{ LOCATION_BAY : contains
  LOCATION_ZONE ||--o{ LOCATION_LANE : contains
  LOCATION ||--o{ SERVICE_LOCATION_AVAILABILITY : offers
  SERVICE ||--o{ SERVICE_LOCATION_AVAILABILITY : available_at
  SERVICE ||--o{ SERVICE_PRICE : prices
  SERVICE ||--o{ SERVICE_WORKFLOW : executed_by
  SERVICE ||--o{ SERVICE_VEHICLE_COMPATIBILITY : compatible
  PROGRAM ||--o{ PROGRAM_RULE : governed_by
  PROGRAM ||--o{ PROGRAM_ELIGIBILITY : applies_to
  PROGRAM ||--o{ PROGRAM_APPROVAL : approved_by
  PACKAGE ||--o{ PACKAGE_BENEFIT : grants
  PACKAGE ||--o{ PACKAGE_LOCATION_RULE : applies_at
  PACKAGE ||--o{ PACKAGE_PARTNER_RULE : sold_by
  PACKAGE ||--o{ PACKAGE_PURCHASE_ORDER : purchased_as
  CUSTOMER_PACKAGE ||--o{ PACKAGE_ALLOCATION : assigned_to
  CUSTOMER_PACKAGE ||--o{ PACKAGE_TRANSFER : transferred
  CUSTOMER_PACKAGE ||--o{ PACKAGE_RENEWAL : renewed
  CUSTOMER_PACKAGE ||--o{ PACKAGE_REFUND : refunded
  CUSTOMER_PACKAGE ||--o{ PACKAGE_REDEMPTION : redeemed
  WALLET ||--o{ WALLET_LEDGER : entries
  CUSTOMER ||--o{ WALLET : owns
```

```mermaid
erDiagram
  VISIT ||--o{ RECEPTION : receives
  VISIT ||--o{ WASH_ORDER : orders
  WASH_ORDER ||--o{ WASH_ORDER_ITEM : item
  WASH_ORDER ||--o{ WASH_TASK : task
  WASH_TASK ||--o{ TASK_ASSIGNMENT : assigned
  WASH_TASK ||--o{ TASK_CHECKLIST : checklist
  WASH_TASK ||--o{ EXECUTION_LOG : logged
  WASH_ORDER ||--o{ QUALITY_CHECK : quality
  QUALITY_CHECK ||--o{ REWORK_ORDER : fails_into
  VISIT ||--o{ VEHICLE_HANDOVER : handover
  VISIT ||--o{ VEHICLE_EXIT : exit
  SHIFT ||--o{ SHIFT_RECONCILIATION : reconciled
  VISIT ||--o{ FINANCIAL_LEDGER : revenue
  PARTNER ||--o{ PARTNER_COMMISSION : earns
  PARTNER_SETTLEMENT ||--o{ PARTNER_SETTLEMENT_ITEM : line
```

```mermaid
erDiagram
  MACHINE ||--o{ MACHINE_SESSION : runs
  MACHINE ||--o{ MACHINE_COMMAND : receives
  MACHINE ||--o{ MACHINE_EVENT : emits
  MACHINE ||--o{ MACHINE_ERROR_LOG : errors
  MACHINE ||--o{ MACHINE_MAINTENANCE_RECORD : serviced
  MACHINE ||--o{ MACHINE_MAINTENANCE_SCHEDULE : scheduled
  MACHINE_PROGRAM ||--o{ MACHINE_SESSION : selected
  INTEGRATION_CONFIG ||--o{ INTEGRATION_LOG : logs
  INTEGRATION_CONFIG ||--o{ WEBHOOK_SUBSCRIPTION : exposes
  WEBHOOK_SUBSCRIPTION ||--o{ WEBHOOK_DELIVERY_LOG : delivers
  ANPR_DEVICE ||--o{ ANPR_EVENT : captures
  ANPR_EVENT ||--o{ RECOGNITION_REVIEW_TASK : reviewed
  ANPR_EVENT ||--o{ RECOGNITION_LOG : audited
  APP_USER ||--o{ AUDIT_LOG : acts
  APP_USER ||--o{ NOTIFICATION : receives
  INCIDENT_TICKET ||--o{ INCIDENT_COMMENT : discusses
  INCIDENT_TICKET ||--o{ INCIDENT_RESOLUTION_HISTORY : resolves
```

---

## 6. Ánh xạ 23 domain yêu cầu với dự án hiện tại

`Có` = có nền tảng dùng lại; `Một phần` = có entity/route nhưng chưa đủ vòng đời; `Thiếu` = thiết kế mới. Các tên đích bên dưới là logical model; nhiều tên có thể được hợp nhất nếu đã có bảng tương đương.

| # | Domain và bảng yêu cầu | Hiện trạng tương ứng | Trạng thái / phần cần thiết kế |
|---|---|---|---|
| 01 | Organization & Partner: organizations, organization_types, organization_hierarchies, organization_documents, organization_contacts, partners, partner_types, partner_contracts, partner_documents, partner_brands, brands, partner_commission_rules, partner_status_histories | `organizations`, `partners`, `brands`, `partner_brands`, route tenancy | Một phần: thêm types, hợp đồng/tài liệu/liên hệ, hierarchy/status history, commission rules có hiệu lực. |
| 02 | Location: locations, location_types, wash_models, location_wash_models, location_operating_hours, location_zones, location_bays, location_lanes, location_status_histories | `locations`, legacy `branches`, `wash_boxes`, devices | Một phần: chuẩn hóa location, model, giờ hoạt động, zone/bay/lane và lịch sử trạng thái. |
| 03 | Geography: countries, provinces, districts, wards, addresses, geographic_boundaries | `regions`, `provinces`, địa chỉ trên một số master | Một phần: quốc gia/tỉnh đã có một phần; district/ward/address chuẩn và boundary chưa đầy đủ. |
| 04 | Customer & Enterprise: customers, customer_enterprises, customer_addresses, customer_consents, enterprise_departments, enterprise_employees | `users`, `customer_businesses`, departments/members/locations | Một phần: tách customer domain khỏi app identity; thêm consent/address và lịch sử doanh nghiệp. |
| 05 | Vehicle: vehicles, category/type/brand/model/color/energy/dimensions, ownerships, plate histories, classification logs | `vehicles`, links, business vehicles, plate history | Một phần: thêm taxonomy cấu hình, ownership lịch sử và classification provenance. |
| 06 | ANPR & AI: anpr_devices, anpr_events, recognition_results, review_tasks, logs | devices, visit/vehicle plate workflows | Thiếu domain độc lập; không tự ghi prediction đè vào verified vehicle. |
| 07 | Service Catalog: services/categories/types/addons/prices/histories/compatibility/location/workflows/checklists | `wash_services`, service catalog routes | Một phần: có service/pricing; chuẩn hóa version giá, availability, compatibility, workflow/checklist template. |
| 08 | Program: programs/categories/types/benefits/rules/eligibilities/partner/location/vehicle/customer/service/channel/schedules/approvals/versions | loyalty programs, program versions/events và sales eligibility | Một phần: có lõi program; chuẩn hóa relation/rule/approval/schedule thay JSON mơ hồ. |
| 09 | Service Package: packages/categories/types/benefits/rules/prices/history/eligibility/compatibility/scope/sales/orders/customer/vehicle/corporate packages/allocations/transfers/renewals/refunds | service packages, package benefits snapshot, branch scope, entitlements, vouchers/redemptions, sales/refunds | Một phần: hoàn thiện ownership, allocations/transfers/renewals, benefit balance/redemption và price history. |
| 10 | Wallet & Entitlement: wallets, wallet_ledger, package_entitlements, reservations, redemptions, entitlement_ledger, adjustment requests | customer package entitlements, package ledger, transactions | Một phần: gộp quy tắc bằng ledger có idempotency/reservation; tách cash wallet khỏi entitlement. |
| 11 | Visit & Reception: vehicle_visits, receptions, events, status histories | `wash_visits`, `wash_visit_events`, operations route | Một phần: thêm reception record/status history chuẩn và chuỗi arrival/exit. |
| 12 | Wash Orders & Execution: wash_orders/items/entitlements/status, tasks/assignments/checklists/logs | `wash_orders`, `wash_sessions`, `service_steps`, operations | Một phần: nhiều order mỗi visit; task/assignment/checklist; idempotent entitlement reservation. |
| 13 | QC & Handover: quality_checks, rework_orders, handovers, handover_photos | operational transitions/photos not a complete domain | Thiếu/partial: QC criteria, fail/rework, photo consent/retention. |
| 14 | Vehicle Exit: exits, validations, closure records | visit/order closing transitions | Thiếu domain: exit recognition, open balance/keys/vehicle validation and closure snapshot. |
| 15 | Machine & Device: machine catalog/program/compatibility/sessions/commands/events/maintenance/errors | `devices`, device events/maintenance, wash boxes/sessions | Một phần: add adapter abstraction, command acknowledgements vs verified completion events, catalogs. |
| 16 | Sales & Payment: orders/items, methods/gateways, transactions/allocations/webhooks/reconciliation, refunds/deposits/AR/invoices | commercial orders, receipts, allocations, refunds, payment ledger; older transactions | Một phần: add gateway event verification/reconciliation, deposits/AR/invoice; map duplicate transaction semantics. |
| 17 | Finance & Settlement: commissions, partner settlements/items, ledger, adjustments | branch transactions, settlement terms, daily settlements, payment ledger | Một phần: partner period statement/commission and adjustment workflow not yet end-to-end; target adds a journal header to balance postings. |
| 18 | Staff & Shift: employees/types/positions/skills/location assignments/shifts/employee shifts/task assignments/reconciliations | app users/roles/scopes, operations shifts and cash transactions | Một phần: separate employee employment profile from login, schedule/assignment and close reconciliation. |
| 19 | RBAC: users, roles, permissions, role permissions, assignments, scopes, login histories, security events | app_users, roles, permissions, assignments, scopes, audit logs | Một phần: existing ACL usable; add security/login events, FK-safe scope grants and row-level tests. |
| 20 | Exception & Incident: operation_exceptions, types, tickets/comments/attachments/resolution history | support/alerts/device events | Một phần: unify support and operational exceptions with ownership/SLA workflow. |
| 21 | Notification & Audit: notifications/templates/preferences/audit_logs | alerts and audit logs | Một phần: unify delivery preference/template; audit coverage and retention. |
| 22 | File & Integration: file_assets/configs/logs/API clients/webhooks/delivery logs | device event JSON, existing app integrations | Thiếu/partial: secure file metadata, secret references, adapter health, transactional outbox and delivery/retry history. |
| 23 | BI: reporting views and daily partner/location/service/package/visit/machine/staff summaries | dashboard/report queries and BI modules | Một phần: define dimensions, refresh cursor/lag, reconciliation to ledgers; materialize only at justified volume. |

---

## 7. Quy ước schema PostgreSQL và data dictionary

### 7.1 Quy ước dùng chung

| Quy ước | Thiết kế đích |
|---|---|
| PK | `id UUID PRIMARY KEY DEFAULT gen_random_uuid()` cho bảng mới. Legacy ID số được giữ trong giai đoạn tương thích; không tái sử dụng ID. |
| FK | UUID FK có tên rõ, `ON DELETE RESTRICT` cho master/tài chính, `CASCADE` chỉ cho quan hệ phụ thuộc an toàn, `SET NULL` cho actor đã bị ẩn danh. |
| Tiền | `NUMERIC(18,2)` cùng `currency CHAR(3)`; không dùng float/double. Tiền VND thường làm tròn đến đơn vị nhưng lưu scale 2 để tương thích phân bổ. |
| Timestamp | `TIMESTAMPTZ NOT NULL DEFAULT now()`, app/API làm việc UTC. Lưu `location.time_zone` để tính ngày nghiệp vụ/chốt ca. |
| Kiểu mặc định | Mã/tên/lý do là `TEXT` có giới hạn ở API; cờ là `BOOLEAN`; bộ đếm là `INTEGER`; mã định danh ngoài là `TEXT`; field `*_at` là `TIMESTAMPTZ`, `*_date` là `DATE`, `*_time` là `TIME`. |
| Status | `TEXT` với CHECK hoặc PostgreSQL enum được version hóa. Chuyển trạng thái qua service, không cho UI ghi tùy ý. |
| Audit columns | `created_at`, `created_by`, `updated_at`, `updated_by`, `row_version`; không ghi PII/secret vào JSON audit. |
| Idempotency | Unique `(tenant scope, idempotency_key)` cho payment, allocation, redemption, transfer, command, webhook; giữ response hash/status để replay an toàn. |
| Tenant | Giao dịch lưu `organization_id`, `partner_id`, `location_id` theo khả năng xác định tại lúc ghi; FK và consistency checks bảo đảm chúng cùng cây tenant. |
| Xóa | Master có giao dịch liên quan chuyển `archived`/`inactive`; ledger/audit/event không hard-delete. |
| JSONB | Chỉ dùng snapshot, provider payload đã lọc secret, AI raw evidence có retention; dữ liệu truy vấn thường xuyên được normalize/index riêng. |
| Index | FK, tenant + created_at, status + due/expiry, normalized plate + active/open predicate, unique idempotency, queue ordering. Thêm composite index theo query đã đo. |
| Ràng buộc số | `amount >= 0`, `quantity > 0`, `remaining_quantity >= 0`, `effective_to > effective_from`, và `expires_at > valid_from` nếu có. |

### 7.2 Data dictionary — Organization, Location, Geography

Các bảng catalog/type dùng cấu trúc chung `id UUID PK, code TEXT UNIQUE, name TEXT, description TEXT NULL, status TEXT CHECK, sort_order INT`; có `created_at/updated_at`.

| Bảng | Cột dữ liệu chính (ngoài audit columns) | PK/FK, unique/check/index |
|---|---|---|
| `organizations` | `code TEXT`, `name TEXT`, `organization_type_id UUID`, `tax_code TEXT NULL`, `status TEXT` | PK `id`; FK type; unique code/tax_code khi không null; index status. |
| `organization_types` | `code`, `name`, `status` | PK; unique code. |
| `organization_hierarchies` | `parent_organization_id UUID`, `child_organization_id UUID`, `relation_type TEXT`, `effective_from/to TIMESTAMPTZ` | FKs organization; unique cặp + relation; không cho parent=child; index child. |
| `organization_documents` | `organization_id UUID`, `file_asset_id UUID`, `document_type TEXT`, `document_no TEXT`, `issued_at/expires_at DATE`, `status` | FKs org/file; expiry index. |
| `organization_contacts` | `organization_id UUID`, `contact_type`, `name`, `email`, `phone`, `is_primary BOOL` | FK org; index org/type; không lưu contact nhạy cảm vào audit. |
| `partners` | `organization_id UUID`, `partner_type_id UUID`, `code`, `legal_name`, `display_name`, `tax_code`, `status` | FK org/type; unique code; index organization/status. |
| `partner_types` | catalog columns | PK; unique code. |
| `partner_contracts` | `partner_id UUID`, `contract_no`, `starts_at/ends_at DATE`, `terms JSONB`, `file_asset_id UUID NULL`, `status` | FK partner/file; unique contract no; check end>start; index partner/status/date. |
| `partner_documents` | `partner_id UUID`, `file_asset_id UUID`, `document_type`, `expires_at DATE`, `status` | FKs partner/file; index expiry/status. |
| `brands` | `code`, `name`, `logo_file_id UUID NULL`, `status` | PK; unique code. |
| `partner_brands` | `partner_id UUID`, `brand_id UUID`, `license_no`, `effective_from/to`, `status` | FKs; unique partner/brand/effective_from; check dates. |
| `partner_commission_rules` | `partner_id UUID`, `location_id UUID NULL`, `service_id UUID NULL`, `rule_type`, `rate NUMERIC(7,4)`, `fixed_amount NUMERIC(18,2)`, `effective_from/to`, `priority`, `status` | FKs; exactly one eligible scope policy; check rate range/date; lookup partner + effective window. |
| `partner_status_histories` | `partner_id UUID`, `from_status`, `to_status`, `reason`, `actor_user_id UUID`, `changed_at TIMESTAMPTZ` | FKs; append-only; index partner/time. |
| `locations` | `partner_id UUID NULL`, `brand_id UUID NULL`, `province_id UUID`, `location_type_id UUID`, `code`, `name`, `time_zone`, `address_id UUID`, `legacy_branch_id BIGINT NULL`, `status` | FKs; unique code within partner; legacy branch unique; index partner/status and province. |
| `location_types` | catalog columns | PK; unique code. |
| `wash_models` | `code`, `name`, `description`, `status` | PK; unique code. Codes include manual/self-service/automatic. |
| `location_wash_models` | `location_id UUID`, `wash_model_id UUID`, `enabled`, `config JSONB` | FKs; unique pair; index model. |
| `location_operating_hours` | `location_id UUID`, `weekday SMALLINT`, `opens_at/closes_at TIME`, `valid_from/to DATE`, `closed BOOL` | FK; check weekday 0..6 and end/start; index location/weekday. |
| `location_zones` | `location_id UUID`, `code`, `name`, `zone_type`, `status` | FK; unique location/code. |
| `location_bays` | `zone_id UUID`, `code`, `wash_model_id UUID`, `status` | FKs; unique zone/code. |
| `location_lanes` | `zone_id UUID`, `code`, `wash_model_id UUID`, `status` | FKs; unique zone/code. |
| `location_status_histories` | `location_id UUID`, `from_status`, `to_status`, `reason`, `actor_user_id`, `changed_at` | FKs; append-only index location/time. |
| `countries` | `iso2 CHAR(2)`, `iso3 CHAR(3)`, `name`, `status` | PK; unique ISO codes. |
| `regions` | `country_id UUID`, `code`, `name`, `status` | FK country; unique country/code. |
| `provinces` | `country_id UUID`, `region_id UUID NULL`, `code`, `name`, `administrative_level`, `effective_from/to DATE`, `status` | FKs; unique code per source/effective period; index parent/name. |
| `districts` | `province_id UUID`, `code`, `name`, `effective_from/to`, `status` | FK province; unique source code/effective period. |
| `wards` | `district_id UUID`, `code`, `name`, `effective_from/to`, `status` | FK district; unique source code/effective period. |
| `addresses` | `country_id`, `province_id`, `district_id`, `ward_id`, `street`, `postal_code`, `latitude/longitude NUMERIC(9,6) NULL`, `geocode_source` | FKs; coordinate bounds check; index geography. |
| `geographic_boundaries` | `province_id UUID NULL`, `district_id UUID NULL`, `ward_id UUID NULL`, `source`, `boundary_version`, `geometry GEOGRAPHY(MULTIPOLYGON,4326)`, `valid_from/to` | Exactly one province/district/ward FK; unique unit/source/version; GiST geometry index. Dùng PostGIS nếu đã bật extension và được duyệt. |

### 7.3 Data dictionary — Customer, Enterprise, Vehicle, ANPR

| Bảng | Cột dữ liệu chính | PK/FK, unique/check/index |
|---|---|---|
| `customers` | `customer_no`, `customer_type`, `display_name`, `legal_name NULL`, `email NULL`, `phone NULL`, `status`, `source` | PK UUID; unique customer_no; normalized phone/email index; loại `individual/business`. |
| `customer_enterprises` | `customer_id UUID`, `tax_code`, `billing_address_id UUID`, `credit_limit NUMERIC(18,2)`, `payment_terms_days INT`, `status` | FK customers; unique customer_id/tax_code; check credit >=0. |
| `customer_addresses` | Customer/address details, `address_type`, `is_default`, created/updated timestamps | FK to customer; type is home/billing/work/other; partial unique một default mỗi loại/customer. |
| `customer_consents` | `customer_id`, `purpose`, `policy_version`, `decision`, `source`, `actor_id`, `previous_consent_id`, `occurred_at` | FK customer and prior event; grant/deny/withdraw are append-only events; index customer/purpose/time. |
| `enterprise_departments` | `enterprise_id UUID`, `code`, `name`, `parent_department_id UUID NULL`, `status` | FKs; unique enterprise/code; disallow self-parent. |
| `enterprise_employees` | `enterprise_id UUID`, `customer_id UUID NULL`, `app_user_id UUID NULL`, `employee_no`, `department_id UUID`, `status`, `valid_from/to` | FKs; unique enterprise/employee_no; check date; identity is not customer login. |
| `vehicle_categories` | `code`, `name`, `status` | PK; seed codes motorcycle/car/commercial/bus/special/other/unknown. |
| `vehicle_types` | `category_id UUID`, `code`, `name`, `dimensions JSONB NULL`, `status` | FK category; unique category/code. |
| `vehicle_brands` | `code`, `name`, `country_code`, `status` | PK; unique code. |
| `vehicle_models` | `vehicle_brand_id UUID`, `code`, `name`, `category_id UUID`, `model_year_from/to`, `status` | FKs; unique brand/code/category. |
| `vehicle_colors` | `code`, `name`, `hex_color`, `status` | PK; unique code; hex check. |
| `vehicle_energy_types` | `code`, `name`, `status` | PK; unique code. |
| `vehicles` | `vehicle_no`, `category_id UUID`, `type_id UUID`, `brand_id/model_id/color_id/energy_type_id UUID NULL`, `plate_current`, `normalized_plate`, `dimensions JSONB NULL`, `verified_at/by`, `status` | PK UUID; unique normalized active plate policy; FK taxonomy; never use plate as PK. |
| `vehicle_dimensions` | `vehicle_id UUID`, `length_mm/width_mm/height_mm INT NULL`, `source`, `verified_at` | FK vehicle; positive dimensions check; history may use effective dates. |
| `vehicle_ownerships` | `vehicle_id UUID`, `customer_id UUID`, `ownership_type`, `valid_from/to`, `verified_by`, `status` | FKs; index vehicle/current customer; no overlapping active primary ownership. |
| `vehicle_plate_histories` | `vehicle_id UUID`, `plate`, `normalized_plate`, `valid_from/to`, `source`, `verified_by` | FK vehicle; unique active normalized plate per policy; index normalized/effective range. |
| `vehicle_classification_logs` | `vehicle_id UUID NULL`, `recognition_result_id UUID NULL`, `predicted_category/type/brand/model/color`, `confidence NUMERIC(6,5)`, `accepted`, `reviewer_id`, `created_at` | FKs; confidence 0..1; append-only. Prediction cannot overwrite verified fields automatically. |
| `anpr_devices` | `location_id UUID`, `device_id UUID`, `lane_id UUID NULL`, `provider`, `external_device_key`, `status` | FKs; unique provider/external key; location/status index. |
| `anpr_events` | `anpr_device_id UUID`, `captured_at`, `plate_raw`, `plate_normalized`, `image_asset_id UUID NULL`, `provider_event_id`, `payload JSONB`, `processing_status` | FKs; unique provider/event; index location/time and plate/time; raw payload retention. |
| `vehicle_recognition_results` | `anpr_event_id UUID`, `model_name/version`, `predicted fields`, `confidence JSONB`, `candidate_vehicle_id UUID NULL`, `decision`, `reviewed_by/at` | FK event/vehicle; immutable model output, separate human decision. |
| `recognition_review_tasks` | `anpr_event_id UUID`, `assigned_to UUID NULL`, `priority`, `status`, `due_at`, `resolved_at` | FKs; queue index location/status/priority/due. |
| `recognition_logs` | `anpr_event_id UUID`, `action`, `actor_id UUID NULL`, `details JSONB`, `occurred_at` | FK event; append-only and retention-limited. |

### 7.4 Data dictionary — Service, Program, Package, Wallet, Entitlement

| Bảng | Cột dữ liệu chính | PK/FK, unique/check/index |
|---|---|---|
| `service_categories` / `service_types` | `parent_id UUID NULL`, `code`, `name`, `description`, `status` | Parent/category FK; unique code; check self-parent. |
| `services` | `code`, `category_id UUID`, `type_id UUID`, `name`, `description`, `base_duration_minutes`, `status`, `version` | FK catalogs; unique code/version; index status. |
| `service_addons` | `service_id UUID`, `addon_service_id UUID`, `required`, `quantity_limit` | FKs services; unique pair; positive quantity. |
| `service_prices` | `service_id UUID`, `location_id UUID NULL`, `partner_id UUID NULL`, `vehicle_type_id UUID`, `wash_model_id UUID`, `currency`, `amount NUMERIC(18,2)`, `valid_from/to`, `status` | FKs; no overlapping active same scope/vehicle/model; price index by scope/date. |
| `service_price_histories` | `service_price_id UUID`, `old/new amount`, `changed_by`, `reason`, `changed_at` | FK price; append-only. |
| `service_vehicle_compatibilities` | `service_id UUID`, `vehicle_category_id/type_id UUID`, `wash_model_id UUID`, `machine_type_id UUID NULL`, `required_staff SMALLINT`, `duration_minutes INT` | FKs; unique service/category/type/model; checks positive duration/staff. |
| `service_location_availability` | `service_id UUID`, `location_id UUID`, `enabled`, `valid_from/to`, `reason` | FKs; unique service/location/effective start. |
| `service_workflows` | `service_id UUID`, `version`, `steps JSONB`, `active_from/to`, `status` | FK service; unique service/version; JSON schema validated in API. |
| `service_checklist_templates` / `service_checklist_items` | template: `service_id UUID`, `version`, `title`, `status`; item: `template_id UUID`, `code`, `label`, `required`, `sort_order` | FKs; unique service/version and template/code. |
| `programs` | `code`, `name`, `program_type`, `starts_at/ends_at`, `status`, `version`, `created_by`, `submitted_by`, `approved_by`, `published_at` | PK; unique code/version; end>start; submitter != approver; index status/window. |
| `program_categories` / `program_types` | `code`, `name`, `status` | Catalog PK, unique code. |
| `program_benefits` | `program_id UUID`, `benefit_type`, `benefit_code`, `value NUMERIC(18,2) NULL`, `quantity INT NULL`, `rules JSONB` | FK program; unique program/code; values nonnegative. |
| `program_rules` | `program_id UUID`, `rule_type`, `expression JSONB`, `priority`, `status` | FK; rule versioned with program; rules validated against allowlist. |
| `program_eligibilities` | `program_id UUID`, `customer_type/category/service/channel`, `min_visits`, `conditions JSONB` | FK; indexes by program and eligibility dimensions. |
| `program_partners` / `program_locations` | `program_id UUID`, `partner_id/location_id UUID`, `starts_at/ends_at`, `status` | FKs; unique scope pair; location must belong to partner if both specified. |
| `program_vehicle_eligibilities` | `program_id UUID`, `vehicle_category_id/type_id UUID` | FKs; unique program/vehicle tuple. |
| `program_customer_eligibilities` | `program_id UUID`, `customer_id UUID NULL`, `customer_type`, `enterprise_id UUID NULL` | FKs; unique targeted customer/program. |
| `program_service_eligibilities` / `program_sales_channels` | `program_id UUID`, `service_id UUID` or `channel_code TEXT` | FK program/service; unique pair. |
| `program_schedules` | `program_id UUID`, `weekday`, `start_time/end_time`, `time_zone`, `valid_from/to` | FK; weekday/time/date checks. |
| `program_approvals` | `program_id UUID`, `version`, `action`, `actor_id UUID`, `note`, `created_at` | FK; append-only; creator/submitted actor cannot approve same version. |
| `program_versions` | `program_id UUID`, `version`, `snapshot JSONB`, `created_by`, `created_at` | FK; unique program/version; immutable. |
| `packages` | `code`, `name`, `category_id/type_id UUID`, `commerce_type`, `description`, `status`, `version` | Unique code/version; no in-place term changes after sale. |
| `package_categories` / `package_types` | `code`, `name`, `status` | Catalog PK, unique code. |
| `package_benefits` | `package_id UUID`, `benefit_type`, `benefit_code`, `name`, `quantity`, `unit`, `service_id UUID NULL`, `value NUMERIC(18,2) NULL`, `rules JSONB` | FK; unique package/version/code; quantity/value checks. |
| `package_benefit_rules` | `package_benefit_id UUID`, `rule_type`, `expression JSONB`, `status` | FK; versioned and validated. |
| `package_prices` / `package_price_histories` | price: `package_id UUID`, `currency`, `amount`, `valid_from/to`, `channel`; history: old/new amount, actor/reason/time | FK; no overlapping price per package/currency/channel; history append-only. |
| `package_eligibilities` | `package_id UUID`, `customer_type`, `conditions JSONB`, `valid_from/to` | FK; index customer type/window. |
| `package_vehicle_compatibilities` | `package_id UUID`, `vehicle_category_id/type_id UUID`, `wash_model_id UUID NULL` | FKs; unique scope tuple. |
| `package_location_rules` / `package_partner_rules` | `package_id UUID`, `location_id/partner_id UUID`, `rule_mode`, `valid_from/to` | FKs; unique package/scope/rule mode. |
| `package_customer_rules` / `package_service_rules` | `package_id UUID`, customer type/customer UUID or `service_id UUID`, `rule_mode` | FKs; unique normalized scope tuple. |
| `package_sales` | `package_id UUID`, `sales_order_id UUID`, `customer_id UUID`, `channel`, `quantity`, `sold_at` | FKs; index package/time and customer/time. |
| `package_purchase_orders` | `sales_order_id UUID`, `package_id UUID`, `quantity`, `price_snapshot JSONB` | FKs; unique order/package line. |
| `customer_packages` | `customer_id UUID`, `package_id UUID`, `vehicle_id UUID NULL`, `corporate_id UUID NULL`, `source_order_id UUID`, `valid_from/to`, `status`, `snapshot JSONB` | FKs; exactly one ownership mode per policy; index customer/status/expiry. |
| `vehicle_packages` / `corporate_packages` | package entitlement ID + vehicle or enterprise; effective period/status | FKs; one active assignment per entitlement/target. |
| `package_allocations` | `customer_package_id UUID`, `target_type`, target customer/vehicle/enterprise/department/employee IDs, `quantity`, `status`, `idempotency_key` | FK; one target mode; unique idempotency; quantity >=0. |
| `package_transfers` | `customer_package_id UUID`, `from_customer_id`, `to_customer_id`, `quantity`, `status`, requested/approved actors and timestamps | FKs; self-transfer forbidden; reservation/ledger in same transaction. |
| `package_renewals` | old/new entitlement UUID, `renewed_at`, `price`, `status`, `order_id` | FKs; idempotent source order. |
| `package_refunds` | entitlement/order UUID, requested amount, reason, decision/processor actors, `status`, `processed_at` | FKs; two-person approval for threshold policy; immutable state events. |
| `wallets` | `owner_type`, `customer_id/enterprise_id UUID`, `currency`, `status`, `balance_cache NUMERIC(18,2)` | FKs, one owner; cached balance reconciles to ledger. |
| `wallet_ledger` | `wallet_id UUID`, `entry_type`, `amount`, `balance_after`, `source_type/id`, `idempotency_key`, `reversal_of UUID NULL` | FK; unique idempotency; append-only; no negative unless credit policy explicitly allows. |
| `package_entitlements` | `customer_package_id UUID`, `benefit_code`, `granted_quantity`, `remaining_quantity`, `valid_from/to`, `status` | FK; unique entitlement/benefit; remaining >=0. |
| `entitlement_reservations` | `package_entitlement_id UUID`, `wash_order_id UUID`, `quantity`, `status`, `expires_at`, `idempotency_key` | FKs; unique order/benefit; reservation/expiry checks. |
| `package_redemptions` | `entitlement_reservation_id UUID`, `visit_id UUID`, `location_id UUID`, `quantity`, `redeemed_at`, `actor_id` | FKs; unique reservation; location scope check. |
| `entitlement_ledger` | `package_entitlement_id UUID`, `action`, `quantity_delta`, `balance_after`, `source_type/id`, `reason`, `idempotency_key`, `reversal_of UUID NULL` | FK; unique idempotency; append-only; balance nonnegative. |
| `wallet_adjustment_requests` | `wallet_id UUID`, `amount`, `reason`, requester/reviewer, `status`, `processed_at` | FK; requester != approver; adjustment creates ledger entry. |

### 7.5 Data dictionary — Visits, Wash Execution, QC, Exit

| Bảng | Cột dữ liệu chính | PK/FK, unique/check/index |
|---|---|---|
| `vehicle_visits` | `visit_no`, `location_id`, `customer_id NULL`, `vehicle_id`, `arrival_at`, `source`, `status`, `closed_at`, `created_by` | FKs; unique visit_no; partial unique normalized vehicle/location while open; index location/status/arrival. |
| `vehicle_receptions` | `visit_id`, `plate_observed`, `odometer NULL`, `condition_notes`, `consent_id NULL`, `received_by`, `received_at` | FK visit; unique visit/reception version. |
| `vehicle_visit_events` | `visit_id`, `event_type`, `from_status/to_status`, `actor_id`, `payload`, `occurred_at`, `idempotency_key` | FK; unique event key; append-only. |
| `vehicle_visit_status_histories` | `visit_id`, `from_status/to_status`, `reason`, `actor_id`, `changed_at` | FK; append-only. |
| `wash_orders` | `visit_id`, `order_no`, `status`, `currency`, `subtotal`, `discount`, `total`, `balance_due`, `price_snapshot`, `created_by`, `completed_at` | FK visit; unique order_no; nonnegative total; index visit/status. One visit may have multiple orders. |
| `wash_order_items` | `wash_order_id`, `service_id NULL`, `package_id NULL`, `description_snapshot`, `quantity`, `unit_price`, `discount`, `total`, `eligibility_snapshot` | FK order; exactly one product source; quantity>0; index order. |
| `wash_order_entitlements` | `wash_order_id`, `package_entitlement_id`, `reservation_id`, `quantity`, `status` | FKs; unique order/reservation; reservation released or consumed in same workflow. |
| `wash_order_status_histories` | `wash_order_id`, `from_status/to_status`, `actor_id`, `reason`, `changed_at` | FK; append-only. |
| `wash_tasks` | `wash_order_id`, `service_workflow_version`, `location_id`, `wash_model_id`, `sequence`, `status`, `planned_start/end`, `actual_start/end` | FKs; unique order/sequence; queue index location/status/planned start. |
| `wash_task_assignments` | `wash_task_id`, `employee_id`, `assigned_by`, `assigned_at`, `unassigned_at`, `status` | FKs; active assignment index task/employee. |
| `wash_task_checklists` | `wash_task_id`, `checklist_item_id`, `result`, `note`, `photo_asset_id`, `completed_by/at` | FKs; unique task/item/run; required items must complete before step transition. |
| `wash_execution_logs` | `wash_task_id`, `event_type`, `actor_id`, `machine_session_id NULL`, `payload`, `occurred_at`, `idempotency_key` | FKs; unique idempotency; immutable. |
| `wash_quality_checks` | `wash_order_id`, `visit_id`, `template_version`, `result`, `checked_by`, `checked_at`, `notes` | FKs; result pass/fail; fail requires rework or authorized waiver. |
| `wash_rework_orders` | `quality_check_id`, `wash_order_id`, `reason`, `status`, `assigned_to`, `opened_at`, `closed_at` | FKs; unique open rework/check; index location/status. |
| `vehicle_handovers` | `visit_id`, `wash_order_id`, `handed_to_name`, `verified_by`, `condition_acknowledged`, `handed_over_at` | FKs; close prerequisites enforced in service. |
| `vehicle_handover_photos` | `handover_id`, `file_asset_id`, `photo_type`, `captured_at`, `consent_reference` | FKs; retention and access audit. |
| `vehicle_exits` | `visit_id`, `vehicle_id`, `location_id`, `observed_plate`, `exit_at`, `method`, `confirmed_by`, `status` | FKs; one accepted exit per visit; index location/time. |
| `vehicle_exit_validations` | `vehicle_exit_id`, `validation_type`, `result`, `detail`, `checked_at` | FK; e.g. open order, payment due, handover not complete, plate mismatch. |
| `visit_closure_records` | `visit_id`, `closed_by`, `closed_at`, `final_order_ids UUID[]`, `financial_snapshot JSONB`, `closure_reason` | FK; unique visit; only service may close after all blockers resolved. |

### 7.6 Data dictionary — Machine, Payment, Finance, Workforce

| Bảng | Cột dữ liệu chính | PK/FK, unique/check/index |
|---|---|---|
| `machine_types` / `machine_brands` / `machine_models` | catalog refs, `code`, `name`, `protocol_family`, `status` | Unique codes; protocol is adapter key, not assumed universal. |
| `wash_machines` | `location_id`, `bay_id/lane_id NULL`, `machine_type_id`, `brand_id`, `model_id`, `serial_no`, `external_key`, `status`, `mode` | FKs; unique external key; index location/status. |
| `machine_programs` | `machine_model_id`, `code`, `name`, `duration_seconds`, `vehicle_compatibility JSONB`, `status` | FK; unique model/code. |
| `machine_vehicle_compatibilities` | `machine_id/model_id`, `vehicle_category_id/type_id`, `enabled`, `reason` | FKs; unique compatibility tuple. |
| `machine_sessions` | `machine_id`, `wash_task_id`, `program_id`, `command_id`, `started_at`, `ended_at`, `completion_source`, `status`, `telemetry_summary JSONB` | FKs; one active session per machine; completion only from verified event or approved manual confirmation. |
| `machine_commands` | `machine_id`, `command_type`, `request_id`, `payload`, `requested_by`, `requested_at`, `acknowledged_at`, `result`, `status`, `expires_at` | FK; unique request_id; signed/replay-protected. |
| `machine_events` | `machine_id`, `provider_event_id`, `event_type`, `occurred_at`, `payload`, `verified`, `dedupe_key` | FK; unique provider/dedupe key; index machine/time. |
| `machine_maintenance_records` / `machine_maintenance_schedules` | machine + work, provider/technician, due/complete, result/status | FK; indexes machine/status/due. |
| `machine_error_logs` | `machine_id`, `error_code`, `severity`, `opened_at`, `resolved_at`, `event_id` | FKs; unresolved index location/severity/time. |
| `payment_methods` / `payment_gateways` | `code`, `name`, `method_type`, `provider`, `capabilities JSONB`, `status` | Unique code; no credentials in row/document. |
| `sales_orders` | `order_no`, `customer_id`, `enterprise_id NULL`, `partner_id/location_id NULL`, `channel`, `currency`, `subtotal`, `discount`, `total`, `paid`, `due`, `status`, `idempotency_key`, `terms_snapshot` | FKs; unique order/idempotency; amounts nonnegative; tenant/date indexes. |
| `sales_order_items` | `sales_order_id`, `item_type`, `service_id/package_id NULL`, `quantity`, `unit_price`, `discount`, `total`, `item_snapshot` | FK; source tuple check; immutable snapshot. |
| `payment_transactions` | `sales_order_id`, `payment_method_id`, `gateway_id NULL`, `amount`, `currency`, `status`, `external_reference`, `idempotency_key`, `received_at`, `verified_at` | FKs; unique idempotency/provider reference; status state machine. |
| `payment_allocations` | `payment_transaction_id`, `sales_order_item_id` or invoice, `amount`, `allocated_at`, `idempotency_key` | FKs; exactly one target; sum <= verified amount. |
| `payment_gateway_transactions` | `payment_transaction_id`, `provider`, `provider_transaction_id`, `provider_status`, `request_hash`, `response_payload JSONB`, `verified_at` | FK; unique provider/transaction. Redact secrets/PII. |
| `payment_webhook_events` | `provider`, `event_id`, `signature_valid`, `received_at`, `payload_hash`, `payload JSONB`, `processed_at`, `status`, `retry_count` | Unique provider/event; raw retention policy; signature must verify before state change. |
| `payment_reconciliations` | `gateway_id`, `period_from/to`, `expected`, `settled`, `difference`, `status`, `closed_by/at` | FK; unique provider/period; nonnegative amounts. |
| `refund_requests` / `refund_transactions` | request: order/payment/entitlement refs, amount, reason, requester, approver, status; transaction: request, external ref, amount, processed_at, ledger id | FKs; approver != requester/processor as policy; no refund > verified collectible less prior refunds. |
| `customer_deposits` | `customer_id`, `wallet_id`, `source_payment_id`, `amount`, `status`, `received_at` | FKs; reconcile to wallet ledger. |
| `accounts_receivable` | `enterprise_id`, `invoice_id`, `amount_due`, `amount_paid`, `due_at`, `status` | FKs; balance >=0; aging index. |
| `invoices` | `invoice_no`, `enterprise_id`, `sales_order_id`, `currency`, `subtotal`, `tax`, `total`, `issued_at`, `due_at`, `status`, `snapshot JSONB` | FKs; unique invoice_no; immutable issued snapshot. |
| `partner_commissions` | `partner_id`, `location_id`, `source_order/payment`, `rule_id`, `gross`, `fee`, `commission`, `currency`, `status` | FKs; unique source/rule; reversal by counter-entry. |
| `partner_settlements` / `partner_settlement_items` | settlement: partner, period, currency, gross/fees/refunds/net, status, closed_by/at; item: source ledger, amount, type | FKs; unique partner/period/currency; item source unique within settlement. |
| `financial_journals` | `journal_no`, `source_type/id`, `currency`, `status`, `effective_at`, `posted_at`, `idempotency_key`, `reversal_of UUID NULL` | Unique journal/idempotency; posting only when debit equals credit; immutable after post. |
| `financial_ledger` | `journal_id UUID`, `account_code`, tenant IDs, `debit`, `credit`, `currency`, `source_type/id`, `idempotency_key`, `reversal_of`, `posted_at` | FK journal; positive debit XOR credit; unique idempotency; append-only. |
| `financial_adjustments` | `journal_id`, `reason`, `requested_by`, `approved_by`, `status`, `processed_at` | FKs; separate approval/processing; writes compensating journal. |
| `employees` / `employee_types` / `employee_positions` / `employee_skills` | employee references `app_user_id UUID NULL`, employee_no, type/position, skill code/level, status | Unique employee_no per organization; login optional; skill/position catalogs unique code. |
| `employee_location_assignments` | `employee_id`, `location_id`, `role_id`, `valid_from/to`, `status` | FKs; no overlapping active assignment for exclusive position. |
| `work_shifts` / `employee_shifts` | shift: location, business_date, starts/ends, status; employee link: shift, employee, clock-in/out, role | FKs; unique shift/date/window policy; check close>open and employee uniqueness per shift. |
| `shift_reconciliations` | `shift_id`, `cash_expected/actual`, `variance`, `reason`, `closed_by`, `approved_by`, `status` | FK; variance requires reason; approval separate for threshold. |

### 7.7 Data dictionary — RBAC, Incident, Notification, Integration, BI

| Bảng | Cột dữ liệu chính | PK/FK, unique/check/index |
|---|---|---|
| `app_users` | Clerk `external_subject`, email, display name, status, last_seen_at | UUID PK; unique external subject; identity separate from employee/customer. |
| `roles` / `permissions` | role code/name/portal; permission code/domain/action/description | Unique codes; permission status. |
| `role_permissions` | role_id, permission_id, allowed | FKs; unique pair. |
| `user_role_assignments` | app_user_id, role_id, effective_from/to, status, granted_by | FKs; time/status index; unique active assignment policy. |
| `user_scope_grants` | app_user_id, role_assignment_id, organization_id/partner_id/brand_id/location_id, access_level, effective_from/to | FKs; CHECK exactly one scope FK; unique active tuple; lookup by user/scope. |
| `login_histories` / `security_events` | user/session, event_type, source, IP hash, user agent summary, outcome, occurred_at | Pseudonymize IP; retention; index user/time and severity/time. |
| `audit_logs` | actor_id, portal, permission, action, entity_type/id, tenant/location, before/after redacted JSONB, correlation_id, occurred_at | Append-only, immutable; indexes actor/entity/time/tenant. |
| `exception_types` | code, severity default, owner domain, SLA minutes, status | Unique code. |
| `operation_exceptions` | type, visit/order/machine reference, location, severity, status, opened_at, assigned_to, resolved_at | FK refs; open queue index location/severity/time. |
| `incident_tickets` | ticket_no, source_type/source_id, reporter, organization/partner/brand/location/legacy branch, title, description, severity, assignee, status, SLA due, resolution reason | Unique ticket; tenant/location/status and assignee/status indexes; closed records have no delete or silent-edit API. |
| `incident_comments` / `incident_evidence` / `incident_activity` | incident refs, author/comment; evidence URL/label; status/assignee/severity changes with actor/reason/time | FKs; comments, evidence, and activity are append-only. |
| `notification_templates` | code, locale, channel, subject, body, version, status | Unique code/locale/channel/version; template variables allowlisted. |
| `notifications` | recipient_user_id, template_id, channel, payload, status, sent_at, read_at, dedupe_key | FKs; unique dedupe key; queue indexes. |
| `notification_preferences` | user_id, channel, event_type, enabled | FKs; unique tuple. |
| `file_assets` | storage_key, media_type, byte_size, checksum, owner_type/id, access_scope, retention_until, status | Unique storage key/checksum policy; do not store binary/secret in DB. |
| `integration_configs` | integration_type, provider, tenant/location scope, mode, status, secret_reference, config JSONB | Secret reference only; no raw credentials; unique provider/scope. |
| `integration_logs` | integration_config_id, correlation_id, action, status, latency_ms, redacted detail, created_at | FK; retention and provider/status/time indexes. |
| `integration_outbox` | `event_id UUID`, `aggregate_type/id`, `event_type`, `payload JSONB`, `created_at`, `published_at`, `attempt_count`, `status` | Unique event; inserted with source transaction; retryable queue index; payload redacted. |
| `api_clients` | client_id, owner/scope, scopes, secret_reference, expires_at, status | Unique client_id; secret stored in Replit Secrets/approved vault, never table/log. |
| `webhook_subscriptions` | api_client_id, event_types, endpoint, secret_reference, status, retry_policy | FK; URL allowlist/egress policy; unique client/endpoint. |
| `webhook_delivery_logs` | subscription_id, event_id, attempt, response_code, status, next_retry_at, payload_hash | FK; unique subscription/event/attempt; delivery queue indexes. |
| `reporting_views` | report_code, owner_domain, definition_version, freshness_sla, status | Unique code/version; definition reviewed, no dynamic SQL from client. |
| `daily_location_operation_summaries` | location_id, business_date, visits, orders, wash model counts, sales, refunds, machine uptime | FK; unique location/date; refresh watermark. |
| `daily_partner_revenue_summaries` | partner_id, business_date, gross, commission, fees, refund, net, currency | FK; unique partner/date/currency; reconcile to ledger. |
| `service_sales_summaries` / `package_sales_summaries` | product_id, location/partner, period, units, gross, discount, net | FK; unique dimensional grain and refresh watermark. |
| `package_redemption_summaries` | package_id, location, period, granted/reserved/redeemed/reversed quantity | FK; unique dimensional grain; derived from entitlement ledger. |
| `vehicle_visit_summaries` | location, business_date, vehicle category, visit count, cycle time | FK; unique dimensional grain. |
| `machine_utilization_summaries` | machine_id, business_date, sessions, uptime, downtime, errors | FK; unique machine/date; source from verified machine events. |
| `staff_productivity_summaries` | employee/location/date, tasks, duration, QC pass/rework counts | FKs; unique employee/location/date; privacy and role access. |

### 7.8 PostgreSQL DDL tham chiếu

Đây là DDL logic cho các ràng buộc trọng yếu, không phải migration đã được phép chạy. DDL đầy đủ cho mọi bảng được sinh thành migration theo từng pha sau khi duyệt.

```sql
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  organization_type_id uuid NOT NULL REFERENCES organization_types(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('draft','active','suspended','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  partner_type_id uuid NOT NULL REFERENCES partner_types(id) ON DELETE RESTRICT,
  code text NOT NULL UNIQUE,
  legal_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','pending_review','active','suspended','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partners_org_status_idx ON partners (organization_id, status);

CREATE TABLE locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid REFERENCES partners(id) ON DELETE RESTRICT,
  brand_id uuid REFERENCES brands(id) ON DELETE RESTRICT,
  province_id uuid NOT NULL REFERENCES provinces(id) ON DELETE RESTRICT,
  location_type_id uuid NOT NULL REFERENCES location_types(id) ON DELETE RESTRICT,
  address_id uuid NOT NULL REFERENCES addresses(id) ON DELETE RESTRICT,
  code text NOT NULL,
  name text NOT NULL,
  time_zone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
  legacy_branch_id bigint UNIQUE,
  status text NOT NULL CHECK (status IN ('draft','active','suspended','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, code)
);
CREATE INDEX locations_partner_status_idx ON locations (partner_id, status);

CREATE TABLE vehicle_visits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id uuid NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
  vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
  visit_no text NOT NULL UNIQUE,
  arrival_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN
    ('arrived','received','service_selected','in_service','quality_check',
     'ready_for_handover','handed_over','exited','closed','cancelled')),
  closed_at timestamptz,
  created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX visits_location_queue_idx ON vehicle_visits (location_id, status, arrival_at DESC);
CREATE UNIQUE INDEX one_open_visit_per_vehicle_location
  ON vehicle_visits (location_id, vehicle_id)
  WHERE status NOT IN ('closed','cancelled');

CREATE TABLE entitlement_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  package_entitlement_id uuid NOT NULL REFERENCES package_entitlements(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN
    ('issue','reserve','release','redeem','expire','refund','transfer','adjust','reverse')),
  quantity_delta integer NOT NULL CHECK (quantity_delta <> 0),
  balance_after integer NOT NULL CHECK (balance_after >= 0),
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  reversal_of uuid REFERENCES entitlement_ledger(id) ON DELETE RESTRICT,
  actor_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX entitlement_ledger_history_idx
  ON entitlement_ledger (package_entitlement_id, occurred_at DESC);

CREATE TABLE financial_journals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_no text NOT NULL UNIQUE,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  currency char(3) NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','posted','reversed')),
  idempotency_key text NOT NULL UNIQUE,
  reversal_of uuid REFERENCES financial_journals(id) ON DELETE RESTRICT,
  effective_at timestamptz NOT NULL,
  posted_at timestamptz
);

CREATE TABLE financial_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id uuid NOT NULL REFERENCES financial_journals(id) ON DELETE RESTRICT,
  account_code text NOT NULL,
  debit numeric(18,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(18,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  currency char(3) NOT NULL,
  location_id uuid REFERENCES locations(id) ON DELETE RESTRICT,
  partner_id uuid REFERENCES partners(id) ON DELETE RESTRICT,
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX financial_ledger_partner_time_idx
  ON financial_ledger (partner_id, occurred_at DESC);

CREATE TABLE payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sales_order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  payment_method_id uuid NOT NULL REFERENCES payment_methods(id) ON DELETE RESTRICT,
  currency char(3) NOT NULL,
  amount numeric(18,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL CHECK (status IN
    ('created','pending_verification','authorized','verified','settled','rejected','failed','refunded')),
  idempotency_key text NOT NULL UNIQUE,
  external_reference text,
  received_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_order_status_idx ON payment_transactions (sales_order_id, status);
```

**DDL invariants not expressible as a simple row CHECK:** debit=credit per posted journal, tenant tree consistency, no overlapping effective-dated rules, reservation available-balance serialization, independent refund approval, and only verified event completion. Enforce these in a transactional domain service plus deferred constraint/trigger where appropriate, then prove with concurrency and integration tests.

---

## 8. Trạng thái và quy trình nghiệp vụ

### Trạng thái chuẩn đề xuất

- Partner/location: `draft → pending_review → active → suspended → archived`; thay đổi trạng thái ghi history, không ghi đè âm thầm.
- Program/package: `draft → pending_review → approved → active → suspended/expired`; version được đóng băng khi publish. Gói/đơn đã mua giữ snapshot term cũ.
- Vehicle recognition: `captured → parsed → matched/new_candidate → needs_review → accepted/rejected`; AI output không thay dữ liệu verified.
- Visit: `arrived → received → service_selected → in_service → quality_check → ready_for_handover → handed_over → exited → closed`; có `cancelled` với lý do.
- Wash order: `draft → pending_payment/authorized → queued → in_progress → qc → completed`; `cancelled`, `refund_pending`, `partially_refunded`, `refunded` là trạng thái có quy tắc riêng.
- Task: `pending → assigned → accepted → in_progress → blocked/completed`; không chuyển `completed` chỉ vì command máy đã được gửi.
- QC: `pending → pass` hoặc `fail → rework_open → recheck → pass/waived`; waiver yêu cầu role/quyền và reason.
- Payment: `created → pending_verification/authorized → verified/settled`; thất bại `rejected/failed`; hoàn tiền qua request riêng `requested → approved/rejected → processing → processed/failed`.
- Entitlement: `active → depleted/expired/suspended`; reservation `reserved → consumed` hoặc `released/expired`; mọi thay đổi số lượng ghi entitlement ledger.
- Shift/settlement: `open → closing → reconciled → closed`; khi đã đóng, sửa bằng adjustment kỳ tiếp theo.
- Machine command: `requested → sent → acknowledged → completed/failed/timeout`; wash completion yêu cầu completion event đã xác thực hoặc xác nhận vận hành được audit.

### Luồng nghiệp vụ đầu-cuối

1. Arrival: ANPR tạo `anpr_event`; parser/AI sinh prediction + confidence; kiểm tra biển số và tìm vehicle candidate. Nếu chưa xác định, staff review trước khi link/create vehicle.
2. Reception: kiểm tra customer/vehicle/location scope; tạo visit, reception snapshot và ảnh theo consent/retention.
3. Catalog/eligibility: lấy service/price theo location, vehicle category/type, wash model, time window; đánh giá program/package eligibility server-side.
4. Order: tạo một hoặc nhiều `wash_orders` trong visit; lưu snapshot giá, rule version, service workflow, customer, vehicle, partner/location.
5. Reserve/pay: reservation khóa entitlement trong transaction; payment có thể cash/QR/bank/card/e-wallet, credit, corporate billing hoặc mixed; receipt pending không tính là tiền đã thu.
6. Assignment/execution: tạo tasks; assign employee/machine phù hợp; log mỗi bước/checklist. Machine adapter phân biệt demo/live và protocol theo brand.
7. QC/handover/exit: QC fail tạo rework; chỉ bàn giao khi QC pass/waived; exit validation kiểm tra order/dues/handover/plate; ghi closure snapshot.
8. Ledger/settlement/report: cùng source ID/correlation; financial ledger ghi service sale; package redemption chỉ ghi benefit ledger; partner commission tính theo rule có hiệu lực; partner settlement gom immutable ledger source IDs; BI đọc ledger/verified operation facts.

### Giao dịch nguyên tử quan trọng

- `create/replay order`: validate scope + price snapshot + unique idempotency trong transaction.
- `reserve entitlement`: lock entitlement row; kiểm tra expiry/status/available quantity/location; insert reservation + ledger; tuyệt đối không cho âm balance.
- `confirm payment`: verify evidence/provider callback; update payment state + allocations + financial ledger; chỉ khi đủ điều kiện mới issue entitlement.
- `refund`: giữ quota/entitlement, phê duyệt độc lập, recheck used/reserved amount khi xử lý; ghi refund payment transaction + reverse/adjust ledger + revoke rights trong một transaction.
- `close visit/shift/settlement`: khóa đối tượng, tính tổng từ nguồn giao dịch đã ghi sổ, snapshot và chặn sửa sau khi đóng.

---

## 9. API versioning và hợp đồng REST

### Quy ước contract

- Prefix API mới: `/api/v1`; OpenAPI là source of truth; Zod validate request, response shape được kiểm tra ở ranh giới.
- Mọi endpoint xác thực qua Clerk/server identity hoặc development portal context chỉ trong `NODE_ENV=development`; permission và scope được kiểm tra trong backend.
- List endpoint nhận `cursor`, `limit` (mặc định 25, tối đa 100), `sort`, `filter`; search có giới hạn; export có permission riêng, audit, rate limit.
- Error body thống nhất: `{ code, message, details?, requestId }`; không trả SQL/provider secrets. Dùng `400` schema, `401` unauthenticated, `403` permission, `404` out-of-scope/nonexistent, `409` transition/idempotency conflict, `422` eligibility/balance, `429` rate limit, `5xx` generic.
- Tạo/chuyển/chi tiền hoặc quota cần `Idempotency-Key`; key có namespace tenant + operation và retention theo policy.
- PATCH chỉ chấp nhận field cho phép; state transition dùng action endpoint riêng. API GET/detail/export cần cùng scope filter.
- `/api/auth/me`, `/api/v1/auth/bootstrap` và route tenancy `/api/v1` là ví dụ hiện tại; route cũ được alias sang service mới trước khi deprecate.

### API family mục tiêu

| Domain | API tiêu biểu | Validation / idempotency | Permission + scope |
|---|---|---|---|
| Auth/RBAC | `GET /v1/auth/me`; CRUD `/v1/access/users`, `/roles`, `/permissions`; assign scopes | Role/scope tuple valid, effective dates; assignment key | `access.manage`; Super Admin only for platform roles; audit every grant/revoke. |
| Organizations | `GET/POST /v1/organizations`; `GET/PATCH /{id}`; `/contracts`, `/documents`, `/status` | Unique code/tax; status transition; create idempotency | `tenancy.read/write`; organization scope and parent check. |
| Partners/Brands | CRUD `/v1/partners`, `/brands`; `/partners/{id}/contracts`, `/brands`, `/commission-rules` | Effective windows no overlap; explicit review | Super Admin global, partner admin own tenant only. |
| Locations/Geography | `/v1/locations`, `/regions`, `/provinces`, `/districts`, `/wards`; configure wash model/hours/zones | FK tree valid; unique code; version boundary data | Location manager assigned scope; global geography read, limited edits. |
| Customers | `/v1/customers`, `/enterprises`, `/consents`, `/addresses` | Normalize phone/email; typed addresses with one default per type; consent purpose/version/source/actor and append-only withdrawal history; dedupe suggestion not automatic merge | `customers.read`, `customers.write`, and separate `customers.export` permission; customer scope policy, location lookup minimal data, partner scope where allowed. |
| Vehicles | `/v1/vehicles`, `/ownerships`, `/plate-histories` | Plate normalization; no overlapping active owner/plate | Role/scope; ownership verification and audit. |
| ANPR/AI | `/v1/anpr/events`, `/recognition-results`, `/review-tasks/{id}/accept|reject` | Provider event dedupe; confidence range; human confirm | Device/location scope; immutable prediction and review. |
| Services | `/v1/services`, `/prices`, `/compatibilities`, `/availability`, `/workflows`, `/checklists` | Price overlap/duplicate dimensions rejected; version snapshots | Super Admin or partner manager for own location/catalog scope. |
| Programs/Packages | `/v1/programs`, `/approvals`, `/versions`; `/v1/packages`, `/prices`, `/eligibility` | Draft-only edit, second-person approval, snapshot at publish/sale | Super Admin global; partner catalog only if policy grants; scope embedded in query and order checks. |
| Sales/Allocation | `POST /v1/sales/orders`; `/packages/{id}/allocate|transfer|renew`; detail/history | Amount server-computed, eligibility checked, idempotency key, authorization | Partner/location scope; allocate only owned customer/vehicle/corporate target. |
| Wallet/Entitlement | `GET /v1/wallets/{id}`; `/adjustments`; `/entitlements/{id}/reserve|redeem|release` | Lock row, expiry/status/location check, idempotency, unique reservation/redeem | Staff at assigned location, partner read own customer transactions, adjustment approval. |
| Visit/Reception | `/v1/visits`, `/{id}/reception`, `/events`, `/close` | Valid transition, duplicate open visit guard, idempotency | Location scope; customer visibility limited by data minimization. |
| Wash Orders/Tasks | `/v1/visits/{id}/orders`; `/v1/orders/{id}/tasks`; task assign/start/complete/checklist | Price snapshot; task compatibility; completion evidence | Staff role; cross-location IDs return 404. |
| QC/Rework/Handover | `/v1/orders/{id}/quality-checks`, `/rework`, `/handovers` | Fail requires rework/waiver; photo consent | QC/manager permissions in same location; separate waiver permission. |
| Exit | `/v1/visits/{id}/exit-validations`, `/exit`, `/close` | No unsettled order unless authorized override; plate/vehicle match | Staff location scope, override audited. |
| Payments | `/v1/payments/receipts`, `/verify`, `/allocations`; gateway callback `/v1/webhooks/payments/{provider}` | Signature, timestamp, replay, unique provider event; manual receipts await approval | Cashier location; platform finance can verify bank evidence; webhook service principal. |
| Refund/Finance | `/v1/refunds`, `/approve`, `/process`; `/v1/settlements`, `/close`, `/adjustments` | Refund <= net verified payment/unused rights; independent approver | Requester, approver, processor separated by policy; partner sees only own statements. |
| Staff/Shift | `/v1/employees`, `/assignments`, `/shifts`, `/reconciliations` | Assignment dates; shift close balance; idempotent check-in/out | Partner/location manager scope; employee only own profile where relevant. |
| Machines | `/v1/machines`, `/commands`, `/sessions`, `/events`, `/maintenance` | Adapter validates protocol; command nonce/expiry; event signature/dedupe | `device.manage` in assigned location; send through server adapter only. |
| Reports | `/v1/reports/{code}`, `/exports`, `/refresh-status` | Allowlisted dimensions/date ranges; async export; freshness watermark | report permission + same row scope; audit exports. |
| Incidents/Notifications/Audit | `/v1/incidents`, `/comments`, `/resolve`; `/v1/notifications`; `/v1/audit` | State transitions, notification dedupe, cursor paging | Incident tenant/location scope; audit read restricted and logged. |

### Ví dụ request/response

```json
POST /api/v1/visits/{visitId}/orders
Idempotency-Key: <client-generated-uuid>
{
  "items": [{"serviceId":"<uuid>","quantity":1,"vehicleId":"<uuid>"}],
  "paymentIntent": {"method":"package_entitlement","entitlementId":"<uuid>"},
  "expectedVersion": 3
}
```

Server trả `201` với `orderId`, immutable item/price/eligibility snapshots, reservation IDs và `status`. Nếu gửi lại cùng key + payload chuẩn hóa thì trả lại cùng kết quả; cùng key khác payload trả `409`.

```json
POST /api/v1/entitlements/{entitlementId}/reserve
Idempotency-Key: <client-generated-uuid>
{
  "visitId":"<uuid>",
  "orderItemId":"<uuid>",
  "quantity":1,
  "locationId":"<uuid>"
}
```

Server trả `201 { reservationId, quantity, expiresAt, remainingAvailable }`; hết hạn, sai location, đã dùng hoặc thiếu số dư trả `422`; vượt scope trả `404`.

---

## 10. Ledger, audit và tính toàn vẹn dữ liệu

- Tạo distinct journals: `financial_ledger` (tiền), `wallet_ledger` (credit wallet), `entitlement_ledger` (quyền sử dụng), operational event history (visit/task/machine).
- Dòng ledger có `source_type/source_id`, `idempotency_key`, `actor_id`, `correlation_id`, `occurred_at`, `reversal_of`, `metadata_redacted`.
- DB role của app không có quyền DELETE/UPDATE với bảng ledger; correction được insert bằng reversal/adjustment. Back-office admin không được bypass.
- Double-entry finance: mỗi journal phải cân bằng debit=credit cùng currency trước commit; có daily reconciliation với payment provider/settlement.
- Snapshot lưu version sản phẩm, giá, rule, khách hàng/xe tối thiểu cần chứng minh giao dịch. Snapshot không phải nguồn để cập nhật master.
- Audit ghi trước/sau đã redact, permission và scope đã dùng, correlation/request ID. Không ghi token, secret, raw card data, full ANPR image hoặc PII vượt retention.
- Chống race: `SELECT ... FOR UPDATE` hoặc serializable/unique constraints cho last entitlement, voucher limit, idempotency, settlement close; thử concurrency trong integration test.
- Delete/retention: tài liệu và ảnh theo legal/consent retention; dữ liệu giao dịch được archive/anonymize phù hợp, không phá dấu vết tài chính.

---

## 11. Migration và rollback strategy

### Trước production

1. Chuyển schema ownership sang migration files có tên/time version, review trong pull request, lưu checksum/schema version trong DB.
2. CI chạy migration trên database rỗng và bản snapshot upgrade; `drizzle-kit push` chỉ giữ phát triển local và không thay migration.
3. Mỗi migration có `precondition`, `postcondition`, lock/timeout expectation, estimated row count và rollback/forward-fix notes.
4. Backup + restore rehearsal; migration production theo expand → backfill → switch reads/writes → contract, tuyệt đối không DROP column/table cùng đợt cutover.

Quy trình baseline, kiểm tra trạng thái, giới hạn lệnh development/test, CI và backup/restore rehearsal được mô tả tại [`docs/database-migrations.md`](../database-migrations.md). Tài liệu này không cấp phép chạy migration production.

### Kế hoạch tương thích PK và branch

- Pha đầu: bảng mới dùng UUID, legacy IDs giữ nguyên. Thêm `public_id UUID` unique cho legacy entity khi cần API thống nhất.
- Backfill FK mới theo batch, ghi mapping audit; dual-write trong một thời gian; so sánh row count, orphan, sum balance.
- Chuyển API/client sang UUID qua `/v1`; route cũ tiếp tục map ID số trong thời gian đã công bố.
- Chỉ chuyển PK vật lý khi mọi FK, event, report, integration, backup/restore đều đã dùng UUID và có phê duyệt riêng.
- `locations.legacy_branch_id` tiếp tục làm cầu nối; migration mới tạo location mapping cho mỗi branch; không xóa branch hoặc đổi ID trước khi các route cũ chuyển xong.

### Rollback

- DDL additive có thể rollback nếu chưa phát sinh ghi mới; destructive/backfill không rollback tại chỗ, dùng forward-fix.
- Nếu deploy app mới lỗi, quay app về bản cũ trong khi additive schema vẫn tương thích; không downgrade schema ngay dưới traffic.
- Ledger/data correction dùng transaction bù, không rollback bằng cách xóa journal.
- Feature flag theo portal/domain; tắt adapter hoặc route mới mà không làm mất dữ liệu đã ghi.
- Mỗi phase có kế hoạch khôi phục point-in-time và xác nhận reconciliation sau recovery.

---

## 12. Kế hoạch triển khai theo pha và tiêu chí nghiệm thu

| Pha | Phạm vi | Điều kiện hoàn tất |
|---|---|---|
| 0. Duyệt thiết kế | Chốt ba portal, PK migration, data owner, integration provider, migration policy | ERD/domain map/API/RBAC và các quyết định mở được duyệt; chưa có breaking schema. |
| 1. Nền dữ liệu | Versioned migrations, tenancy FK/index, audit/correlation, common error/idempotency | Fresh DB dựng được; upgrade fixture không mất dữ liệu; rollback/forward-fix diễn tập. |
| 2. Master & access | Organization/partner/brand/location/geography, customer/vehicle taxonomy, employee/scope grants | Tất cả route/detail/export scope-filtered; test Partner/Location isolation. |
| 3. Catalog & entitlement | Service eligibility/price history, program approval/version, package multi-benefit, allocation/transfer/wallet | Concurrent reserve không âm; expiry/location/vehicle eligibility; ledger reconcile. |
| 4. Visit & execution | Arrival/ANPR review, reception, visit multi-orders, staff task, manual/self/automatic adapters, QC/rework/handover/exit | E2E visit tests; simulated hardware cannot falsely complete; live adapters gated on provider approval. |
| 5. Payment & finance | Mixed/partial payments, verified callbacks, refund, invoices/AR, commission, partner settlement, shift reconciliation | Ledger balanced; webhook replay secure; refund/reconciliation closes only with evidence. |
| 6. Incidents & reporting | Notification/audit coverage, exceptions, BI summary refresh/export | Summary matches source journals, freshness shown, privacy/scope/export tests. |
| 7. Cutover | Backfill, compatibility routes, dual-read comparison, staged rollout and rollback drill | No orphan/duplicate balances; p95/error/SLO within threshold; business sign-off. |

### Điều kiện giữ dữ liệu an toàn

- Không thực hiện phase 1–7 trước khi bản thiết kế được duyệt.
- Mỗi migration phải chỉ rõ dữ liệu hiện tại và target mapping.
- Seed chỉ chứa danh mục quốc gia/địa giới và dữ liệu demo được gắn nhãn; không seed credential/thông tin khách thật.
- Không chọn nhà cung cấp, không yêu cầu API key qua tài liệu; credential chỉ qua secret manager khi đã quyết định tích hợp.

---

## 13. Kế hoạch kiểm thử bắt buộc

| Nhóm | Ca kiểm thử tối thiểu |
|---|---|
| Master/tenancy | Tạo organization/partner/location; FK sai; unique code; archived entity không bán mới; sync legacy branch idempotent. |
| RBAC/scope | Super Admin toàn mạng; Partner chỉ own org/location; Staff chỉ assigned location; detail/export cũng lọc; ngoài scope trả 404; role hết hạn bị từ chối. |
| Vehicle/ANPR | plate normalize; recognized existing/new candidate; AI confidence và model provenance; verified data không bị overwrite; review accept/reject audit. |
| Service/program/package | Vehicle/model/location compatibility; duplicate price rejected; time/sales channel/customer scope; program submit/approve by another actor; version snapshot giữ nguyên sau update. |
| Entitlement/wallet | reserve/redeem/release/reversal; expiry; wrong location; duplicate idempotency; concurrent final use chỉ thành công một lần; không âm. |
| Visit/operations | Multiple order per visit; reception; task assignment; manual/self/automatic; task transition; machine offline; verified completion; QC pass/fail, rework, handover, exit/closure. |
| Payment | Cash/QR/bank/card adapter contract; mixed/partial allocation; pending receipt không issue; webhook bad signature/replay; reconciliation mismatch; invoice and corporate credit. |
| Refund/finance | Partial/full refund cap; used/reserved benefits excluded; independent requester/approver/processor; idempotency; settlement close and later adjustment. |
| Staff/shift | Location assignment boundaries; check-in/out; expected/actual cash; variance reason/approval; closed shift blocks new cash transaction. |
| Device/integration | Adapter Demo vs Live; command timeout/replay; event signature; duplicate provider event; provider protocol differences; no browser direct device commands. |
| Audit/privacy | Sensitive action logged; secrets redacted; consent and image retention; staff/customer see minimum required fields. |
| BI | Report totals reconcile to ledger by location/partner/date; timezone business date; freshness watermark; export scope. |

---

## 14. Ranh giới bảo mật và vận hành

- Development portal switch/session/header chỉ tồn tại khi `NODE_ENV=development`; test phải chứng minh production build không nhận development identity.
- Clerk remains production identity provider; DB stores app identity and role/scope, not passwords. Bootstrap Super Admin one-time allowlist stays server-side and audited.
- Secrets (`DATABASE_URL`, gateway credentials, webhook signing secrets) are not stored in schema, source, seed, test fixture, or audit log. Store only secret references.
- API validates object scope before returning existence-sensitive rows, to avoid cross-tenant enumeration.
- Payment, wallet, entitlement and machine commands are rate-limited and require replay/idempotency controls.
- ANPR plate/image and customer contact are sensitive data: consent, purpose limitation, access audit, retention/deletion schedule required.
- Device Adapter interface accepts `provider`, `mode`, `capabilities`, normalized command/event envelopes; vendor protocol stays in adapter, not shared domain logic.
- Monitoring: request ID, tenant/location scope, queue/adapter state, webhook retries, ledger reconciliation drift, migration version, report freshness; no PII in metric labels.

---

## 15. Kết luận để duyệt

Đề xuất giữ nền tảng kỹ thuật và module đang vận hành; chuẩn hóa mô hình đích trong 23 domain trước, rồi chuyển đổi từng domain bằng migration tương thích. Các rủi ro lớn cần quyết định trước khi code là: định nghĩa “ba portal” đối với khách hàng/doanh nghiệp, cách chuyển khóa chính cũ, nguồn địa giới, và nhà cung cấp integration.

**Không có API/schema/UI nào được thay đổi trong bước thiết kế này.** Sau khi người dùng duyệt tài liệu và các quyết định mở, có thể tạo các pha triển khai riêng theo dependency, acceptance criteria và kế hoạch rollback ở trên.
