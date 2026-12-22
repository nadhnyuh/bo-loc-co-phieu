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

Khung chat chỉ đọc file và soạn đoạn sửa; **bạn là người dán lên GitHub**. Hợp với: đổi chữ, đổi một ngưỡng, sửa một lỗi trong một hoặc hai file. Không hợp với: thêm tab, đổi máy quét, đổi định dạng dữ liệu. Những việc đó giao Antigravity (hoặc công cụ khác chạy được `npm test`).

1. Mở cuộc chat mới, đính kèm repo bằng nút "+" → GitHub nếu có. Không có thì tải lên `AGENTS.md`, `HANDOVER.md`, `docs/cuu-ho.md` và file cần sửa.
2. Dán câu lệnh mẫu bên dưới, kèm ảnh chụp lỗi. Che số tiền và mã đang giữ nếu không muốn chia sẻ.
3. Trên GitHub: mở file → bút chì → dán đoạn sửa → **Commit changes** → chọn **Create a new branch … and start a pull request**. Đừng chọn commit thẳng vào `main`. Sửa nhiều file thì chọn đúng nhánh vừa tạo rồi sửa tiếp.
4. Trong Pull request, đợi "Kiem tra code" chạy xong cả `unit` và `e2e`. Xanh hết mới bấm **Merge**. Đỏ thì chép dòng lỗi (bắt đầu bằng `not ok` hoặc `FAIL`) dán lại vào khung chat.
5. Mở trang thật kiểm lại. Hỏng thì làm mục 2.

Câu lệnh mẫu cho khung chat:

```
Bạn hỗ trợ sửa repo nadhnyuh/bo-loc-co-phieu. Đọc AGENTS.md, HANDOVER.md mục 3 và 5, docs/cuu-ho.md trước.
Bạn không chạy được lệnh nên: không nói "đã test"; chỉ rõ chỗ nào là suy đoán.
Lỗi: <mô tả, ảnh>. Bắt đầu từ: <lúc nào, vừa sửa gì>.
Việc cần làm:
1. Nêu nguyên nhân khả dĩ nhất và dòng code làm bằng chứng. Thiếu file nào thì nói tên file để tôi gửi.
2. Đưa cách sửa nhỏ nhất: tên file, đoạn CŨ chép nguyên văn, đoạn MỚI thay vào. Không viết lại cả file.
3. Không đổi điều kiện trong PRESETS, không đổi thứ tự loại điều kiện hay FUND_METRICS, không dùng innerHTML, không in dữ liệu ra console.
4. Cho biết test nào nên thêm hoặc sẽ phải sửa. Không sửa test chỉ để cho xanh.
Trả lời tiếng Việt, ngắn.
```

Câu lệnh mẫu cho Antigravity:

```
Đọc AGENTS.md, HANDOVER.md, FEATURES.md và docs/cuu-ho.md rồi mới làm. Việc: <mô tả>.
Làm trên nhánh mới, viết test trước khi sửa lỗi, chạy npm test và npm run e2e -- --trace off, đạt hết mới đẩy nhánh.
Ghi 1–3 dòng vào mục 8 của HANDOVER.md. Hỏi tôi trước khi gộp vào main hay chạy workflow.
```

## 4. Việc nên làm định kỳ

- Mỗi tháng: tab Danh mục → xuất file sao lưu, cất ngoài điện thoại.
- Khoảng 50 ngày không ai sửa code: Telegram nhắc sửa một dòng README để GitHub không tắt lịch (`van-hanh.md` mục 5).
- Tháng 1/2027: lọc cổ tức tính từ năm tài chính 2025 trở về, tới 1/7/2027 mới tính 2026. Đây là chủ ý, không phải lỗi.

Đã kiểm ngày 22/12/2026: bộ `npm test` chạy với đồng hồ giả ở 2/1/2027, 2/7/2027 và 29/2/2028 đều không có test nào hỏng theo ngày, nên máy quét không tự dừng vì lý do này.
