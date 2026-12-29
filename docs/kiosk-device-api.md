# Kiosk tự phục vụ (localwashconnect) — API thiết bị

Tài liệu cho phần backend mà phần mềm kiosk tại máy rửa tự động gọi vào.
Hợp đồng chi tiết nằm trong `lib/api-spec/openapi.yaml` (tag `device`).

## Vòng đời một lượt rửa tự động

```
Khách chọn gói ── POST /device/visits ──► waiting (chờ trả tiền, có QR)
        │                                     │ tiền về (webhook SePay/Casso hoặc IPN ví)
        │ hết giờ / hủy ─► cancelled           ▼
        │                               waiting (đã trả)
        │                                     │ wash.started
        │                                     ▼
        │                                  washing
        │                                     │ wash.completed  ─► exited (completed)
        │                                     │ wash.faulted     ─► exited + credit
        └─────────────── wash.abandoned (đã trả, không vào) ─► exited + credit
```

Không có bước kiểm tra chất lượng hay bàn giao: máy báo xong là lượt đóng.
Khách có thể đánh giá 1–5 sao sau đó (`visit.rated`).

Khi máy tự động báo khoang trống sau lượt rửa (PLC từ "xong" về "sẵn sàng"), kiosk gửi `vehicle.exited` với `visitId`, `occurredAt` là lúc khoang trống và `data {source: "machine", waitedSeconds}`. Máy chủ cập nhật giờ xe ra thực tế (chỉ dời về sau, không bao giờ sớm hơn) và ghi vào lịch sử lượt rửa; trạng thái không đổi. Bị từ chối với `VISIT_REQUIRED`, `VISIT_NOT_FOUND` (không phải lượt của máy này) hoặc `VISIT_NOT_FINISHED` (lượt chưa kết thúc).

## Cài một kiosk mới

1. Tạo thiết bị (Quản trị → Thiết bị) cho địa điểm, rồi gắn thiết bị vào làn
   `AUTOMATIC_BAY` (trường máy của làn).
2. Sửa cấu hình thiết bị, thêm khóa `kiosk`:

   ```json
   {
     "kiosk": {
       "vehicleTypes": ["car"],
       "packages": {
         "BASIC": { "programId": 1, "durationSeconds": 300, "steps": ["Xịt áp lực", "Bọt", "Xả", "Sấy"] },
         "PREMIUM": { "programId": 2, "durationSeconds": 420 }
       },
       "options": { "WAX": { "bit": 2 }, "UNDERBODY": { "bit": 0 } },
       "qrExpiresSeconds": 240
     }
   }
   ```

   Mã gói/tùy chọn là mã dịch vụ có giá cho hình thức **automatic** ở trạm.
   Bỏ `packages` thì mọi dịch vụ automatic (trừ tùy chọn) đều được bán.
3. Cấp khóa: `POST /api/devices/{id}/credentials` (cần quyền `devices.manage`).
   Khóa `wcd_…` chỉ hiện **một lần**; nhập vào kiosk. Mất máy thì thu hồi bằng
   `DELETE /api/devices/{id}/credentials/{credentialId}`.
4. Trạm cần: đã duyệt khai trương, có tài khoản nhận tiền VietQR (Cấu hình
   trạm) hoặc ít nhất một ví được bật.

## Tự xác nhận tiền về

| Cổng | Địa chỉ đặt ở cổng | Biến môi trường |
|---|---|---|
| SePay | `https://<tên-miền>/api/payment-webhooks/sepay` | `SEPAY_WEBHOOK_API_KEY` hoặc `SEPAY_WEBHOOK_HMAC_SECRET` |
| Casso (Webhook V2) | `https://<tên-miền>/api/payment-webhooks/casso` | `CASSO_WEBHOOK_SECRET` |
| MoMo | IPN tự gửi kèm khi tạo thanh toán | `MOMO_PARTNER_CODE`, `MOMO_ACCESS_KEY`, `MOMO_SECRET_KEY` |
| ZaloPay | callback tự gửi kèm khi tạo đơn | `ZALOPAY_APP_ID`, `ZALOPAY_KEY1`, `ZALOPAY_KEY2` |
| VNPay | IPN URL đăng ký với VNPay: `https://<tên-miền>/api/payment-callbacks/vnpay` | `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` |

`PUBLIC_BASE_URL` phải là địa chỉ https công khai của hệ thống để ví gọi về.
Ví mặc định dùng môi trường thử (sandbox); đặt `*_ENDPOINT` / `VNPAY_PAYMENT_URL`
sang địa chỉ thật khi có hợp đồng.

Quy tắc với chuyển khoản VietQR: nội dung phải chứa `WC<mã lượt>`; tiền phải
vào đúng số tài khoản của trạm. Đủ hoặc dư → đơn được xác nhận (phần dư thành
credit). Thiếu, trễ (lượt đã hủy), trùng → vẫn ghi nhận tiền vào sổ thu của trạm
và tạo **credit** (`kiosk_credits`) để hoàn tiền hoặc cho rửa lần sau.
Mọi thông báo của cổng được lưu ở `payment_webhook_events`, gửi lại không bị
ghi trùng.

## Nhận diện biển số (ANPR)

Camera đặt ở cửa vào khoang rửa đọc biển số và gửi lên máy chủ; kiosk lấy biển vừa đọc để điền sẵn cho khách.

1. **Camera gửi biển**: `POST /api/device/anpr/events` với `{externalEventId, rawPlate, confidence (0–100), capturedAt, direction: entry|exit}`. Có thể kèm `photo`: ảnh xe JPEG mã base64, khoảng 200 KB trở xuống, để khách nhìn thấy đúng xe của mình trên kiosk. Washconnect chỉ giữ ảnh mới nhất của mỗi camera; kiosk lấy ảnh ở `GET /api/device/anpr/events/{eventId}/photo` khi `hasPhoto` là true.
   - Camera dùng chính token của kiosk, hoặc có token riêng (tạo thiết bị loại camera rồi cấp khóa như kiosk).
   - Nếu camera không gắn vào khoang nào, ghi `bayCode` trong body hoặc đặt `configuration.anpr.bayCode` cho thiết bị camera.
   - Camera làn ra không cần khoang hay làn, chỉ cần `direction: exit`. Xe rời trạm khi chưa trả tiền, chưa rửa hoặc chưa rửa xong sẽ hiện ở mục "Cần xử lý" của trang Kiosk W-station.
   - Biển số đọc ở làn hoặc khoang có kiosk do khách xác nhận, nên không vào danh sách chờ nhân viên kiểm tra.
   - Gửi lại cùng `externalEventId` không tạo bản ghi trùng.
2. **Kiosk lấy biển**: `GET /api/device/anpr/latest?maxAgeSeconds=180` trả biển đọc gần nhất ở khoang này mà chưa gắn vào lượt rửa nào.
   - Kết quả có xe và khách quen nếu biển đã đăng ký. Tên và số điện thoại luôn được che bớt.
   - `needsConfirmation = true` khi độ tin cậy thấp hơn `configuration.kiosk.anprConfirmBelow` (mặc định 90). Khi đó kiosk nên hỏi khách xác nhận biển.
3. **Tạo lượt rửa**: gửi thêm `anprEventId` và `plateSource`:
   - `anpr`: dùng đúng biển camera đọc.
   - `anpr_corrected`: khách sửa biển, bắt buộc gửi `plateNumber`.
   - `manual`: khách tự nhập, không dùng camera.
   - Nếu biển khớp xe đã đăng ký, lượt rửa được gắn với xe và khách đó. Tiền ghi có cho khách (nếu có) cũng theo số điện thoại của khách.
   - Lần đọc được ghi nhận "đã duyệt" trong màn hình ANPR của nhân viên, với lý do "Khách xác nhận tại kiosk".
   - Lỗi: `422 ANPR_NOT_FOUND` (không có lần đọc này ở khoang), `409 ANPR_ALREADY_USED` (đã dùng cho lượt khác), `422 PLATE_REQUIRED`.
4. **Biển chưa đăng ký → ghi thông tin chủ xe.** `GET /api/device/config` trả `ownerInfo` (đặt ở `configuration.kiosk.ownerInfo`: `off` | `optional` | `required` (mặc định)).
   - Khi `GET /api/device/anpr/latest` trả `customer = null`, kiosk hỏi tên và số điện thoại chủ xe rồi gửi kèm `owner: {name, phone, consent: true}` khi tạo lượt rửa.
   - Máy chủ tìm khách theo số điện thoại (hoặc tạo mới), lưu sự đồng ý (nguồn `kiosk`), tạo xe, lịch sử biển số và liên kết chủ xe, rồi gắn lượt rửa với khách và xe. Lần sau camera đọc biển này sẽ nhận ra khách.
   - Biển đã đăng ký: bỏ qua `owner`, không ghi đè gì. Số điện thoại của tài khoản nhân viên không bao giờ bị gắn xe. Gửi lại cùng `Idempotency-Key` không tạo trùng.
   - Lỗi: `422 OWNER_INVALID` (tên 2–60 ký tự, điện thoại `0` + 9 số, `consent` phải là `true`), `422 OWNER_REQUIRED` (chế độ `required`, biển chưa đăng ký mà thiếu `owner`).
5. **Camera cửa ra** gửi `direction: exit`: máy chủ ghi giờ xe ra thực tế vào lịch sử của lượt rửa gần nhất có cùng biển (trong 6 giờ). Trạng thái lượt rửa không đổi.

## Quy trình rửa, thời gian từng công đoạn, tự rửa và tiền mặt

Đặc tả đầy đủ: [docs/specs/wash-workflow.md](specs/wash-workflow.md).

- Loại khoang quyết định mô hình rửa: `SELF_SERVICE_BAY` là tự rửa (giá theo mode `self`), `AUTOMATIC_BAY` là rửa tự động (giá theo mode `automatic`).
- Quy trình và thời gian từng công đoạn do Super Admin cấu hình (`/api/v1/wash-workflows`). Đối tác và trạm chỉ chọn quy trình và chỉnh thời gian trong giới hạn ±% được cấp (`/api/v1/wash-workflow-assignments`).
- Kiosk nhận các quy trình đã áp dụng trong `GET /api/device/config` (`workflows`). Mỗi lượt rửa chụp lại cấu hình lúc tạo lượt, nên đổi cấu hình không ảnh hưởng lượt đang chạy.
- Gán quy trình riêng cho một gói: `configuration.kiosk.packages.<mã gói>.workflowCode`.
- Tiền mặt: bật trong `configuration.kiosk.cash`:
  - `staff: true`: nhân viên bấm "Đã thu" ở màn hình vận hành.
  - `acceptor: true`: máy nhận tiền giấy gửi sự kiện `cash.inserted`.
- Màn hình giám sát trực tiếp: `GET /api/v1/operations/wash-monitor?locationId=...`. Nhân viên xác nhận, bỏ qua hoặc xác nhận thay máy (có lý do) qua `POST /api/v1/operations/wash-sessions/{id}/steps/{n}`.

## Trạm nhiều kiosk, nhiều khoang (hàng chờ chung)

Cấu hình tại **Trạm W-station** (`/washconnect/operations/w-station`). Trang này lưu vào thiết bị có sẵn, không có bảng cấu hình riêng:

| Nơi lưu | Nội dung |
| --- | --- |
| `devices.configuration.kiosk.mode` | `single`: kiosk bán cho khoang của mình. `shared`: kiosk bán cho mọi khoang dùng hàng chờ chung |
| `devices.configuration.kiosk.laneCode`, `washModel`, `packageVehicleTypes` | Làn vào, kiểu rửa, gói bán cho loại xe nào |
| `devices.configuration.bay` của **máy rửa** gắn với khoang | `sharedQueue`, `vehicleTypes` (rỗng là mọi loại xe) |

Cài đặt khoang nằm ở máy rửa chứ không ở `location_bays`, vì `location_bays` thuộc bản duyệt mở trạm: thêm cột ở đó sẽ làm mất hiệu lực các trạm đã duyệt.

Hàng chờ chính là các lượt đang mở trong `machine_sessions`, không có bản sao thứ hai:

`pending_payment` (thuộc kiosk) → `paid` → `queued` (có số thứ tự) → `paid` + khoang (đã mời, thuộc máy của khoang) → `washing` → `completed`

- Xe được mời theo thứ tự tiền về, vào khoang trống đầu tiên hợp loại xe và kiểu rửa. Mỗi máy chỉ giữ một xe (`machine_sessions_device_open_unique`).
- Mời 3 phút chưa vào mà có xe khác cần khoang đó thì nhường một lượt. Hai lần chưa vào thì chờ nhân viên xếp lại.
- Khoang vừa mời mà máy báo lỗi thì xe giữ nguyên thứ tự và chờ khoang khác.
- Hàng chờ tự chạy mỗi khi có kiosk, máy, bảng gọi số hoặc trang nhân viên đọc dữ liệu, không cần tiến trình nền.
- `GET /device/queue`: bảng gọi số đọc cả hàng chờ; máy của khoang đọc `current` để biết xe nào rồi gửi `wash.started`, `wash.completed` cho đúng `visitId`. Máy chưa nối thì nhân viên bấm trên trang Trạm W-station.
- Camera ở làn vào gửi `laneCode` trùng với làn của kiosk.
- Bảng gọi số: mở `/kiosk/bang-goi`, dán khóa thiết bị của màn hình đó.

## Màn hình khách

Năm bước: Nhận diện, Dịch vụ, Thanh toán, Rửa xe, Xong. Sơ đồ khoang nhìn từ trên xuống vẽ trong `public/kiosk/canh.js`, lấy loại xe, tên khoang và bước rửa của đúng lượt đang phục vụ, không dùng tệp ảnh. Màu vàng chỉ dùng cho việc khách cần làm.

- Gói, giá, mô tả và loại xe lấy từ `GET /device/config`. Màn hình chào ghi giá thấp nhất của từng loại xe đang bán.
- Bước đang rửa tính theo `targetSeconds` của quy trình. Gói có `steps` riêng thì chia đều. Đây là thời gian dự kiến, không phải tín hiệu từ máy.
- Trạm nhiều kiosk: số khoang trống và thời gian chờ trước khi mua tính từ `GET /device/queue`.
- Nút Toàn màn hình nằm ở bảng kỹ thuật (`#ky-thuat`), khách không thấy.

## Đồng bộ giữa kiosk, máy rửa, màn hình ở trạm, app và Washconnect

Washconnect giữ bản duy nhất của gói, giá, khách, xe, đơn, tiền và lượt rửa. Các nơi khác chỉ đọc hoặc báo việc vừa xảy ra.

| Thay đổi | Ai đọc | Chậm nhất khoảng |
| --- | --- | --- |
| Gói, giá, tạm ngưng bán, cấu hình kiosk | Kiosk, theo `configVersion` của `heartbeat` | 20 giây |
| Lệnh từ xa | Kiosk, theo `pendingCommands` | 10 giây |
| Tiền về, bắt đầu rửa, rửa xong, lỗi máy | Kiosk, màn hình đầu khoang | 3 giây |
| Hàng chờ | Bảng gọi số, kiosk | 4 giây |
| Lượt đang rửa | Trang theo dõi và app của khách | 5 giây |
| Bản phần mềm màn hình mới | Mọi màn hình ở trạm tự tải lại khi không phục vụ khách | 5 phút |

- Giờ ghi trên sự kiện tính theo giờ máy chủ (`serverTime` của `heartbeat`), nên đồng hồ kiosk sai không làm sai giờ rửa.
- `remainingSeconds` là một con số chung: máy báo (`wash.progress`) thì theo máy, không thì lấy thời gian dự kiến trừ đi thời gian đã rửa.

### Nối máy rửa ở trạm một kiosk (`configuration.kiosk.machineLink = true`)

Bật ở trang Trạm W-station, ô "Máy rửa tự báo chạy và báo xong". Bộ điều khiển máy rửa dùng **khóa riêng của cùng thiết bị** với kiosk.

1. Bộ điều khiển gửi `POST /device/heartbeat` mỗi 10 đến 30 giây với `status` là `online`, `busy` hoặc `error`. Im lặng quá 90 giây hoặc báo `error` thì kiosk ngừng bán (`MACHINE_OFFLINE`). Nhịp của màn hình kiosk (`softwareVersion` bắt đầu bằng `kiosk-web`) không tính là nhịp của máy.
2. Đọc `GET /device/bay` mỗi 1 đến 2 giây. Khi `current.startRequestedAt` có giá trị và khoang an toàn thì chạy `current.programId`.
3. Gửi `wash.started`, `wash.progress` (`data.remainingSeconds`), rồi `wash.completed` hoặc `wash.faulted` cho `current.visitId`. Kiosk chỉ hiện theo, không tự tính là đã rửa xong.
4. Gói tự rửa: khách bấm "Tôi rửa xong" thì `current.stopRequestedAt` có giá trị.

Tắt `machineLink` thì kiosk tự tính giờ như trước. Cảm biến an toàn và nút dừng khẩn cấp vẫn phải nằm ở tủ điều khiển của máy, không dựa vào mạng.

### Màn hình đầu khoang

Mở `/kiosk/dau-khoang?bay=<mã khoang>` và dán khóa thiết bị của màn hình đó. Không ghi mã khoang thì trang hỏi một lần rồi nhớ. Trang dùng `GET /device/bay`, chạy cho cả hai mô hình. Mất kết nối quá 15 giây thì hiện "Dừng", không bao giờ mời xe vào khi chưa chắc.

## Lệnh từ xa

`POST /api/devices/{id}/commands` với `type` là `pause_sales`, `resume_sales`,
`test_program` (cần `payload.programId`), `reset_error`, `restart_app`,
`reload_config`. Tạm ngưng/mở bán có hiệu lực ngay ở backend. Kiosk lấy lệnh
qua `GET /api/device/commands` và báo lại `acknowledged → verified/failed`.

## Kiểm thử

```
pnpm --filter @workspace/api-server run test:payments
DATABASE_URL=postgresql://…/test_db pnpm --filter @workspace/api-server run test:device-kiosk
```

Hàng chờ chung: `pnpm --filter @workspace/api-server run test:station-queue`.

## Gửi lại sự kiện và mất kết nối

- Gửi lại cùng `eventId` là an toàn: sự kiện đã nhận không bị tính hai lần, sự kiện từng bị từ chối sẽ được xét lại theo trạng thái hiện tại.
- Giờ gửi lên muộn hơn giờ máy chủ được tính bằng giờ máy chủ.
- Thiết bị từng kết nối mà im lặng quá 5 phút được coi là mất kết nối, và khoang của máy đó không được mời xe vào.

## Trang theo dõi của khách

Lượt rửa trả về `trackId`. Kiosk đổi `trackId` thành mã QR mở trang `/washconnect/kiosk/theo-doi.html#<trackId>` để khách xem số thứ tự, khoang được mời, biên nhận và khoản tiền trạm đang giữ.

Trang gọi `GET /api/public/washes/{trackId}`, không cần đăng nhập. API này chỉ đọc, không trả tên hay số điện thoại, và ngừng trả lời sau 90 ngày. `phase` gồm `unpaid`, `waiting`, `called`, `held`, `washing`, `done`, `problem`, `cancelled`. `callEndsAt` chỉ có ở trạm dùng hàng chờ chung.

## Ảnh trên màn hình kiosk

Kiosk chọn ảnh theo thứ tự: ảnh trạm đặt ở trang Trạm W-station (`station.photos`), ảnh có sẵn đi kèm kiosk (`public/kiosk/anh`), rồi sơ đồ khoang. Ảnh không mở được thì kiosk tự lùi một bậc, việc bán và rửa không bị ảnh hưởng.

- Ảnh gói lấy từ ô Ảnh minh họa của dịch vụ (`packages[].imageUrl`), chỉ hiện khi gói bán cho một loại xe trên kiosk đó.
- Lúc mời xe vào, máy dừng và mời xe ra, màn hình luôn dùng sơ đồ có mũi tên.
- Chỉ nhận đường dẫn `https://`.
