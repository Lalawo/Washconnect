# Hướng dẫn đưa WashConnect lên Nhân Hòa Vibe Hosting

> **Bản production (từ v1.0.0, gói Vibe Host Builder):** xem
> [`huong-dan-production-vibe-builder.md`](huong-dan-production-vibe-builder.md).
> Tài liệu này là hướng dẫn gốc cho môi trường thử nghiệm (nhánh `vibe-deploy`).

Dành cho người không lập trình. Làm lần lượt từ Bước 1 đến Bước 9; mỗi bước
chỉ thao tác trên trang web, không cần gõ lệnh.

## Tổng quan: hệ thống chạy thế nào

| Thành phần | Dùng để làm gì | Chi phí |
|---|---|---|
| **GitHub** | Lưu mã nguồn và tự động “đóng gói” (build) bản chạy | Miễn phí |
| **Vibe Hosting Starter** (Nhân Hòa) | Chạy website và cơ sở dữ liệu | 50.150 đ/tháng |
| **Clerk** | Đăng nhập/đăng ký tài khoản | Có gói miễn phí |
| **Tên miền** | Ví dụ `washconnect.vn` | Theo nhà đăng ký |
| Google Cloud Storage *(tuỳ chọn)* | Lưu tài liệu tải lên (hồ sơ site) | Theo dung lượng dùng |

**Vì sao không build trực tiếp trên host?** Gói Starter chỉ có 2 GB RAM và
3 GB ổ đĩa. Việc build hệ thống này cần nhiều hơn thế. Vì vậy GitHub sẽ build
giúp (miễn phí), rồi tạo sẵn một nhánh tên **`vibe-deploy`** chỉ chứa bản đã
build (vài chục MB). Vibe Hosting chỉ cần lấy nhánh này về và chạy.

Sau khi build sẵn, hệ thống dùng khoảng 200–400 MB RAM, phù hợp gói Starter.
Nếu dữ liệu tăng nhiều (hàng trăm nghìn giao dịch) hoặc cần chạy thêm dịch vụ,
nâng lên gói Builder (4 GB RAM, 5 GB ổ đĩa).

**Trước khi bắt đầu, hỏi bộ phận hỗ trợ Nhân Hòa (24/7) hai câu:**

1. “Gói Vibe Hosting Starter có tạo được **PostgreSQL** làm một Project riêng
   không? Dung lượng database có tính vào 3 GB NVMe không? Có sao lưu tự động
   không?”
2. “Khi tạo Project từ GitHub, tôi có chọn được **nhánh (branch)** và build
   bằng **Dockerfile** không? Ứng dụng nghe ở **cổng 3000**.”

Nếu câu 1 là “không”, dùng PostgreSQL miễn phí bên ngoài (Neon.tech hoặc
Supabase) — xem mục *Phương án dự phòng* ở cuối.

---

## Bước 1 — Chuẩn bị tài khoản

1. Tạo tài khoản **GitHub**: <https://github.com/signup>
2. Cài **GitHub Desktop** (Windows/Mac): <https://desktop.github.com>, đăng
   nhập bằng tài khoản GitHub vừa tạo.
3. Tạo tài khoản **Clerk**: <https://dashboard.clerk.com/sign-up>
4. Có sẵn **tên miền** và quyền vào trang quản lý DNS của tên miền đó.
5. Mua gói **Vibe Hosting Starter** tại Nhân Hòa.
6. Quyết định **email Super Admin** — email của người quản trị cao nhất, ví dụ
   `admin@congty.vn`. Ghi lại, dùng ở Bước 5 và Bước 8.

## Bước 2 — Đưa mã nguồn lên GitHub

1. Giải nén file `Dev-Wa-golive.zip`. Bạn sẽ có thư mục **`Dev-Wa`**.
2. Mở GitHub Desktop → **File → Add local repository…** → chọn thư mục
   `Dev-Wa` → **Add repository**.
3. Bấm **Publish repository** (góc trên). Đặt tên, ví dụ `washconnect`.
   **Giữ dấu tích “Keep this code private”** → **Publish repository**.
4. Mở trình duyệt vào `https://github.com/<tên-tài-khoản>/washconnect` và kiểm
   tra mã nguồn đã có trên đó.

> Repository phải để **Private**. Trong mã nguồn không có mật khẩu, nhưng đây
> là tài sản của bạn.

## Bước 3 — Cấu hình đăng nhập Clerk

1. Vào <https://dashboard.clerk.com> → **Create application** → đặt tên
   `WashConnect` → bật **Email** (và Google nếu muốn) → **Create**.
2. Ở góc trên, chuyển từ **Development** sang **Production** → **Create
   production instance** → nhập tên miền chính của bạn (ví dụ
   `washconnect.vn`).
3. Vào **Domains** → chọn cách cấu hình **Proxy** (không dùng CNAME) và nhập:
   `https://<tên-miền-của-bạn>/api/__clerk`
   *(Nếu Clerk vẫn yêu cầu thêm bản ghi DNS cho email, thêm đúng các bản ghi
   Clerk hiển thị vào trang DNS của tên miền.)*
4. Vào **API Keys** (của bản Production) và chép lại:
   - **Publishable key** — bắt đầu bằng `pk_live_…`
   - **Secret key** — bắt đầu bằng `sk_live_…` *(bí mật, không gửi cho ai)*
5. Vào **Paths** (hoặc *Account Portal / Redirects*): đặt trang đăng nhập là
   `/sign-in`, đăng ký là `/sign-up`.

## Bước 4 — Cho GitHub tự build bản chạy

Không cần thêm secret nào trên GitHub: website đọc key Clerk từ máy chủ
(biến `CLERK_PUBLISHABLE_KEY` trên Vibe) mỗi khi tải trang.

1. Vào tab **Actions** của repository. Nếu GitHub hỏi, bấm **I understand my
   workflows, go ahead and enable them**.
2. Chọn **Build release for Vibe Hosting** → **Run workflow** → **Run
   workflow** (bấm một lần).
3. Đợi 2–3 phút. Dấu ✅ xanh là thành công; repository có thêm nhánh
   **`vibe-deploy`**.

> Nếu thấy ❌ đỏ: bấm vào lần chạy → bấm bước bị đỏ → chụp màn hình phần chữ đỏ
> gửi cho lập trình viên (hoặc gửi lại cho Claude). Không cần sửa gì trên host.

Từ nay, mỗi khi mã nguồn ở nhánh `main` thay đổi, GitHub tự build lại và cập
nhật `vibe-deploy`.

## Bước 5 — Tạo cơ sở dữ liệu PostgreSQL trên Vibe Hosting

1. Đăng nhập trang quản lý Vibe Hosting → tạo **Project mới** → chọn
   **PostgreSQL**.
2. Đặt tên `washconnect-db`, mật khẩu mạnh (ít nhất 20 ký tự, không dấu).
3. Sau khi tạo, tìm mục **Connection string / Internal URL**, có dạng:
   `postgresql://user:matkhau@host:5432/tendb`
   Chép lại — đây là `DATABASE_URL`. Nếu có cả URL nội bộ (internal) và URL
   công khai (public), **dùng URL nội bộ**.
4. Bật **sao lưu tự động** nếu có tuỳ chọn.

## Bước 6 — Tạo ứng dụng trên Vibe Hosting

1. Tạo **Project mới** → chọn nguồn **GitHub** → cấp quyền cho Vibe đọc
   repository `washconnect`.
2. Chọn **nhánh `vibe-deploy`** (không phải `main`).
3. Kiểu build: **Dockerfile** (file `Dockerfile` nằm ở thư mục gốc của nhánh).
4. Cổng ứng dụng (Port): **3000**.
5. Health check (nếu có ô này): đường dẫn `/api/healthz`.
6. Bật **Auto deploy** (tự triển khai khi nhánh thay đổi).
7. Thêm **biến môi trường (Environment variables)**:

   | Tên biến | Giá trị |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | chuỗi kết nối ở Bước 5.3 |
   | `CLERK_PUBLISHABLE_KEY` | `pk_…` (cùng một ứng dụng Clerk với secret key) |
   | `CLERK_SECRET_KEY` | `sk_…` |
   | `CLERK_PROXY_URL` | *(chỉ khi đã có tên miền và bật proxy ở Clerk)* `https://<tên-miền>/api/__clerk` |
   | `PLATFORM_ADMIN_EMAIL` | email Super Admin (Bước 1.6) |
   | `AUTO_INIT_DATABASE` | `true` *(chỉ cho lần chạy đầu)* |

   Không bắt buộc ngay — chỉ cần khi dùng chức năng tải tài liệu lên:
   `GCS_SERVICE_ACCOUNT_JSON`, `PRIVATE_OBJECT_DIR`,
   `PUBLIC_OBJECT_SEARCH_PATHS` (xem `docs/railway-deployment.md`, mục *Lưu
   trữ tệp*).

8. Bấm **Deploy / Publish**.

## Bước 7 — Kiểm tra lần chạy đầu

1. Mở **Logs** của ứng dụng. Lần đầu bạn sẽ thấy lần lượt:
   - `Empty database detected; creating schema…`
   - `Database initialised.`
   - `Server listening`
2. Mở địa chỉ tạm Vibe cấp (hoặc tên miền ở Bước 8) thêm `/api/healthz`.
   Phải thấy: `{"status":"ok"}`.
3. **Sau khi đã thấy `Database initialised.`**: vào biến môi trường, **xoá
   biến `AUTO_INIT_DATABASE`** rồi lưu (ứng dụng sẽ khởi động lại).

> Nếu log báo `Database is in state …` hoặc `Database initialisation failed`:
> **không** xoá database, **không** bấm chạy lại nhiều lần. Chụp log gửi lập
> trình viên. Cơ chế này cố ý dừng để không ghi đè dữ liệu.

> Nếu log báo `NODE_ENV=development is not allowed…` hoặc `… is required in
> production`: kiểm tra lại các biến ở Bước 6.7 (gõ đúng tên, không thừa dấu
> cách).

## Bước 8 — Gắn tên miền

1. Trong Project ứng dụng → **Domains** → thêm tên miền (ví dụ
   `washconnect.vn`).
2. Vibe sẽ hiển thị bản ghi DNS cần tạo (thường là bản ghi **A** hoặc
   **CNAME**). Vào trang quản lý DNS của tên miền và tạo đúng như vậy.
3. Đợi 5–30 phút; SSL (https) được cấp tự động.
4. Tên miền phải **trùng** với tên miền đã khai báo trong Clerk (Bước 3).

## Bước 9 — Đăng nhập lần đầu và tạo Super Admin

1. Mở `https://<tên-miền>/washconnect/` → **Đăng ký tài khoản** bằng đúng
   email `PLATFORM_ADMIN_EMAIL`.
2. Sau khi đăng nhập, màn hình báo “Chưa được cấp quyền vào cổng” → bấm
   **Khởi tạo Super Admin**. Việc này chỉ làm được **một lần**.
3. Bạn vào được cổng quản trị. Từ đây tạo Tổ chức → Đối tác → Địa điểm, và cấp
   quyền cho các tài khoản khác ở mục **Người dùng & quyền truy cập**.
4. Địa chỉ các cổng:
   - Quản trị / đối tác: `https://<tên-miền>/washconnect/`
   - Nhân viên trạm: `https://<tên-miền>/staff`
   - Khách hàng: `https://<tên-miền>/customer`
   - Doanh nghiệp: `https://<tên-miền>/business`

## Danh sách kiểm tra sau khi lên

- [ ] `/api/healthz` trả `{"status":"ok"}`.
- [ ] Đăng nhập Super Admin được; người khác đăng ký mới thì **chưa** vào được
      cổng cho tới khi được cấp quyền.
- [ ] Không còn nút “vào thử không cần tài khoản” ở trang chủ.
- [ ] Tạo thử một đối tác, một địa điểm, một nhân viên; nhân viên chỉ thấy
      địa điểm của mình.
- [ ] Đã bật sao lưu database và thử tải về một bản sao lưu.

## Cập nhật phiên bản về sau

1. Lập trình viên sửa mã nguồn và đẩy lên nhánh `main` (qua GitHub Desktop:
   **Commit to main → Push origin**).
2. GitHub tự build (Bước 4) → nhánh `vibe-deploy` thay đổi → Vibe tự triển
   khai.
3. Muốn quay lại bản cũ: dùng chức năng **Rollback** của Vibe Hosting.

> Nếu bản cập nhật có thay đổi cấu trúc database (migration mới), ứng dụng sẽ
> cần lập trình viên áp dụng migration thủ công; cơ chế tự khởi tạo ở Bước 7
> chỉ dành cho database trống.

## Phương án dự phòng: database bên ngoài

Nếu gói Starter không tạo được PostgreSQL:

1. Tạo database miễn phí tại <https://neon.tech> (chọn vùng Singapore cho gần
   Việt Nam).
2. Chép **connection string** (có `?sslmode=require` ở cuối) và dùng làm
   `DATABASE_URL` ở Bước 6.7. Nếu chuỗi có đoạn `&channel_binding=require`,
   xoá đoạn đó đi.
3. Các bước còn lại giữ nguyên.

## Những điều không được làm

- Không đặt `NODE_ENV=development` trên host (ứng dụng sẽ từ chối chạy — đây là
  chủ ý bảo mật).
- Không gửi `CLERK_SECRET_KEY`, mật khẩu database qua chat/email.
- Không chọn nhánh `main` trên Vibe Hosting (host sẽ cố build và có thể hết
  RAM/ổ đĩa).
- Không chạy các script `seed-*-test-data` (dữ liệu thử) trên database thật.
