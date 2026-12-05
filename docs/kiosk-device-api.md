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
