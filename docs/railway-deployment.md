# Chạy WashConnect trên Railway

Đây là monorepo pnpm. `Dockerfile` ở thư mục gốc đóng gói SmartWash,
WashConnect và API vào cùng một dịch vụ Railway:

- `/` — SmartWash
- `/washconnect/` — WashConnect
- `/api/*` — API

Hai portal và API dùng chung một domain nên các yêu cầu API từ trình duyệt
không cần CORS. Gói xuất không chứa secrets, dữ liệu database hay tệp trong
Replit App Storage.

## Deploy từ file ZIP

1. Giải nén `washconnect-railway.zip` vào một thư mục và mở terminal tại
   thư mục `washconnect-railway`.
2. Tạo project Railway, thêm PostgreSQL và một application service.
3. Cài Railway CLI, đăng nhập bằng `railway login`, rồi liên kết thư mục với
   project/service bằng `railway link`.
4. Đặt các biến runtime và build trong Railway Variables, sau đó chạy
   `railway up` ngay tại thư mục đã giải nén.

Có thể thay bước 3–4 bằng cách kết nối một Git repository vào application
service. Railway sẽ build từ Dockerfile ở root.

## Tạo dịch vụ Railway

1. Tạo project Railway và thêm một dịch vụ PostgreSQL.
2. Thêm repository này thành một application service, giữ thư mục gốc repo làm
   root. Railway sẽ nhận diện `Dockerfile` ở root.
3. Thêm biến runtime theo `railway.env.example`. Đặt `DATABASE_URL` tham chiếu
   đến database Railway, ví dụ `${{Postgres.DATABASE_URL}}`.
4. Đặt `VITE_CLERK_PUBLISHABLE_KEY` ở build variables bằng publishable key của
   Clerk instance dùng cho domain bên ngoài. Đặt `CLERK_PUBLISHABLE_KEY` và
   `CLERK_SECRET_KEY` ở runtime variables.
5. Đặt health-check path là `/api/healthz`. Endpoint này kiểm tra kết nối
   PostgreSQL và trả lỗi nếu database không truy cập được.
6. Tạo domain Railway, sau đó cấu hình domain được phép và trang đăng nhập trong
   Clerk trước khi mời người dùng.

Dockerfile nhận hai giá trị `VITE_CLERK_*` khi build. Nếu đổi chúng, cần build
lại. Không đặt Clerk secret key vào biến `VITE_*`.

## Cấu hình Clerk

- Nếu dùng Clerk custom Frontend API domain, hoàn tất DNS trong Clerk và để
  `VITE_CLERK_PROXY_URL` trống.
- Nếu dùng proxy của ứng dụng, đặt
  `VITE_CLERK_PROXY_URL=https://<domain-cua-ban>/api/__clerk` ở build variables
  và cấu hình cùng proxy URL trong Clerk production instance. `CLERK_SECRET_KEY`
  chỉ đặt ở runtime secrets trên Railway.

Hãy dùng Clerk production instance cho domain thật. Credentials Replit-managed
không được đóng gói.

## Lưu trữ tệp

Railway không có Replit object-storage sidecar. API đã hỗ trợ Google Cloud
Storage cho môi trường bên ngoài:

1. Tạo GCS bucket và service account chỉ có quyền cần thiết trên bucket đó.
2. Đặt nội dung JSON credentials vào Railway secret
   `GCS_SERVICE_ACCOUNT_JSON`. Không commit tệp JSON và không gửi nội dung tệp
   vào chat.
3. Đặt `PRIVATE_OBJECT_DIR` và `PUBLIC_OBJECT_SEARCH_PATHS` theo đường dẫn
   bucket, ví dụ `/ten-bucket/private` và `/ten-bucket/public`.
4. Cấu hình CORS của bucket để cho phép upload từ domain production. Gói này
   không chuyển các object đang nằm trong Replit App Storage; nếu cần, phải di
   chuyển riêng.

Service account cần quyền đọc/ghi object và ký URL V4. Sau deploy hãy thử upload
và tải xuống một tài liệu private.

## Database và an toàn dữ liệu

Gói xuất không chứa database dump hay các script seed dữ liệu kiểm thử và không
chuyển các dòng dữ liệu từ Replit Development sang Railway. Không dùng database
Replit Development cho ứng dụng đang chạy thật.

Lưu ý: một số màn hình hiện vẫn dùng dữ liệu mẫu cục bộ trong
`artifacts/washconnect/src/lib/mockData.ts` (ví dụ tự rửa, rửa tự động, hỗ trợ
và dashboard). Gói có thể chạy để staging/kiểm thử giao diện, nhưng cần thay
những màn hình đó bằng API thật trước khi mở công khai.

### Khởi tạo schema lần đầu trên Railway

Chỉ dùng quy trình này cho PostgreSQL Railway mới, đang trống. Lệnh bootstrap
không nhập dữ liệu từ Replit Development và không chạy seed script kiểm thử.
Các migration có một số master/reference rows như country, permissions,
payment methods, vehicle/wash models và service/package configuration.

1. Trên Railway, xác nhận đúng project, environment và PostgreSQL service.
   Tạo/kiểm tra backup và xác nhận có thể khôi phục trước khi tiếp tục.
2. Trong Variables của service dùng cho lệnh một lần, tham chiếu biến Railway:
   - `MIGRATION_DATABASE_URL=${{Postgres.DATABASE_URL}}`
   - `DB_MIGRATION_EXPECT_HOST` — host trong Railway database URL.
   - `DB_MIGRATION_EXPECT_DATABASE` — database name từ PostgreSQL service.
   - `DB_MIGRATION_EXPECT_USER` — database username từ PostgreSQL service.
3. Chạy migration status ở chế độ chỉ đọc trước. Kết quả phải nhận diện đúng
   host/database/user, trạng thái `EMPTY`, và `railwayBootstrapReady: true`:

   ```sh
   railway run pnpm --filter @workspace/db run migration:railway:status
   ```

4. Chỉ khi đúng database trống, backup đã kiểm tra, và app chưa kết nối/ghi vào
   database đó, chạy lệnh khởi tạo đầy đủ `0000`–`0027`:

   ```sh
   railway run pnpm --filter @workspace/db run migration:railway:bootstrap -- --confirm-railway-production-bootstrap
   ```

   Lệnh yêu cầu target Railway tường minh, host/database/user khớp chính xác,
   database trống, `MIGRATION_DATABASE_URL` và cờ xác nhận. Nó từ chối schema,
   bảng, sequence, view, routine hoặc kiểu dữ liệu đã tồn tại; không chạy theo
   `DATABASE_URL` mặc định và không hỗ trợ chạy một phần.
5. Xác nhận kết quả có trạng thái `TRACKED`, migration cuối là
   `0027_naive_silk_fever`, rồi kiểm tra `/api/healthz` sau khi cấu hình runtime
   `DATABASE_URL=${{Postgres.DATABASE_URL}}`.
6. Gỡ các biến `MIGRATION_DATABASE_URL`, `DB_MIGRATION_EXPECT_HOST`,
   `DB_MIGRATION_EXPECT_DATABASE` và `DB_MIGRATION_EXPECT_USER` nếu chúng chỉ
   được tạo để chạy migration một lần.

Chế độ Railway chỉ cho phép `status` đọc dữ liệu và `bootstrap` trên database
trống; các lệnh `push`, `baseline` và `migrate` vẫn bị chặn cho production.
Không đặt `DB_MIGRATION_TARGET=development` hoặc `test` để lách giới hạn.
Bootstrap tạo schema và các master/reference rows trong migration, nhưng không
tạo hồ sơ partner/customer/site demo. Nó không tự chạy khi app khởi động.

Nếu lệnh bootstrap dừng giữa chừng, **không chạy lại bootstrap**. Chạy status
chỉ đọc để xem trạng thái, giữ backup nguyên vẹn và xử lý/reconcile riêng trước
khi thử tiếp. Lệnh không xóa hoặc tự rollback database khi có lỗi.

## Kiểm tra sau khi cấu hình

Sau khi schema được khởi tạo và đã đặt đủ biến Railway:

1. Xác nhận deployment build thành công từ `Dockerfile` ở root.
2. Kiểm tra `/api/healthz` báo database khỏe.
3. Mở `/` và `/washconnect/`; thử đăng nhập, một màn hình gọi API và upload/
   download tài liệu private.
4. Gắn custom domain và TLS trong Railway, rồi kiểm tra lại bằng domain đó.

## Kiểm tra Docker trên máy cá nhân

Chạy từ thư mục gốc repo và truyền Clerk publishable key vào build:

```sh
docker build \
  --build-arg VITE_CLERK_PUBLISHABLE_KEY=pk_... \
  -t washconnect-railway .
docker run --rm -p 3000:3000 \
  -e PORT=3000 \
  -e DATABASE_URL=postgresql://... \
  -e CLERK_SECRET_KEY=sk_... \
  -e CLERK_PUBLISHABLE_KEY=pk_... \
  -e PLATFORM_ADMIN_EMAIL=admin@example.com \
  washconnect-railway
```

Khi triển khai thật, giữ secrets trong Railway Variables và tham chiếu
`DATABASE_URL` đến PostgreSQL Railway.
