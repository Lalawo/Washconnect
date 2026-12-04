# Go-live checklist — WashConnect / SmartWash

Tài liệu này bổ sung cho `docs/railway-deployment.md`. Làm theo thứ tự; mỗi
mục phải có người xác nhận trước khi mở cho người dùng thật.

## 1. Thay đổi đã thực hiện trong đợt review go-live

**API server (`artifacts/api-server`)**

- Kiểm tra cấu hình khi khởi động (`src/lib/runtimeConfig.ts`):
  - Dừng ngay nếu chạy `NODE_ENV=development` trên môi trường hosted
    (Railway/Replit Deployment/Cloud Run/Fly/Render). Chế độ development bật
    cổng vào không cần mật khẩu với quyền Super Admin, nên cấu hình sai biến
    này là lỗ hổng nghiêm trọng.
  - Bắt buộc `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` ở
    production; cảnh báo khi dùng key Clerk test hoặc thiếu
    `PLATFORM_ADMIN_EMAIL` / cấu hình lưu trữ.
- Security headers (`src/middlewares/security.ts`): `nosniff`,
  `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, `Permissions-Policy`,
  HSTS (production), `Cache-Control: no-store` cho `/api`, tắt `X-Powered-By`.
- Rate limit `/api` theo IP (mặc định 600 request/phút, chỉnh bằng
  `API_RATE_LIMIT_PER_MINUTE`, `0` để tắt). Bộ đếm nằm trong bộ nhớ của từng
  process — nếu scale nhiều replica, đặt rate limit ở edge.
- `trust proxy` (mặc định 1 hop ở production) để IP client và giao thức đúng
  sau proxy Railway.
- Giới hạn body JSON (mặc định `2mb`, biến `JSON_BODY_LIMIT`) — trước đây dùng
  mặc định 100kb của Express, có thể làm hỏng import dữ liệu master lớn.
- `/api/*` không tồn tại trả JSON 404; lỗi không xử lý trả JSON 500 chung,
  không lộ stack trace/SQL; lỗi được ghi log qua pino.
- Graceful shutdown khi nhận `SIGTERM`: ngừng nhận kết nối, đóng pool
  PostgreSQL, timeout cưỡng bức 15 giây. `keepAliveTimeout` 65 giây để tránh
  502 ngắt quãng sau proxy.
- Pool PostgreSQL có `max`, timeout kết nối/idle và listener lỗi (trước đây
  lỗi của client idle có thể làm sập process).
- Static frontend: file trong `/assets` (có hash) cache 1 năm; `index.html`
  luôn `no-cache` để bản deploy mới có hiệu lực ngay.
- Thông báo `schema_not_ready` không còn nhắc tới Replit.

**Frontend**

- WashConnect `/support` trước đây hiển thị ticket giả từ `mockData.ts`; nay
  chuyển hướng sang `/incidents` (Incident Management dùng API thật, phân quyền
  theo phạm vi).
- Gỡ toàn bộ trang không còn được định tuyến nhưng vẫn nằm trong source:
  - WashConnect: `dashboard.tsx`, `self-service.tsx`, `auto-wash.tsx`,
    `support.tsx`, `membership.tsx`, `settings.tsx`, `stations.tsx`,
    `modules/Programs.tsx`, `modules/WashBoxOverview.tsx`,
    `modules/WebSettings.tsx`, `lib/mockData.ts`.
  - SmartWash: các trang `admin*.tsx`, `kiosk.tsx` (biển số cố định, QR giả,
    tự “xác nhận thanh toán” sau 2 giây), `wash.tsx`, `scan.tsx`,
    `sessions.tsx`, `wallet.tsx`, `membership.tsx`, `technician.tsx`,
    `home.tsx`, `login.tsx`, `not-found.tsx`, `components/layout/AppLayout.tsx`.

**Triển khai**

- `railway.json`: build bằng Dockerfile, health check `/api/healthz`, restart
  khi lỗi, overlap/draining khi deploy.
- `Dockerfile`: `EXPOSE`, `STOPSIGNAL SIGTERM`.
- `.dockerignore` / `.gitignore`: loại `.config/` (dữ liệu cache Docker/Chromium
  của Replit) và file `.env`.
- `railway.env.example`: bổ sung các biến vận hành tuỳ chọn.

## 2. Trước khi deploy

- [ ] Chạy trên máy có mạng: `pnpm install --frozen-lockfile`,
      `pnpm exec tsc --build --force`, `pnpm run build` — phải pass.
- [ ] Chạy test: `pnpm --filter @workspace/api-server run test:franchise`,
      `test:payment-config`; `pnpm --filter @workspace/db run test:migration-safety`;
      các integration test với database test.
- [ ] Clerk **production instance**: domain thật, `pk_live_`/`sk_live_`,
      cấu hình redirect URL cho `/` và `/washconnect/`.
- [ ] GCS bucket + service account quyền tối thiểu; CORS bucket cho domain
      production.
- [ ] Đặt đủ biến trong `railway.env.example`. Kiểm tra lại
      `NODE_ENV=production`.

## 3. Database

- [ ] PostgreSQL Railway mới, có backup tự động và đã thử khôi phục.
- [ ] `migration:railway:status` → `EMPTY`, `railwayBootstrapReady: true`.
- [ ] `migration:railway:bootstrap -- --confirm-railway-production-bootstrap`
      → `TRACKED`, migration cuối `0027_naive_silk_fever`.
- [ ] Gỡ các biến `MIGRATION_DATABASE_URL` / `DB_MIGRATION_EXPECT_*` sau khi
      xong.
- [ ] **Không** chạy các script `seed-*-test-data` trên production.

## 4. Sau khi deploy (smoke test)

- [ ] `GET /api/healthz` → `{"status":"ok"}`.
- [ ] Response có header `Strict-Transport-Security`, `X-Content-Type-Options`.
- [ ] `GET /api/khong-ton-tai` (sau đăng nhập) → JSON 404.
- [ ] Đăng nhập bằng `PLATFORM_ADMIN_EMAIL`, gọi claim Super Admin một lần;
      lần gọi thứ hai phải trả 409.
- [ ] Super Admin gán role/phạm vi cho một Partner Admin và một Location
      Manager; xác nhận mỗi người chỉ thấy dữ liệu trong phạm vi của mình.
- [ ] Mở `/`, `/staff`, `/customer`, `/business`, `/washconnect/` — không có
      nút “vào thử không cần tài khoản”.
- [ ] Upload và tải xuống một tài liệu private trong hồ sơ site.
- [ ] Tạo một visit → xác nhận đơn → ghi nhận thanh toán → đóng ca; đối chiếu
      số liệu trong báo cáo.
- [ ] Redeploy một lần để xác nhận graceful shutdown không gây lỗi cho người
      dùng đang thao tác.

## 5. Hạn chế còn lại (không chặn go-live, cần lên kế hoạch)

- Các màn hình đang hiển thị trạng thái “chưa kết nối API” một cách minh bạch:
  - SmartWash Staff: **Báo cáo trạm** (`/staff/reports`).
  - WashConnect Partner: **Programs & Packages** và **Staff** theo phạm vi đối
    tác (`/partner-modules/*`).
  Cần thêm endpoint trong `lib/api-spec/openapi.yaml`, chạy codegen, rồi nối
  UI.
- Kiosk tự phục vụ chưa có phiên bản dùng API thật (bản mô phỏng đã bị gỡ).
  Cần tích hợp cổng thanh toán (VietQR/ví/thẻ) với webhook xác nhận phía
  server trước khi bật kiosk.
- Rate limit trong bộ nhớ chỉ đúng với 1 replica.
- Chưa có giám sát lỗi tập trung (Sentry hoặc tương đương) và cảnh báo uptime;
  nên bật trước khi mở rộng người dùng.
