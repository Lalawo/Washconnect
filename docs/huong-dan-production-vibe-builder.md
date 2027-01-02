# Đưa WashConnect bản production lên Vibe Host Builder

Áp dụng từ bản **v1.0.0**. Gói khuyến nghị: Vibe Host **Builder** (2 vCPU, 4 GB RAM,
5 GB NVMe). Gói này đủ cho một ứng dụng WashConnect và một database PostgreSQL.

## Hai môi trường, hai nhánh

| Môi trường | Nhánh chạy | Khi nào được cập nhật |
|---|---|---|
| Thử nghiệm (staging, tuỳ chọn) | `vibe-deploy` | Mỗi lần có code mới trên `main` |
| **Production** | `vibe-production` | **Chỉ khi tạo tag phiên bản** `v1.0.0`, `v1.1.0`, … |

GitHub Actions (`.github/workflows/vibe-release.yml`) tự build, chạy test, rồi đẩy
bản chạy sẵn lên nhánh tương ứng. Code mới trên `main` **không** tự đi vào
production. Production chỉ đổi khi có người tạo tag phiên bản.

## Bước 1 — Chuẩn bị

1. **Tên miền** (ví dụ `washconnect.vn`). Cần có tên miền thì mới dùng được
   đăng nhập Clerk bản production.
2. **Clerk production**: trong Clerk Dashboard chọn ứng dụng → *Create production
   instance* → nhập tên miền → thêm các bản ghi DNS (CNAME) mà Clerk yêu cầu tại
   nơi quản lý tên miền → đợi Clerk báo *Verified*. Lấy `pk_live_…` và `sk_live_…`.
   - Nếu chưa có tên miền thì có thể tạm dùng khoá `pk_test_`/`sk_test_`. Khoá này
     giới hạn số người dùng và hiện nhãn "Development" khi đăng nhập, nên không
     dùng cho khách thật.
3. Email Super Admin (ví dụ `qoqohcm@gmail.com`).

## Bước 2 — Database

Trên Vibe tạo **PostgreSQL mới** (database trống) và chép chuỗi kết nối làm
`DATABASE_URL`. Không dùng lại database thử nghiệm cũ.

Bật **sao lưu tự động** cho database nếu Vibe có tuỳ chọn này.

## Bước 3 — Ứng dụng

1. Tạo Project / Application → nguồn **GitHub** `Lalawo/Washconnect`.
2. Nhánh: **`vibe-production`**.
3. Build: để Vibe tự nhận (Railpack/Nixpacks). Không cần chọn Dockerfile.
4. Port: **3000**. Health check: `/api/healthz`.
5. Bật **Auto deploy** nếu muốn: tạo tag mới là production tự cập nhật.
6. Biến môi trường:

| Biến | Giá trị | Bắt buộc |
|---|---|---|
| `NODE_ENV` | `production` | có |
| `DATABASE_URL` | chuỗi kết nối ở Bước 2 | có |
| `CLERK_PUBLISHABLE_KEY` | `pk_live_…` | có |
| `CLERK_SECRET_KEY` | `sk_live_…` (chỉ để ở đây, không đưa lên GitHub) | có |
| `PLATFORM_ADMIN_EMAIL` | email Super Admin | có |
| `AUTO_INIT_DATABASE` | `true`: tạo bảng khi database trống | có |
| `AUTO_MIGRATE_DATABASE` | `true`: tự thêm bảng/cột mới khi lên phiên bản | nên có |
| `CLERK_PROXY_URL` | `https://<tên-miền>/api/__clerk` (chỉ khi bật proxy ở Clerk) | không |
| `SEPAY_WEBHOOK_API_KEY` / `CASSO_WEBHOOK_SECRET` | khi dùng tự xác nhận chuyển khoản | không |
| `MOMO_*`, `ZALOPAY_*`, `VNPAY_*` | khi có hợp đồng ví; **phải** đặt cả URL production (`MOMO_ENDPOINT`, `ZALOPAY_ENDPOINT`, `VNPAY_PAYMENT_URL`), nếu không tiền đi vào môi trường sandbox | không |
| `PAYMENT_SANDBOX` | `true` để hiện ví thử nghiệm trên máy chủ **thử nghiệm**; production không đặt | không |
| `GCS_SERVICE_ACCOUNT_JSON`, `PRIVATE_OBJECT_DIR` | khi dùng tải tài liệu hồ sơ trạm (Google Cloud Storage) | không |

7. Bấm **Deploy**.

## Bước 4 — Kiểm tra lần chạy đầu

Trong Runtime logs phải thấy lần lượt:

1. `Database migration status` với `state: EMPTY`
2. `Database initialised.`
3. `Server listening`

Mở `https://<tên-miền>/api/healthz` phải thấy `{"status":"ok"}`. Sau đó đăng nhập
bằng email Super Admin tại `/washconnect/`.

## Bước 5 — Tên miền

Trong Vibe, gắn tên miền vào ứng dụng và bật SSL. Tại nơi quản lý tên miền, trỏ
bản ghi DNS theo hướng dẫn của Vibe. Sau đó thêm tên miền này vào Clerk
(*Domains*) nếu chưa thêm ở Bước 1.

## Cập nhật phiên bản

1. Code mới được merge vào `main` và kiểm tra trên staging.
2. Tạo tag phiên bản mới trên GitHub (*Releases → Draft a new release → tag
   `v1.1.0`*). Actions build và đẩy lên `vibe-production`.
3. Vibe tự Deploy (hoặc bấm Deploy). Khi khởi động, nếu có migration mới:
   - Chỉ thêm bảng/cột: tự áp dụng (`Applying pending migrations` → `Database upgraded.`).
   - Có câu lệnh xoá/đổi dữ liệu (DROP, TRUNCATE, DELETE, đổi kiểu cột): ứng dụng
     **dừng** và không đụng vào dữ liệu. Cần sao lưu rồi áp dụng thủ công.
   - Database lệch cấu trúc hoặc lạ: ứng dụng dừng, không ghi gì.

Lỗi khi khởi động: **không** xoá database, **không** bấm chạy lại liên tục. Chụp
30–50 dòng log đầu tiên để xử lý.

## Hạn chế đã biết của v1.0.0

- Tải tài liệu hồ sơ trạm cần Google Cloud Storage (`GCS_SERVICE_ACCOUNT_JSON`).
- Camera ANPR và máy rửa tự động cần thiết bị thật kết nối qua API kiosk/thiết bị.
  Không có thiết bị thì nhân viên thao tác tay trên màn hình.
- Màn hình quản trị *quy trình rửa & thời gian từng công đoạn* trên WashConnect sẽ
  có ở bản sau. API và kiosk đã hỗ trợ.
