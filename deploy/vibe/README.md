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
