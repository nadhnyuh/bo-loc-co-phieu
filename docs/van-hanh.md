# Sổ tay vận hành

Dành cho chủ dự án. Mỗi mục ngắn, mỗi điều đều đã đối chiếu với mã nguồn (`scanner/`, `.github/workflows/scan.yml`, `src/ui/`, `login.html`).

## 1. Lần chạy đầu tiên sau khi gộp vào main

Lịch tự động và nút "Run workflow" chỉ chạy từ nhánh `main`. Vì vậy lượt đầu tiên xảy ra sau khi bạn gộp nhánh vào `main`.

1. Thêm secret `DATA_PASSPHRASE` (tạo ở `login.html`). Bảy secret trong README phải đủ.
2. Vào **Actions → scan.yml → Run workflow**, chọn mode `all`.
3. Đợi xong (có thể lâu, tối đa 5 giờ). Kiểm tra:
   - Nhánh `data` có `state/tcbs-token.enc`, `manifest.json` và 6 file `.bin`: `d`, `wm`, `f`, `hist`, `signals`, `stats`.
   - Nhật ký có dòng `data branch: none, token migrated from main`. Nghĩa là mã đăng nhập cũ nằm trên `main` đã được chuyển sang nhánh `data`.
   - Tóm tắt lượt chạy chỉ có số đếm.
   - Có tin Telegram. Trang mở được bằng mật khẩu.
4. Chỉ khi lượt đầu thành công, người bảo trì mới xoá file thử nghiệm cũ và mã cũ trên `main` (công việc "Task 20b"). Đừng xoá sớm, vì lượt đầu cần mã cũ trên `main` để chuyển.

## 2. Cảnh báo Telegram

Các tin dưới đây do `scanner/run.mjs` và `scanner/telegram.mjs` gửi. Tên khoá (cột đầu) là tên trong mã nguồn.

| Khoá | Tin báo | Ý nghĩa | Bạn làm gì |
|---|---|---|---|
| `renew_failed` | Mất kết nối TCBS | Gia hạn mã đăng nhập thất bại, hoặc TCBS từ chối khi quét | Đăng nhập lại ở `login.html`, cập nhật `TCBS_REFRESH_TOKEN`, chạy `daily` (xem README) |
| `refresh_expiring` | Mã gia hạn TCBS còn dưới 2 ngày | Mã sắp hết hạn | Như trên |
| `missing_secret` | Thiếu secret ... | Tin nêu tên secret thiếu. Cũng dùng khi `DATA_PASSPHRASE` ngắn hơn 12 ký tự | Thêm hoặc sửa secret, chạy lại |
| `token_push_failed` | Mã gia hạn mới chưa lưu được lên nhánh data | Mã mới đã đổi nhưng chưa lưu được. Có nguy cơ mất mã | Chạy lại workflow ngay |
| `renew_step_failed` | Gia hạn đã đổi mã nhưng bước sau đó lỗi | Mã mới đã lưu, nhưng lượt chạy dừng giữa chừng | Xem nhật ký Actions, rồi chạy lại |
| `tests_failed` | Bộ kiểm thử lỗi | Chỉ gia hạn và lưu mã, không quét | Cần sửa mã nguồn |
| `run_failed` | Lượt quét gặp lỗi không mong đợi | Lỗi ngoài dự kiến | Xem nhật ký Actions |
| `catchup_incomplete` | Lượt bù đã chạy xong nhưng dữ liệu chưa đủ | Dữ liệu dưới 98% số mã sau lượt 19:07 | Chờ phiên sau, hoặc chạy tay `daily` |
| `pass_rotated` | Mật khẩu dữ liệu đã được đổi | Gói cũ bị thay, lịch sử tín hiệu bắt đầu lại | Nhập mật khẩu mới trên trang (mục 6) |
| `measure_failed` | Bước đo hiệu quả gặp lỗi và bị bỏ qua | Quét hằng ngày không bị ảnh hưởng | Xem nhật ký nếu lặp lại |

Ngoài ra có hai loại tin không phải cảnh báo lỗi:
- Tin kết quả bộ lọc sau mỗi phiên (tối đa 15 mã mỗi bộ).
- Tin thống kê hiệu quả vào chủ nhật (mục 4) và tin nhắc quy tắc 60 ngày (mục 5).

Ghi chú: mã nguồn còn khoá `keepalive` ("Bộ quét vẫn đang chạy") nhưng `run.mjs` hiện không gọi tới nó.

## 3. Băng cảnh báo vàng trên trang

Trang hiện "Dữ liệu chưa được cập nhật — có thể GitHub đã dừng lịch chạy hoặc mất kết nối TCBS" khi:
- Phiên mới nhất trong dữ liệu cũ hơn phiên đáng lẽ phải có. Trước 20:30 giờ Việt Nam, phiên đáng lẽ phải có là ngày làm việc trước đó. Từ 20:30, là hôm nay (nếu là ngày thứ 2 đến thứ 6).
- Hoặc dữ liệu đang là phiên chưa đóng cửa mà đã sang ngày khác, hoặc đã qua 20:30.

Giới hạn đã biết: trang không có lịch nghỉ lễ. Ngày lễ rơi vào thứ 2 đến thứ 6, sau 20:30 trang vẫn có thể báo cũ dù không có phiên. Khi đó không phải lỗi.

## 4. Tin thống kê chủ nhật

Tin chỉ được gửi khi bước đo hiệu quả chạy xong và có gì đó để báo: ít nhất một bộ lọc có tín hiệu đã được chấm kết quả, hoặc backtest (chạy thử trên lịch sử) có ít nhất một lệnh. Mỗi phiên chỉ gửi một lần. Tin chạy lần đầu có thể chưa có vì chưa có gì để báo. Tin có dòng cảnh báo: mẫu dưới 30 lệnh thì chưa kết luận được.

## 5. Quy tắc 60 ngày của GitHub

Repo công khai không có hoạt động 60 ngày thì GitHub tắt lịch chạy. Mã làm hai việc (`scanner/keepalive.mjs`), chỉ trong lượt chạy theo lịch:
- Commit cuối trên `main` cũ hơn 45 ngày: tự tạo một commit rỗng "Giữ lịch chạy". Chưa chắc GitHub tính commit này là hoạt động.
- Commit cuối của người (không phải bot) cũ hơn 50 ngày: Telegram nhắc, và chỉ nhắc ở lượt 15:47 các ngày thường. Nội dung: "Mở bộ lọc, bấm Gửi Telegram rồi lưu file cấu hình (hoặc sửa một dòng README) để GitHub không tắt lịch chạy."

Bạn làm gì: sửa một dòng bất kỳ trong README trên điện thoại (qua giao diện web GitHub) và lưu. Cách này chắc chắn được tính.

## 6. Đổi mật khẩu dữ liệu: hậu quả

Cùng nội dung README. Tóm tắt theo mã: mật khẩu mới không mở được gói cũ thì máy quét xoá các file `.bin` cũ, quét lại tất cả (giá, cơ bản, đo hiệu quả), và nếu trước đó đã có gói thì gửi tin `pass_rotated`. Lịch sử tín hiệu và thống kê bắt đầu lại. Gõ nhầm mật khẩu cũng gây đúng hiệu ứng này.

## 7. Điện thoại và iPhone (chưa kiểm trên máy thật)

Các điều sau suy ra từ mã hoặc từ hiểu biết chung, **chưa thử trên máy thật**:
- Lần mở khoá đầu chậm, vì khoá được tính bằng PBKDF2 với 600.000 vòng (`src/shared/crypto.js`, `scanner/package.mjs`). Các lần sau trang nhớ khoá đã tính trong kho lưu của trình duyệt (IndexedDB). Mật khẩu gốc không được lưu.
- Cần trình duyệt đủ mới. Trang dùng `DecompressionStream`; Safari từ 16.4 trở lên mới có.
- Safari có thể xoá dữ liệu trang nếu bạn không ghé khoảng 7 ngày. Khi đó nhập lại mật khẩu.
- Biểu tượng thêm vào màn hình chính có kho lưu riêng, tách khỏi tab Safari. Phải nhập mật khẩu lại ở đó.

## 8. Chung địa chỉ github.io

Trang nằm ở `nadhnyuh.github.io`. Mọi trang khác của cùng tài khoản trên địa chỉ này dùng chung kho lưu của trình duyệt. Đừng đặt trang không tin cậy ở đó.

## 9. Repo công khai

- Nhật ký Actions ai cũng đọc được. Máy quét che (`::add-mask::`) mọi secret trước khi dùng và chỉ in số đếm.
- Không dán token, mật khẩu, chat id vào issue, commit, bình luận hay chat.

## 10. Giới hạn đã biết

- Nguồn dữ liệu chỉ có TCBS.
- Không có CASA và CAR của ngân hàng.
- Backtest dùng giả định T+2 (cổ phiếu về tài khoản sau hai ngày) và biên độ giá. Các giả định này chưa được đối chiếu với quy định sàn.
- Đơn vị của `cfo`, `fcf`, `epsGrowth` cần xác nhận lại với dữ liệu thật.
