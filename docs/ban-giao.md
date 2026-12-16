# Bàn giao — mở phiên mới đọc file này trước

Cập nhật: 16/12/2026. Đọc kèm `docs/tien-do.md` (quyết định đã chốt), `docs/van-hanh.md` (sổ vận hành), `README.md` (cài đặt).

## Trạng thái hiện tại

- Phase 3 (quét tự động trên GitHub Actions, trang lọc GitHub Pages, báo Telegram) **đã gộp vào `main`** ngày 16/12/2026 (commit `dc41fb4`).
- Đã qua kiểm tra toàn nhánh và 2 đợt sửa. Unit test 509/509 (`npm test`), kiểm thử trình duyệt 11/11 (`npm run e2e`).
- **Chưa có lượt chạy thật** của workflow "Quet co phieu" trên `main`.
- Trang lọc: https://nadhnyuh.github.io/bo-loc-co-phieu/
- Repo riêng `nadhnyuh/tcbs-dashboard` và artifact claude.ai bản 2b vẫn giữ làm dự phòng.

## Việc chủ dự án làm tiếp (không tốn token Claude)

1. Kiểm đủ 7 secret: `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`, `TOKEN_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `DATA_PASSPHRASE`. `DATA_PASSPHRASE` tạo trên trang `login.html`.
2. Actions → **Quet co phieu** → Run workflow → `mode=all`. Bấm sau 15:00 ngày giao dịch hoặc cuối tuần. **Không** chọn "Thu ket noi TCBS (ban thu)".
3. Đợi chạy xong (có thể lâu). Không bấm "Force cancel".
4. Kiểm: nhánh `data` có `state/tcbs-token.enc`, `manifest.json` và 6 file `.bin`; nhật ký có dòng `token migrated from main`; có tin Telegram; trang lọc mở được trên điện thoại.
5. (Tuỳ chọn) Trong một lượt `mode=daily` chạy tay, bấm Cancel một lần để xem bước quét có chạy tiếp tới khi lưu xong mã không.

**Hạn:** chạy lượt đầu trước khoảng **23/12/2026**, vì mã TCBS trên `main` hết hạn khoảng ngày đó. Trễ hơn thì đăng nhập lại ở `login.html` và cập nhật đủ 3 secret `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`. Không bao giờ đổi `TOKEN_KEY`.

## Việc Claude làm ở phiên mới

Khi chủ dự án gửi phần tóm tắt (summary) của lượt chạy thật:

- **Chạy đạt → Task 20b** trên `main`:
  - Xoá `.github/workflows/spike.yml`, thư mục `spike/` và `state/tcbs-token.enc`.
  - Sửa test `test/unit/run.test.js` khoảng dòng 396–400 (đang kiểm `spike.yml`).
  - Chạy `npm test`, rồi nhờ chủ dự án chạy một lượt `mode=daily`.
  - Cập nhật `docs/tien-do.md` và file này.
- **Chạy hỏng →** đọc summary và nhật ký, đối chiếu bảng lỗi trong `docs/van-hanh.md`, sửa có test rồi chạy lại.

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
