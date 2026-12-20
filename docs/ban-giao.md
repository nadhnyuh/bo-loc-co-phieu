# Bàn giao — mở phiên mới đọc file này trước

Cập nhật: 20/12/2026. Đọc kèm `docs/tien-do.md` (quyết định đã chốt), `docs/van-hanh.md` (sổ vận hành), `README.md` (cài đặt).

## Trạng thái hiện tại

- Phase 3 (quét tự động trên GitHub Actions, trang lọc GitHub Pages, báo Telegram) **đã gộp vào `main`** ngày 16/12/2026 (commit `dc41fb4`).
- Đã qua kiểm tra toàn nhánh và 2 đợt sửa. Unit test 509/509 (`npm test`), kiểm thử trình duyệt 11/11 (`npm run e2e`).
- Lượt chạy thật đã đạt (nhánh `data` đủ file, mã TCBS đã chuyển sang nhánh `data`).
- 20/12/2026: Task 20b xong (xoá spike, nâng actions `@v6` + Node 24). Unit test 509/509.
- Lộ trình tiếp theo: mục "Lộ trình sau góp ý 20/12/2026" trong `docs/tien-do.md`.
- Trang lọc: https://nadhnyuh.github.io/bo-loc-co-phieu/
- Repo riêng `nadhnyuh/tcbs-dashboard` và artifact claude.ai bản 2b vẫn giữ làm dự phòng.

## Việc chủ dự án làm tiếp (không tốn token Claude)

1. Actions → **Quet co phieu** → Run workflow → `mode=daily` một lần sau khi đẩy Task 20b, để xác nhận Node 24 chạy đạt.
2. Mã TCBS tự gia hạn mỗi lượt quét. Nếu nhận tin báo gia hạn hỏng: đăng nhập lại ở `login.html`, cập nhật 3 secret `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`. Không bao giờ đổi `TOKEN_KEY`.

## Việc Claude làm ở phiên mới

- Nếu lượt `mode=daily` sau Task 20b hỏng: đọc summary, đối chiếu `docs/van-hanh.md`, sửa có test.
- Nếu đạt: làm bước 2 của lộ trình (sửa backtest), rồi viết thiết kế ngắn cho bước 3 để chủ dự án duyệt.

Gộp hoặc đẩy vào `main` phải hỏi chủ dự án trước.

## Chưa kiểm (xác nhận khi có lượt chạy thật)

- Gia hạn mã TCBS có gửi kèm `resource`.
- Cancel thường không dừng bước quét giữa lúc gia hạn và lưu mã. Dựa trên tài liệu GitHub, chưa thử thật.
- Đơn vị số liệu dòng tiền cần đối chiếu với dữ liệu thật.
- Chưa thử trên iPhone Safari: tốc độ PBKDF2, DecompressionStream, IDB, Safari xoá dữ liệu sau 7 ngày.
- Quy định T+2 và biên độ giá chưa kiểm lại.
- Điều khoản sử dụng dữ liệu TCBS chưa kiểm. Mã hoá chỉ giảm rủi ro.

## Lỗi nhỏ để lại (không chặn chạy)

- Nhãn thống kê lệch khi chạy lại trong cùng phiên (đếm trùng cửa sổ chồng lấn).
- Mức so với VN-Index lệch nhẹ.
- Trang lọc có thể chớp hàng cũ trước khi hiện dữ liệu mới.
- Manifest chưa có mã kiểm từng file.
- Icon chưa có bản PNG.
- Có thể nhận trùng tin báo gia hạn hỏng.
- Bỏ qua bước quét thì không có cảnh báo Telegram riêng.
- Backtest dùng lại kết quả tuần trước thì chưa ghi "(từ tuần trước)".
- Chưa biết hành vi khi job chạm hạn thời gian.
- Một vài chi tiết trong test.

## Để sau

- 4 dashboard.
- TCBS không có CASA, CAR, ROIC, DCF.

## Quy tắc an toàn

- Repo công khai nên nhật ký Actions công khai. Không in token, mật khẩu, chat id hay dữ liệu cá nhân ra log hay vào repo.
- Trang ghi rõ không phải sản phẩm của TCBS. Không bắt chước thương hiệu TCBS.
- Không nêu tên nhà đầu tư huyền thoại có thật.
