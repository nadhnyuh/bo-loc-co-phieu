# AGENTS.md

Trợ lý AI (Claude, Antigravity, Codex…) làm việc trong repo này: **đọc `HANDOVER.md` trước**, rồi `FEATURES.md`. Mới tiếp quản: bắt đầu từ `docs/ban-giao.md` (bản đồ màn hình → file, việc còn lại, cách làm). Có gì hỏng thì xem `docs/cuu-ho.md`.

Tóm tắt bắt buộc (chi tiết ở `HANDOVER.md` mục 5):
- Repo và log Actions công khai: không ghi token/mật khẩu/dữ liệu TCBS ra log hay repo; secret chỉ ghi tên.
- Dữ liệu TCBS vào DOM chỉ qua `textContent`/`title` (helper `h()`), không `innerHTML`.
- Loại điều kiện và `FUND_METRICS` chỉ thêm vào cuối; không sửa `PRESETS` khi chưa được duyệt.
- Làm trên nhánh mới; `npm test` và `npm run e2e -- --trace off` phải đạt; hỏi chủ dự án trước khi gộp vào `main` hay chạy workflow.
- Sau mỗi thay đổi: thêm 1–3 dòng vào "Nhật ký bàn giao" trong `HANDOVER.md`, cập nhật `FEATURES.md` nếu đổi tính năng.
- Trả lời chủ dự án bằng tiếng Việt, ngắn gọn.
