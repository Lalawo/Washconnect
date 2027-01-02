# Danh mục chuẩn (Phase 02)

Phần này mô tả danh mục dùng chung của nền tảng: loại xe, mô hình rửa, dịch vụ, thiết bị, máy rửa và giao thức.

## Nguyên tắc

- Super Admin thêm, sửa, ngừng dùng và dùng lại. Các danh mục mới không có chức năng xóa. Mô hình rửa vẫn giữ chức năng xóa có sẵn, chỉ áp dụng cho mô hình chưa được dùng ở đâu. Đối tác chỉ đọc.
- Mỗi thay đổi được ghi vào nhật ký hệ thống với loại đối tượng "Danh mục chuẩn".
- Danh mục chỉ chứa loại và mẫu. Số serial, địa chỉ IP và khóa kết nối thuộc về thiết bị lắp tại trạm. API từ chối mọi trường ngoài danh sách của danh mục.
- Hãng, mẫu thiết bị, mẫu máy và hãng xe bắt đầu trống. Hệ thống không tạo dữ liệu giả.

## Xe

| Mã đang dùng | Mã chuẩn | Nhóm giá và vận hành |
| --- | --- | --- |
| MOTORCYCLE | 2W | Xe máy |
| CAR | 4W | Ô tô |
| OTHER | OTHER | Xe thương mại |

- Mã cũ được giữ vì đơn hàng, giá và khoang đang dùng. Mã chuẩn nằm ở cột riêng.
- Dòng xe (Sedan, SUV, MPV, bán tải, xe tải, xe buýt) là bảng `vehicle_type_profiles` có từ trước. Hồ sơ xe tải và xe buýt chuyển từ CAR sang OTHER, lịch sử không đổi.
- Nhóm giá và vận hành không đổi được sau khi tạo.
- Ánh xạ nhận diện đổi nhãn của camera thành loại xe chuẩn. Camera chưa dùng bảng này; việc nối vào luồng nhận diện thuộc Phase sau.
- Gói dịch vụ có xe thương mại vẫn kiểm tra tương thích theo CAR như trước, để gói đang bán không bị từ chối.

## Mô hình rửa

- Cách vận hành (`operation_mode`) là trường riêng: nhân viên rửa, khách tự rửa, máy tự động. Hệ thống không còn đoán từ mã hay mô tả.
- Mười mô hình chuẩn ở trạng thái nháp. Super Admin duyệt từng mô hình trước khi trạm dùng được.

| Mã | Ghi chú |
| --- | --- |
| 2W-SW, 4W-SW | Khách tự rửa |
| 2W-AW | Máy tự động |
| 2W-HAW | Lộ trình chưa định nghĩa. Chưa có cách vận hành nên chưa duyệt được |
| 4W-AW | Nhóm, trạm không chọn trực tiếp |
| 4W-TW, 4W-RW, 4W-CW | Máy tự động, thuộc nhóm 4W-AW |
| 4W-HW, 4W-DW | Nhân viên rửa |

- SELF_WASH và AUTOMATIC_WASH vẫn hoạt động. Không trạm nào bị chuyển mô hình.

## Tương thích dịch vụ

Một dịch vụ gắn với nhiều cặp mô hình rửa và loại xe. Khi bật thêm dịch vụ cho trạm, hoặc áp dụng mẫu cấu hình trạm:

1. Dịch vụ chưa khai báo tương thích thì không bị giới hạn.
2. Dịch vụ có khai báo phải khớp ít nhất một mô hình và loại xe của trạm, nếu không API trả lỗi `SERVICE_INCOMPATIBLE`.
3. Dịch vụ trạm đang bật được giữ nguyên. Trang Dịch vụ liệt kê các trường hợp chưa khớp để rà soát.
4. Trạm chưa có mô hình rửa thì chưa kiểm tra.

## Giả định chờ xác nhận

- 2W-HAW là gì.
- 4W-AW là nhóm, không phải mô hình chọn được.
- Xe tải và xe buýt thuộc loại Khác.

Cả ba đổi được trên màn hình quản trị, trừ nhóm giá của loại xe.

## API

- `GET`, `POST /v1/tenancy/master-catalogs/{catalog}` và `PATCH /v1/tenancy/master-catalogs/{catalog}/{code}`
- `GET /v1/tenancy/service-compatibility-review`
- `POST /devices` và `PATCH /devices/{id}` nhận thêm `deviceModelCode`. Loại, hãng và mẫu được lấy từ danh mục.

Kiểm thử: `artifacts/api-server/test/master-catalogs.integration.test.ts`.
