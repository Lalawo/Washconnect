# Đặc tả: Quy trình rửa, thời gian từng công đoạn và đồng bộ kiosk

Trạng thái: **Chốt để triển khai** · Phạm vi: WashConnect (máy chủ) + hợp đồng API cho kiosk Localwashconnect.

## 0. Quyết định đã chốt với chủ dự án

| # | Nội dung | Quyết định |
|---|---|---|
| D1 | Rửa tự động kết thúc thế nào | **Máy báo xong là xong.** Không có bước nhân viên xác nhận xe ra. Camera cửa ra chỉ ghi giờ ra (đã có). |
| D2 | Tiền mặt ở kiosk | **Cả hai:** nhân viên xác nhận đã thu trên app WashConnect, và máy nhận tiền giấy gắn vào kiosk (nếu trạm có). |
| D3 | Nguồn thời gian | Máy chủ là nguồn chuẩn. Kiosk chỉ hiển thị thời gian còn lại do máy chủ tính, dựa trên mốc bắt đầu, tạm dừng và kết thúc đã lưu. |
| D4 | Ảnh chụp cấu hình | Lấy khi tạo lượt rửa. Đổi cấu hình sau đó không ảnh hưởng lượt đang chạy. |

## 1. Bốn khái niệm tách riêng (tái dùng thực thể có sẵn)

| Khái niệm | Bảng | Ghi chú |
|---|---|---|
| Wash Model (Tự rửa / Rửa tự động) | `platform_wash_models` (có sẵn: `SELF_WASH`, `AUTOMATIC_WASH`) | Không tạo bảng mới. |
| Wash Service (dịch vụ khách mua) | `wash_services` (có sẵn, giá theo `pricingRules` mode `self`/`automatic`) | Không đổi. |
| Wash Program / Workflow (chu trình, các công đoạn, thời gian) | **mới**: `wash_workflows`, `wash_workflow_versions`, `wash_workflow_stages` | `wash_model_workflow_templates` cũ là quy trình vận hành của nhân viên (đơn vị phút), giữ nguyên. |
| Wash Session (phiên rửa thực tế) | `machine_sessions` (có sẵn từ PR kiosk) + **mới** `wash_session_steps` | Bảng `wash_sessions` cũ (box) không dùng. |

Khoang rửa dùng `location_bays` (có sẵn). Loại khoang `SELF_SERVICE_BAY` tương ứng `SELF_WASH`, `AUTOMATIC_BAY` tương ứng `AUTOMATIC_WASH`. Nếu khoang có `washModelId` thì lấy theo đó. Máy là `devices` (có sẵn), và sự kiện máy ghi vào `device_events` (có sẵn).

## 2. Dữ liệu mới (migration 0029, chỉ thêm, không xóa/sửa dữ liệu cũ)

### 2.1 `wash_stages` — danh mục công đoạn (Super Admin)
`id uuid`, `stage_code` (duy nhất, `^[A-Z][A-Z0-9_]{1,49}$`), `stage_name`, `stage_category` (`water|chemical|manual|machine|positioning|confirmation|exit|other`), `description`,
`default_duration_sec`, `min_duration_sec`, `max_duration_sec` (0 ≤ min ≤ default ≤ max ≤ 3600),
`control_type` (`TIMER|DEVICE|MANUAL|TIMER_DEVICE`), `requires_device`, `requires_confirmation`, `auto_advance`,
`device_function` (mã chức năng thiết bị mà kiosk bật trong công đoạn, ví dụ `WATER`, `FOAM`; có thể rỗng), `status` (`active|inactive`), timestamps.

Danh mục khởi tạo (seed, `ON CONFLICT DO NOTHING`):

| Code | Tên | Nhóm | Điều khiển | Mặc định (giây) |
|---|---|---|---|---|
| PRE_RINSE | Xịt nước | water | TIMER_DEVICE | 30 |
| FOAM | Xịt xà phòng | chemical | TIMER_DEVICE | 20 |
| BRUSH_WASH | Tự lấy cọ chà rửa | manual | MANUAL | 60 |
| ROTATING_BRUSH | Chổi quay | machine | DEVICE | 40 |
| FINAL_RINSE | Xịt nước lần cuối | water | TIMER_DEVICE | 30 |
| VEHICLE_POSITIONING | Đưa xe vào vị trí | positioning | DEVICE | 30 |
| MACHINE_COMPLETED | Máy báo hoàn tất | machine | DEVICE | 10 |
| VEHICLE_EXIT | Đưa xe ra khỏi khu vực | exit | DEVICE | 30 |
| COMPLETION_CHECK | Xác nhận hoàn thành | confirmation | MANUAL | 10 |

### 2.2 `wash_workflows`, `wash_workflow_versions`, `wash_workflow_stages`
- `wash_workflows`: `id`, `workflow_code` (duy nhất, ví dụ `WF-SELF-001`), `workflow_name`, `platform_model_code` → `platform_wash_models`, `description`, `allow_manual_override`, `status` (`active|inactive`), `created_by`, timestamps.
- `wash_workflow_versions`: `id`, `workflow_id`, `version_no` (duy nhất trong workflow), `version_name`, `status` (`draft|published|retired`), `total_target_duration_sec`, `change_note`, `created_by`, `published_by`, `published_at`.
  - Mỗi workflow chỉ có tối đa 1 bản nháp (partial unique index).
  - Phát hành bản mới thì bản đang phát hành chuyển sang `retired`. Mỗi workflow chỉ có 1 bản `published`.
  - Bản đã phát hành không sửa được nữa.
- `wash_workflow_stages`: `id`, `workflow_version_id`, `stage_id` → `wash_stages`, `sequence_no` (duy nhất trong version), `stage_code` và `stage_name` (chụp lại tại version),
  `duration_mode` (`FIXED|RANGE|MANUAL`), `target_duration_sec`, `min_duration_sec`, `max_duration_sec`,
  `countdown_enabled`, `auto_start`, `auto_complete`, `auto_advance`, `requires_confirmation`, `confirmation_by` (`customer|staff|any`),
  `control_type`, `device_function`, `warning_before_sec`, `timeout_action` (`advance|wait|end_session|fault`), `pause_allowed`, `overtime_limit_sec`.
  - Cấu hình bộ đếm (theo mục 6 của bản thiết kế) gộp vào từng công đoạn để mỗi bước có hành vi riêng. Vì vậy không tạo bảng `wash_timer_configs`.

Seed 3 workflow đã phát hành (version 1):
- **WF-SELF-001** Tự rửa tiêu chuẩn (SELF_WASH): PRE_RINSE 30, FOAM 20, BRUSH_WASH 60, FINAL_RINSE 30, COMPLETION_CHECK 10.
- **WF-AUTO-001** Rửa tự động tiêu chuẩn (AUTOMATIC_WASH): VEHICLE_POSITIONING 30, PRE_RINSE 20, FOAM 15, ROTATING_BRUSH 40, FINAL_RINSE 20, MACHINE_COMPLETED 10.
- **WF-AUTO-002** Rửa tự động cao cấp: giống WF-AUTO-001 nhưng FOAM 25, ROTATING_BRUSH 70, FINAL_RINSE 30.
- Cả hai workflow tự động **không có** bước VEHICLE_EXIT hay COMPLETION_CHECK cho nhân viên (D1).

### 2.3 Gán và kế thừa: `wash_workflow_assignments`, `wash_stage_duration_overrides`
- `wash_workflow_assignments`: `id`, `workflow_id`, `pinned_version_id` (rỗng thì dùng bản đang phát hành), `scope_type` (`PLATFORM|PARTNER|SITE`), `partner_id`, `location_id`, `is_default`,
  `allow_override`, `max_adjustment_percent` (0–100), `effective_from`, `effective_to`, `status` (`pending_approval|active|inactive`), `approved_by`, `approved_at`, `created_by`, timestamps.
  - Ràng buộc CHECK theo phạm vi: PLATFORM không có partner và site; PARTNER có partner, không có site; SITE có site.
  - Khi gán cho SITE, máy chủ kiểm tra site đó thuộc đúng partner của người tạo.
- `wash_stage_duration_overrides`: `id`, `assignment_id`, `stage_code`, `target_duration_sec`, `reason`, `created_by`, timestamps. Duy nhất trên (assignment, stage_code).

**Cách tính cấu hình hiệu lực tại một trạm** cho mô hình M (`resolveWorkflows(locationId, M)`):
1. Lấy các assignment `active` và đang trong hiệu lực ở 3 cấp: SITE (locationId), PARTNER (partner của trạm), PLATFORM. Chỉ lấy workflow thuộc mô hình M.
2. Cùng một workflow xuất hiện ở nhiều cấp thì cấp cụ thể hơn thắng. Workflow mặc định cũng lấy theo thứ tự SITE, rồi PARTNER, rồi PLATFORM.
3. Thời gian từng công đoạn:
   - Bắt đầu từ `target_duration_sec` của version.
   - Áp override của PARTNER, rồi override của SITE.
   - Một override chỉ hợp lệ khi cấp cha có `allow_override`. Override phải nằm trong ±`max_adjustment_percent` của cấp cha so với giá trị chuẩn, và trong [min, max] của công đoạn.
   - Giá trị ngoài giới hạn bị từ chối khi lưu (422), không âm thầm cắt.
4. Partner hoặc Site tạo assignment thì ở trạng thái `pending_approval`. Super Admin duyệt thì chuyển sang `active`. Super Admin tạo thì `active` ngay.

### 2.4 Thực thi phiên rửa
- `machine_sessions` thêm: `wash_model` (`SELF_WASH|AUTOMATIC_WASH`), `workflow_version_id`, `workflow_snapshot jsonb` (toàn bộ công đoạn và thời gian đã tính), `cash_received integer default 0`.
- `wash_session_steps`: `id`, `machine_session_id`, `sequence_no`, các trường chụp lại từ công đoạn (code, tên, control_type, device_function, target/min/max, warning, timeout_action, auto_*, confirmation_by, pause_allowed, overtime_limit),
  `status` (`pending|running|paused|completed|skipped|timed_out|failed`), `started_at`, `paused_at`, `accumulated_paused_sec`, `extended_sec`, `completed_at`, `actual_duration_sec`, `overtime_sec`, `completed_by`, `completion_source` (`timer|device|customer|staff|system`), `note`. Duy nhất trên (session, sequence).
- `wash_stage_timer_events`: `id`, `session_step_id`, `event_type` (`start|pause|resume|warning|timeout|complete|skip|extend|override|fault`), `event_at`, `remaining_seconds`, `source`, `actor_id`, `device_event_id` (duy nhất nếu có, để chống ghi trùng), `metadata`. Không sửa hay xóa (chỉ ghi thêm).
- `wash_workflow_change_logs`: `entity_type`, `entity_id`, `action`, `before`, `after`, `actor_id`, `created_at`.

## 3. Bộ đếm giờ (máy chủ là nguồn chuẩn)

`elapsed = (paused_at ?? now) − started_at − accumulated_paused_sec`. `remaining = target + extended − elapsed`.

Pha hiển thị:
- `running` khi remaining > warning_before.
- `warning` khi 0 < remaining ≤ warning_before.
- `overtime` khi remaining ≤ 0.

Mỗi lần đọc hoặc nhận sự kiện, máy chủ chạy `advance(now)`:
- **TIMER / TIMER_DEVICE** có `auto_complete`: khi hết giờ thì bước hoàn thành (nguồn `timer`) tại mốc `started_at + target + extended + paused`, không lấy thời điểm đọc. Nhờ vậy mất mạng rồi đọc lại vẫn đúng.
- **DEVICE**: hết giờ **không** tự hoàn thành. Chỉ tín hiệu máy mới hoàn thành. Khi quá giờ, `timeout_action` quyết định tiếp:
  - `wait`: ghi `timeout` và chờ tiếp.
  - `fault`: phiên lỗi và khách được ghi có (credit).
  - `end_session`: kết thúc phiên.
- **MANUAL**: chỉ khách hoặc nhân viên hoàn thành, timer chỉ để nhắc. Quá `overtime_limit_sec` thì làm theo `timeout_action`. Với tự rửa, mặc định `end_session` để giải phóng khoang.
- Bước trước hoàn thành mà có `auto_advance` thì bước sau bắt đầu ngay tại mốc hoàn thành đó.
- Tất cả bước `completed/skipped` thì phiên `completed` và lượt rửa `exited`. Tự động: bước máy cuối hoàn thành. Tự rửa: khách bấm "Xong" ở COMPLETION_CHECK.
- Không cho khách hoàn thành bước DEVICE. Nhân viên chỉ được làm việc này bằng thao tác "override" có lý do, ghi nhật ký, khi workflow `allow_manual_override`.

## 4. API kiosk (bổ sung vào `/api/device/*`, token thiết bị)

1. `GET /device/config` thêm:
   - `washModel`: `SELF_WASH|AUTOMATIC_WASH` của khoang.
   - `workflows[]`: các workflow hiệu lực tại khoang, gồm `code`, `name`, `version`, `isDefault`, `totalSeconds`, `stages[]`.
   - Mỗi package có thêm `workflowCode`. Lấy từ `configuration.kiosk.packages[code].workflowCode`, không có thì dùng workflow mặc định.
   - `payment.methods` có thể có `cash`. `payment.cash = {staff: bool, acceptor: bool}`, lấy từ `configuration.kiosk.cash`.
   - Đổi cấu hình thì `configVersion` đổi, kiosk tự tải lại.
2. `POST /device/visits`:
   - Package tính giá theo mode `self` hoặc `automatic` của khoang.
   - Máy chủ chụp workflow và tạo `wash_session_steps`.
   - Kiosk có thể gửi `workflowCode` để chọn chương trình. Workflow không có tại khoang thì trả 422 `WORKFLOW_UNAVAILABLE`.
3. `GET /device/visits/{id}` (và các phản hồi `DeviceVisit`) thêm:
   - `washModel`, `workflow {code, version}`, `serverTime`.
   - `steps[]` gồm `{sequenceNo, stageCode, stageName, controlType, deviceFunction, status, targetSeconds, elapsedSeconds, remainingSeconds, phase, startedAt, completedAt, canComplete, canPause}`.
   - `currentStep` (số thứ tự hoặc null).
4. Sự kiện mới trong `POST /device/events` (đã có chống trùng theo `eventId`, chấp nhận gửi bù khi mất mạng):
   - `stage.started`, `stage.completed`, `stage.paused`, `stage.resumed`, `stage.extended`: `data = {sequenceNo, source: device|customer, seconds?}`.
   - `cash.inserted`: `data = {amount, noteId?}`, máy nhận tiền giấy báo tiền vào.
   - Bổ sung lỗi trả về: `STEP_NOT_FOUND`, `STEP_NOT_RUNNING`, `SOURCE_NOT_ALLOWED` (khách bấm xong bước máy), `PAUSE_NOT_ALLOWED`, `MIN_DURATION_NOT_REACHED`.
   - `wash.started` chạy bước đầu tiên. `wash.completed` hoàn thành mọi bước máy còn lại.
5. `POST /device/visits/{id}/payment-intents` nhận thêm `method: "cash"`:
   - Đơn chuyển sang tiền mặt. Kiosk hiển thị "Vui lòng thanh toán cho nhân viên", hoặc mời đưa tiền vào máy nhận tiền.
   - Nhân viên bấm "Đã thu" ở màn hình vận hành có sẵn (`mark_paid`, cần ca làm việc). Máy chủ chuyển phiên sang `paid`.
   - Máy nhận tiền: cộng dồn `cash.inserted`. Đủ tiền thì `paid`, tiền thừa ghi credit `overpayment`. Tiền vào sau khi phiên hủy thì ghi credit `late_payment`.

## 5. API quản trị (đăng nhập Clerk, RBAC có sẵn)

| Endpoint | Quyền |
|---|---|
| `GET /v1/wash-stages`, `POST`, `PATCH /{id}` | đọc: `tenancy.read`; ghi: `tenancy.write` + chỉ Super Admin |
| `GET /v1/wash-workflows`, `POST`, `GET /{id}` (kèm versions + stages) | như trên |
| `POST /v1/wash-workflows/{id}/versions` (tạo bản nháp từ bản mới nhất) | Super Admin |
| `PUT /v1/wash-workflow-versions/{versionId}/stages` (thay toàn bộ công đoạn của bản nháp) | Super Admin |
| `POST /v1/wash-workflow-versions/{versionId}/publish` | Super Admin |
| `GET /v1/wash-workflow-assignments?partnerId&locationId`, `POST`, `PATCH /{id}` | `tenancy.write` trong phạm vi partner/site của người dùng |
| `POST /v1/wash-workflow-assignments/{id}/approve` | Super Admin |
| `PUT /v1/wash-workflow-assignments/{id}/overrides` | phạm vi của assignment; kiểm giới hạn ±% |
| `GET /v1/wash-workflows/effective?locationId&modelCode` | `tenancy.read` trong phạm vi |
| `GET /v1/operations/wash-monitor?locationId` | `operations.read` theo chi nhánh |
| `POST /v1/operations/wash-sessions/{sessionId}/steps/{seq}/confirm` (`{action: complete|skip|override, reason}`) | `operations.write` theo chi nhánh |
| `GET /v1/wash-workflows/stage-performance?from&to&locationId&workflowCode` | `tenancy.read` trong phạm vi |

Mọi thay đổi cấu hình ghi vào `wash_workflow_change_logs`.

## 6. Ngoài phạm vi đợt này (làm tiếp sau khi API ổn định)
- Màn hình quản trị trên web WashConnect: danh mục công đoạn, workflow, phiên bản, gán và override, giám sát trực tiếp, báo cáo.
- Đẩy cập nhật thời gian thực qua WebSocket. Đợt này kiosk và màn hình giám sát hỏi định kỳ (poll) và dùng `serverTime`.
- Bảng `wash_order_items`, `payment_transactions`, `vehicle_exit_events` riêng: đã có `wash_orders.services` (snapshot), `branch_transactions`, `payment_intents`, `payment_webhook_events` và nhật ký ANPR cửa ra, nên không tạo trùng.

## 7. Kiểm thử chấp nhận
1. Super Admin sửa thời gian FOAM bằng một bản nháp mới rồi phát hành. Lượt đang chạy vẫn giữ thời gian cũ, lượt mới nhận thời gian mới.
2. Partner được phép ±20%: override 22 giây cho chuẩn 20 thì được, 30 giây thì bị 422. Site con chỉ override khi Partner bật `allow_override`.
3. Tự rửa, các bước theo thời gian: hết giờ PRE_RINSE thì tự sang FOAM. BRUSH_WASH chờ khách bấm. COMPLETION_CHECK do khách bấm thì lượt đóng.
4. Tự động: khách không được bấm xong bước ROTATING_BRUSH. Máy báo `wash.completed` thì phiên đóng.
5. Tạm dừng và tiếp tục giữ đúng thời gian còn lại. Gửi lại cùng `eventId` không đổi gì.
6. Tiền mặt qua nhân viên: `mark_paid` thì phiên chuyển `paid`. Máy nhận tiền 20k + 50k cho đơn 60k thì `paid` và có credit 10k.
