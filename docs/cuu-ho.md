# Cứu hộ — khi có gì đó hỏng mà không còn Claude Code

Dành cho chủ dự án (làm trên điện thoại được) và cho trợ lý AI chỉ đọc được repo, không chạy được lệnh (ví dụ Sonnet trong khung chat).

**Máy quét chạy trên GitHub, không phụ thuộc gói Claude nào.** Hết gói thì trang và lịch quét vẫn chạy như cũ.

## 1. Tìm đúng chỗ hỏng

| Bạn thấy | Thường là | Làm theo thứ tự |
|---|---|---|
| Trang báo "Dữ liệu chưa được cập nhật" | Ngày lễ, lượt quét trễ, hoặc lịch bị tắt | 1. Ngày lễ thì bỏ qua. 2. Đợi tới sau 20:30. 3. Mở Actions → "Quet co phieu": có nút **Enable workflow** thì bấm; lượt cuối đỏ thì xem dòng dưới |
| Telegram báo "Mất kết nối TCBS" hoặc "Mã gia hạn còn dưới 2 ngày" | Phiên đăng nhập TCBS hết hạn | Đăng nhập lại ở `login.html`, cập nhật **cả ba** secret `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`, rồi chạy tay `daily`. Không đổi `TOKEN_KEY` |
| Telegram báo "Bộ kiểm thử lỗi" | Một lần sửa code trên `main` làm hỏng test. Máy quét ngừng lấy dữ liệu cho tới khi sửa xong | Hoàn tác lần sửa cuối (mục 2) |
| Telegram báo sai mật khẩu dữ liệu | Secret `DATA_PASSPHRASE` bị sửa | Nhập lại đúng mật khẩu cũ vào secret. **Không** chạy `rotate_data` nếu chưa đọc `van-hanh.md` mục 6 |
| Trang trắng, kẹt, hoặc một tab báo lỗi ngay sau khi vừa sửa code | Lần sửa đó | Đưa trang về bản ổn định (mục 2) |
| Trang trắng dù không ai sửa code | Trình duyệt giữ bản cũ, hoặc GitHub Pages trục trặc | Tải lại trang, thử tab ẩn danh, xem githubstatus.com |
| Trang bắt nhập lại mật khẩu | Safari xoá kho lưu sau thời gian dài không mở | Nhập lại. Danh mục mất thì nhập lại từ file sao lưu |
| Thiếu một số mã | Mã đổi sàn, hoặc TCBS lỗi lẻ | Đợi một phiên; quanh 24–28/12/2026 xem `van-hanh.md` mục 14 |
| "Phiên này chưa ghi được nhật ký tín hiệu" | Chỉ hỏng phần nhật ký | Lặp lại nhiều phiên mới cần sửa |

Bảng đầy đủ các tin Telegram: `van-hanh.md` mục 2.

**Không bao giờ:** xoá nhánh `data`, xoá file `journal*.bin` (không quét lại được), dán token hay mật khẩu vào khung chat, đổi `TOKEN_KEY`.

## 2. Quay về bản ổn định

**Cách A, nhanh nhất, chỉ cứu trang web.** Settings → Pages → Branch: đổi `main` thành `ban-on-dinh` → Save, đợi vài phút. Dữ liệu vẫn cập nhật vì nằm ở nhánh `data`. Sửa xong thì đổi lại `main`.
Nhánh `ban-on-dinh` giữ bản trang đã chạy tốt gần nhất. Không sửa trực tiếp trên nhánh này; sau mỗi đợt gộp chạy tốt vài ngày thì trỏ nó tới bản mới.

**Cách B, hoàn tác hẳn trên `main`** (bắt buộc khi "Bộ kiểm thử lỗi", vì máy quét chạy theo `main`):
- Lần sửa đi qua Pull request: mở Pull request đó → **Revert** → tạo Pull request hoàn tác → đợi "Kiem tra code" xanh → Merge.
- Lần sửa ghi thẳng: mở file → **History** → chọn bản trước → chép toàn bộ nội dung → quay lại file hiện tại, bấm bút chì, dán đè.

## 3. Sửa nhỏ bằng khung chat (không cần Claude Code)

Khung chat đọc file và soạn đoạn sửa; **bạn là người dán lên GitHub**. Các bước, câu lệnh dán sẵn cho Sonnet và Antigravity, việc nào giao cho ai: `docs/ban-giao.md` phần A, B, C.

## 4. Việc nên làm định kỳ

- Mỗi tháng: tab Danh mục → xuất file sao lưu, cất ngoài điện thoại.
- Khoảng 50 ngày không ai sửa code: Telegram nhắc sửa một dòng README để GitHub không tắt lịch (`van-hanh.md` mục 5).
- Tháng 1/2027: lọc cổ tức tính từ năm tài chính 2025 trở về, tới 1/7/2027 mới tính 2026. Đây là chủ ý, không phải lỗi.

Đã kiểm ngày 22/12/2026: bộ `npm test` chạy với đồng hồ giả ở 2/1/2027, 2/7/2027 và 29/2/2028 đều không có test nào hỏng theo ngày, nên máy quét không tự dừng vì lý do này.

Lần kiểm đó không bắt được một lỗi khác: vào tháng 1, trước khi có báo cáo quý 4, máy quét xin thiếu một năm nên dòng tiền kinh doanh, FCF và CAGR 5 năm sẽ bị ghi trống. Đã sửa ngày 23/12/2026 (`cashYear`, `histYear` trong `scanner/tcbs.mjs`), có test riêng `test/unit/january.test.js` chạy ở 5 mốc ngày.
