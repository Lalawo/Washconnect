# WashConnect — bản chạy sẵn (vibe-deploy)

Nhánh này do GitHub Actions tự tạo từ nhánh `main`. **Không sửa trực tiếp**;
mọi thay đổi làm ở `main`, Actions sẽ build lại và ghi đè nhánh này.

- `Dockerfile` — image chạy (không biên dịch), cổng `3000`.
- `start.mjs` — khởi động; nếu `AUTO_INIT_DATABASE=true` sẽ tạo cấu trúc
  database **chỉ khi database trống hoàn toàn**.
- `artifacts/` — API + 2 cổng web đã build.
- `db/` — migration đã review dùng cho lần khởi tạo đầu.
- `BUILD_COMMIT` — commit nguồn của bản build này.

Hướng dẫn đầy đủ: `docs/huong-dan-vibe-hosting.md` trên nhánh `main`.


## Tự cập nhật database khi lên phiên bản

Đặt `AUTO_MIGRATE_DATABASE=true` cùng `AUTO_INIT_DATABASE=true`. Khi database đã
dùng và chỉ thiếu migration mới, lúc khởi động bản chạy sẽ:

1. Kiểm tra cấu trúc database khớp với migration đã áp dụng gần nhất. Nếu lệch
   thì dừng.
2. Từ chối tự áp dụng nếu migration mới có câu lệnh có thể mất dữ liệu (DROP,
   TRUNCATE, DELETE, đổi kiểu cột, đổi tên bảng).
3. Áp dụng migration dưới khoá advisory, rồi khởi động API.

Nhánh `vibe-production` chỉ được cập nhật khi tạo tag phiên bản (`v*`). Xem
`docs/huong-dan-production-vibe-builder.md`.
