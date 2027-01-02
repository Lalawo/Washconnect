# Đặc tả Phase 01: Nền tảng hệ thống

Trạng thái: đã triển khai trong PR này. Cơ chế đăng nhập và phân quyền giữ nguyên: Clerk xác thực, máy chủ đọc vai trò, quyền và phạm vi từ cơ sở dữ liệu ở mỗi yêu cầu.

## 1. Menu và màn hình

| Màn hình | Đường dẫn | Ai dùng |
|---|---|---|
| Tổ chức, loại tổ chức | `/organizations` | Super Admin |
| Người dùng: gán, thu hồi vai trò và phạm vi, khóa, mở khóa | `/access` | Super Admin |
| Lời mời | `/access?view=invitations` | Super Admin |
| Vai trò và quyền | `/access?view=permissions` | Super Admin |
| Cấu hình hệ thống | `/system-settings` | Super Admin |
| Nhật ký | `/logs` | Super Admin; đối tác có quyền `audit.read` |
| Nhân sự đối tác | `/partner-modules/staff` | Đối tác có quyền `staff.read` |
| Địa chỉ 2 cấp của trạm | Hộp thoại sửa trạm trong `/locations` | Super Admin |

Các trang danh mục chưa có dữ liệu ghi rõ thuộc Phase nào và dẫn tới màn hình đang hoạt động.

## 2. Dữ liệu (migration 0031, chỉ thêm)

| Bảng | Nội dung |
|---|---|
| `organization_types` | Mã, tên, mô tả, trạng thái, thứ tự. Có sẵn 4 loại. |
| `organizations.organization_type_code` | Khóa ngoại, có thể trống. Tổ chức cũ hiển thị "Chưa phân loại". |
| `user_invitations` | Email, vai trò, phạm vi, hạn dùng, trạng thái, người mời, người nhận. |
| `system_settings` | Khóa, giá trị, phiên bản, người sửa. Không chứa mật khẩu hay khóa bí mật. |

Các bảng trong dấu vân tay phê duyệt khai trương trạm không đổi, nên trạm đã duyệt vẫn bán hàng sau khi nâng cấp. Địa chỉ 2 cấp dùng bảng `site_addresses` có sẵn.

## 3. Quy tắc

- Thu hồi và khóa có hiệu lực từ yêu cầu tiếp theo. Gán vai trò không tự mở khóa tài khoản.
- Khóa và mở khóa bắt buộc có lý do. Không ai tự khóa chính mình.
- Luôn còn ít nhất một quản trị nền tảng đang hoạt động. Hai yêu cầu đồng thời cũng không phá được quy tắc này.
- Lời mời chỉ có hiệu lực với email đã xác minh, còn hạn và chưa dùng. Hệ thống không gửi email; quản trị viên tự gửi liên kết đăng ký.
- Vai trò Super Admin không sửa được. Quyền chỉ dành cho nền tảng không cấp được cho vai trò khác.
- Sửa cấu hình phải gửi kèm phiên bản đang xem; phiên bản cũ bị từ chối.
- Lọc nhật ký theo ngày tính theo giờ Việt Nam.

### Cấu hình hệ thống

| Khóa | Mặc định | Cho phép | Nơi dùng |
|---|---|---|---|
| `access.invitation_valid_days` | 7 ngày | 1 đến 30 | Lời mời tạo sau khi đổi |
| `devices.offline_after_minutes` | 5 phút | 2 đến 60 | Trạng thái mất kết nối của thiết bị |
| `anpr.confirm_below_percent` | 90% | 50 đến 100 | Kiosk không có ngưỡng riêng |

## 4. Phân quyền

| Vai trò | Người dùng, vai trò, cấu hình | Xem nhân sự | Xem nhật ký |
|---|---|---|---|
| Super Admin | Toàn quyền | Tất cả | Tất cả |
| Quản trị tổ chức, quản trị đối tác | Không | Trong phạm vi | Trong phạm vi |
| Quản lý đối tác, quản lý trạm | Không | Trong phạm vi | Không |
| Vai trò khác tại trạm | Không | Không | Không |

Đối tác thấy thao tác của quản trị nền tảng dưới tên "Quản trị nền tảng", không tìm được theo tên hoặc mã người dùng.

## 5. API

`/api/v1/access/*`, `/api/v1/tenancy/staff`, `/api/v1/tenancy/organization-types`, `/api/v1/system-settings`, `/api/v1/audit-logs`. Chi tiết trong `lib/api-spec/openapi.yaml`.

Nhật ký ghi trước và sau cho phân quyền, tổ chức, cấu hình và thiết bị. Nhật ký thiết bị không chứa khóa hoặc nội dung cấu hình.

## 6. Nghiệm thu

`artifacts/api-server/test/platform-foundation.integration.test.ts` kiểm tra các quy tắc trên, gồm cô lập đối tác khi gọi API trực tiếp, thu hồi và khóa, quản trị viên cuối cùng, lời mời sai email, hết hạn hoặc đã dùng, và nhật ký.

## 7. Chưa làm trong Phase này

- Đối tác tự mời nhân viên.
- Gửi email lời mời tự động.
- Các danh mục của Phase 02 trở đi.
