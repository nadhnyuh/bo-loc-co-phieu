# Tiến độ phase 3 — quét tự động trên GitHub

Cập nhật sau mỗi bước lớn. Nhánh làm việc: `phase3-github-scanner`.
Tài liệu gốc: thiết kế `docs/superpowers/specs/2026-12-16-phase3-github-scanner-design.md`, kế hoạch `docs/superpowers/plans/2026-12-16-phase3-github-scanner.md` (20 task).

Cập nhật lần cuối: 16/12/2026.

## Quyết định đã chốt

- Chạy trên GitHub Actions của repo công khai này, trang lọc trên GitHub Pages, báo qua Telegram. Không cần mở laptop.
- Nguồn dữ liệu duy nhất: TCBS. Đã bỏ Vietcap.
- Dữ liệu trên nhánh `data` được mã hóa bằng mật khẩu (AES-GCM, khóa từ PBKDF2 600k vòng). Mã hóa chỉ giảm rủi ro, không thay cho việc đọc điều khoản TCBS (điều khoản **chưa được kiểm**). Chia sẻ mật khẩu cho bạn bè là rủi ro của chủ dự án.
- Lịch quét: 15:47, quét bù 19:07 nếu thiếu dữ liệu.
- Giá hiển thị kiểu vi-VN: 48.350.
- Mục tiêu bộ lọc mẫu: kỳ vọng dương — tỉ lệ thắng khoảng 45–60%, lãi trung bình ≥ 1,5 lần lỗ trung bình (thay cho mục tiêu thắng 80%, không thực tế).
- Mã Telegram nằm trong secret `TELEGRAM_BOT_TOKEN`. Mã cũ đã thu hồi.
- Lịch sử nến: 750 phiên, lấy bằng 3 lần gọi 250 nến (TCBS giới hạn 250/lần, đã kiểm tải lùi theo trang chạy đúng).
- TCBS không có CASA, CAR, ROIC, DCF. Chỉ số ngân hàng còn lại có đủ: nợ xấu, bao phủ nợ xấu, NIM, CIR, LDR, tăng trưởng tín dụng.
- Tỉ suất cổ tức tự tính: tổng cổ tức tiền mặt 365 ngày gần nhất ÷ giá đóng cửa.
- Artifact claude.ai bản 2b giữ làm dự phòng.
- Mã TCBS mới được lưu trên mọi đường thoát sau khi gia hạn (kể cả khi quét lỗi); lưu hỏng thì thử lại và báo Telegram.
- Hiệu quả bộ đầu tư so với VN-Index tính theo chỉ số giá (chưa cộng cổ tức), trang ghi rõ mức vượt có thể cao hơn thực tế khoảng 1–2%/năm; mỗi mã chỉ tính một cửa sổ không chồng lấn cho từng kỳ 3/6/12 tháng; vào lệnh ở giá mở cửa phiên sau.
- Trang lọc hiện dữ liệu đã lưu trên máy ngay, rồi mới tải bản mới (có hạn chờ). Báo "dữ liệu cũ" chỉ sau 20:30 giờ VN nếu chưa có phiên hôm nay; chưa biết lịch nghỉ lễ nên ngày lễ có thể báo nhầm.
- Khi test hỏng: vẫn gia hạn và lưu mã TCBS, báo Telegram, không quét.
- Quét hỏng nặng mà dữ liệu mới ít hơn bản cũ thì giữ bản cũ.
- Lịch sử nến: khi TCBS điều chỉnh giá vì cổ tức/chia tách, phần nến cũ được nhân lại theo tỉ lệ (không tốn thêm lượt gọi) để không sinh cú rơi giá giả.
- Bấm Cancel thường không làm dừng bước quét giữa chừng (bước này chạy tới khi lưu xong mã TCBS mới); không bao giờ bấm "Force cancel". Hành vi này dựa theo tài liệu GitHub, chưa thử trên lượt chạy thật.
- Khi gia hạn mã TCBS có gửi kèm `resource` (giống trang đăng nhập); chưa kiểm bằng lượt gọi thật.
- Backtest: mỗi mã chỉ giữ một lệnh cùng lúc; nhóm đối chứng cùng khoảng thời gian và cùng điều kiện VN-Index > MA50; ngày nằm sàn trắng bên mua thì dời lệnh bán sang phiên sau.

## Tiến độ

| Task | Nội dung | Trạng thái |
|---|---|---|
| 1 | Thăm dò TCBS thật, ghi kết quả vào thiết kế | Xong |
| 2 | Khung dự án, chép lõi 2b, định dạng giá | Xong |
| 3 | Mã hóa dùng chung | Xong |
| 4 | Tính chỉ số cơ bản và cổ tức | Xong |
| 5 | Mở rộng bộ lọc và bộ lọc mẫu | Xong (đã bổ sung test bộ lọc mẫu ở đợt sửa cuối) |
| 6 | Client TCBS qua HTTP | Xong |
| 7 | Lưu và gia hạn mã TCBS | Xong (đã sửa 1 lỗi nặng: mã đã lưu sẽ không được dùng) |
| 8 | Đọc/ghi nhánh `data` | Xong (chặn đẩy khi thiếu token; lỗi git không lộ URL ra log) |
| 9 | Đóng gói dữ liệu, đổi mật khẩu | Xong |
| 10 | Lịch chạy, quét nến hằng ngày | Xong |
| 11 | Lịch sử nến dài, quét cơ bản hằng tuần | Xong |
| 12 | Telegram | Xong |
| 13 | Điều phối và workflow | Xong |
| 14 | Backtest bộ Breakout | Xong |
| 15 | Theo dõi tín hiệu, thống kê | Xong (đã qua 1 vòng sửa sau kiểm tra chéo) |
| 16–17 | Trang lọc | Xong (đã qua 1 vòng sửa sau kiểm tra chéo) |
| 18 | Kiểm thử trình duyệt với dữ liệu giả | Xong (10 kịch bản; đã qua 1 vòng sửa sau kiểm tra chéo; sửa lỗi nút bộ lọc mẫu bỏ qua sàn/GTGD) |
| 19 | Trang tạo mật khẩu dữ liệu | Xong |
| 20 | Chuyển mã TCBS, dọn bản thử, nghiệm thu | 20a xong (README + sổ vận hành `docs/van-hanh.md`, đã kiểm chéo và sửa); 20b (dọn file bản thử trên main) làm sau lượt chạy thật. Kiểm tra toàn nhánh: xong, qua 2 đợt sửa, kết luận đủ điều kiện gộp |

Mỗi task: một người viết, một người kiểm tra độc lập; phần khó (Task 3, 7, 13, 14) có thêm lượt kiểm tra chéo; Task 15, 16–17 cũng đã được kiểm tra chéo bổ sung.

## Việc còn lại

- Đã xong: kiểm tra toàn nhánh và 2 đợt sửa (npm test 509/509, kiểm thử trình duyệt 11/11). Kết luận lượt kiểm lại cuối: đủ điều kiện gộp.
- Đang chờ: chủ dự án duyệt gộp nhánh `phase3-github-scanner` vào main. Nên gộp trước khoảng 23/12/2026 (mã TCBS đang nằm trên main hết hạn khoảng ngày đó; trễ hơn thì phải đăng nhập lại và cập nhật đủ 3 secret TCBS).
- Việc chủ dự án tự làm sau khi gộp (chi tiết trong README):
  - Kiểm secret `TELEGRAM_CHAT_ID` đã có.
  - Thêm secret `DATA_PASSPHRASE` (tạo trên trang đăng nhập).
  - Chạy tay workflow "Quet co phieu" với `mode=all` (sau 15:00 ngày giao dịch hoặc cuối tuần).
  - Kiểm nhánh `data`, phần tóm tắt, tin Telegram, trang lọc trên điện thoại.
  - (Tuỳ chọn) Trong một lượt `mode=daily` chạy tay, bấm Cancel một lần để xác nhận bước quét vẫn chạy tới khi lưu xong mã.
- Task 20b (sau lượt chạy thật đạt): xoá `spike.yml`, `spike/`, `state/tcbs-token.enc` trên main, sửa test liên quan, chạy `mode=daily` một lần.
- Chưa kiểm: quy định T+2 và biên độ giá (thiết kế mục 6.8) còn đúng ở thời điểm làm.
- Để sau: 4 dashboard.
- Khi chạy thử GitHub xong: viết file bàn giao để mở phiên mới.
