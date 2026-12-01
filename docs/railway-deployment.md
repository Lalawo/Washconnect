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

Công cụ migration hiện tại của repository chủ động từ chối migration vào
production. Không vượt qua giới hạn này bằng cách gắn nhãn database Railway thành
`development` hoặc `test`, và không chạy migration tự động khi ứng dụng khởi
động. Trước lần chạy thật đầu tiên, cần tạo database đích, chuẩn bị và xác minh
khả năng backup/restore do nhà cung cấp quản lý, sau đó duyệt riêng việc khởi
tạo schema production. Cần rà soát migration guard cho database đích trước khi
áp dụng thay đổi schema.

Trong lúc chuẩn bị gói này, không có migration production hay nhập database nào
được chạy.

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
