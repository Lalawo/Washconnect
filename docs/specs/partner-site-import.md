# Đặc tả: Nhập danh sách đối tác và trạm từ file

Dành cho Super Admin. Nút **Nhập danh sách** ở trang *Danh sách đối tác* và *Danh sách trạm*. File CSV UTF-8, tối đa 100 dòng, cột ngăn bằng dấu phẩy hoặc chấm phẩy. Nhập đối tác trước, trạm sau.

## Quy tắc

1. Luôn kiểm tra trước, chỉ ghi khi người dùng xác nhận. Dòng lỗi bị bỏ qua và báo lý do; dòng đúng vẫn được ghi.
2. Chỉ tạo mới. Trùng mã, tên hoặc mã số thuế thì báo lỗi, không ghi đè; nhập lại cùng một file không tạo bản ghi thứ hai.
3. Đối tác tạo ra ở trạng thái onboarding **nháp**, mỗi đối tác thuộc một tổ chức riêng. Không cấp tài khoản và không tự phê duyệt.
4. Trạm tạo ra ở trạng thái **chưa khai trương** (`unassigned`), kèm mô hình rửa, khoang và giờ mở cửa 7 ngày nếu file có. Khai trương vẫn theo quy trình duyệt hiện có.
5. Khác với form tạo từng trạm, file nhận cả đối tác chưa được phê duyệt onboarding, vì trạm chưa hoạt động.
6. Để trống mã: đối tác nhận `DT-001`…, trạm nhận `<mã đối tác>-001`….
7. Tỉnh/thành theo danh sách 34 tỉnh từ 01/07/2025; tên tỉnh cũ được đổi sang tỉnh sau sáp nhập. Tỉnh và vùng chưa có trong danh mục thì tự tạo.

## File mẫu

`docs/sample-data/doi-tac-demo.csv` (10 đối tác) và `docs/sample-data/tram-demo.csv` (100 trạm). Toàn bộ là dữ liệu giả: tên có `[DEMO]`, mã bắt đầu bằng `DEMO-`.

## Xoá đối tác và trạm

Super Admin xoá từng mục hoặc nhiều mục đã chọn ở hai trang danh sách. Xoá là vĩnh viễn và được ghi vào nhật ký.

- **Trạm:** chỉ xoá khi chưa từng khai trương, không còn tài khoản được cấp quyền, thiết bị hay dữ liệu phát sinh. Khoang, khu, giờ mở cửa, mô hình rửa và chi nhánh vận hành của trạm bị xoá theo.
- **Đối tác:** chỉ xoá khi không còn trạm, tài khoản, hợp đồng, giá hay dữ liệu khác. Tổ chức riêng do chức năng nhập tạo ra bị xoá theo nếu không còn ai dùng.
- Mục không đủ điều kiện được giữ nguyên và báo lý do; các mục khác vẫn xoá. Với bản ghi đã dùng, chuyển sang **Tạm ngưng**.
