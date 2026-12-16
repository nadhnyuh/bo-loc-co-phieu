# Bộ lọc cổ phiếu

Bộ lọc cổ phiếu Việt Nam cho cá nhân. Mỗi ngày giao dịch, máy của GitHub tự lấy dữ liệu, lọc sẵn vài bộ và nhắn kết quả qua Telegram. Bạn cũng mở được trang web để tự lọc trên điện thoại.

**Lưu ý quan trọng**
- Dữ liệu lấy từ máy chủ MCP chính thức của TCBS.
- Đây là dự án cá nhân, **không phải sản phẩm của TCBS** và không dùng logo hay thương hiệu của TCBS.
- Chúng tôi **chưa kiểm tra điều khoản sử dụng của TCBS**. Dùng dữ liệu này thế nào là trách nhiệm của bạn.
- Kết quả lọc chỉ để tham khảo, không phải lời khuyên đầu tư.

## Hai trang bạn dùng

- Trang bộ lọc: https://nadhnyuh.github.io/bo-loc-co-phieu/
- Trang đăng nhập TCBS (và tạo mật khẩu dữ liệu): https://nadhnyuh.github.io/bo-loc-co-phieu/login.html

Lần đầu mở trang bộ lọc, trang hỏi mật khẩu dữ liệu (`DATA_PASSPHRASE`, xem bên dưới). Nhập đúng thì dữ liệu hiện ra.

## Nó chạy thế nào

GitHub tự chạy theo lịch sau (giờ Việt Nam):

| Giờ | Ngày | Việc |
|---|---|---|
| 15:47 | Thứ 2 đến thứ 6 | Quét giá ngày, tuần, tháng; gửi Telegram |
| 19:07 | Thứ 2 đến thứ 6 | Chạy bù. Nếu 15:47 đã đủ dữ liệu và đã gửi Telegram thì chỉ gia hạn mã đăng nhập |
| 09:23 | Thứ 7 | Quét chỉ số cơ bản (P/E, ROE...) |
| 09:23 | Chủ nhật | Quét cơ bản bù nếu chưa đủ, rồi đo hiệu quả các bộ lọc và gửi tin thống kê |

- Ngày nghỉ lễ không có phiên thì lượt chạy chỉ gia hạn mã đăng nhập, không quét.
- GitHub đôi khi chạy trễ vài phút. Đó là bình thường.
- Dữ liệu được **mã hoá** rồi lưu trên nhánh `data` của repo. Người lạ vào repo chỉ thấy file mã hoá.
- Trang web tải file mã hoá đó về và giải mã ngay trên máy bạn bằng mật khẩu dữ liệu.

## Cài đặt các Secrets

Secret là chỗ GitHub cất giá trị bí mật. Vào repo trên GitHub, chọn **Settings → Secrets and variables → Actions → New repository secret**, đặt đúng tên rồi dán giá trị.

| Tên | Là gì | Lấy ở đâu |
|---|---|---|
| `TCBS_CLIENT_ID` | Mã định danh ứng dụng với TCBS | Trang `login.html`, sau khi đăng nhập xong |
| `TCBS_CLIENT_SECRET` | Mã bí mật đi kèm ứng dụng | Trang `login.html`, sau khi đăng nhập xong |
| `TCBS_REFRESH_TOKEN` | Mã gia hạn: cho phép máy quét đăng nhập thay bạn | Trang `login.html`, sau khi đăng nhập xong |
| `TOKEN_KEY` | Khoá để mã hoá mã gia hạn trước khi lưu | Trang `login.html` tạo sẵn một giá trị, chỉ lấy ở lần cài đầu tiên. Đã có rồi thì **đừng thay** |
| `DATA_PASSPHRASE` | Mật khẩu mã hoá dữ liệu và mở trang bộ lọc. Tối thiểu 12 ký tự | Nút "Tạo mật khẩu" trong `login.html`. Cất vào trình quản lý mật khẩu |
| `TELEGRAM_BOT_TOKEN` | Mã của bot Telegram sẽ nhắn cho bạn | Nhắn BotFather trên Telegram để tạo bot |
| `TELEGRAM_CHAT_ID` | Số nhận dạng cuộc trò chuyện giữa bạn và bot. **Bắt buộc đặt** | Xem hướng dẫn ngay dưới bảng |

Không bao giờ dán giá trị thật của các secret này vào chat, issue, commit hay file trong repo.

**Lấy `TELEGRAM_CHAT_ID`** (phải đặt, không để trống):
1. Nhắn cho bot của bạn một tin bất kỳ (ví dụ `/start`).
2. Trên trình duyệt điện thoại của chính bạn, mở `https://api.telegram.org/bot<BOT_TOKEN>/getUpdates`, thay `<BOT_TOKEN>` bằng mã bot.
3. Tìm đoạn `"chat":{"id":` và chép con số ngay sau đó (có thể có dấu `-`). Dán số đó vào secret.
4. Địa chỉ ở bước 2 chứa mã bot: chỉ mở trên máy của bạn, đừng chụp màn hình hay gửi cho ai.

Vì sao không để trống: nếu trống, máy quét tự đoán người nhắn bot gần nhất. Telegram chỉ giữ tin khoảng 24 giờ, nên sau 24 giờ không ai nhắn bot thì mọi tin (kể cả cảnh báo mất kết nối) không đến nữa. Và ai nhắn bot gần nhất có thể nhận kết quả lọc của bạn.

## Khi TCBS đăng nhập hết hạn

Dấu hiệu: Telegram báo "Mất kết nối TCBS" hoặc "Mã gia hạn TCBS còn dưới 2 ngày".

1. Mở trang `login.html`.
2. Bấm "Đăng nhập TCBS" và làm theo hai bước trên trang.
3. Mỗi lần đăng nhập, trang tạo một bộ mã TCBS mới. Hãy cập nhật **cả ba** secret `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN` (Settings → Secrets and variables → Actions → biểu tượng bút chì cạnh tên secret → dán → Update secret), kể cả khi trông giống cũ. **Không** đổi `TOKEN_KEY`. Sửa xong cả ba rồi mới chạy, và tránh sửa đúng lúc 15:47 hoặc 19:07.
4. Vào **Actions → Quet co phieu → Run workflow** (file `scan.yml`; đừng chọn "Thu ket noi TCBS (ban thu)", đó là workflow thử cũ), chọn mode `daily`, bấm chạy. (Riêng lần chạy đầu tiên của cả dự án, dùng `all`.)

Giải thích: mã gia hạn sống khoảng 7 ngày tính từ lần gia hạn gần nhất. Mỗi lượt chạy (kể cả thứ 7, chủ nhật, ngày lễ) tự gia hạn và kéo dài thêm. Nếu hơn khoảng 7 ngày không có lượt nào chạy (ví dụ GitHub tắt lịch), mã chết và bạn phải đăng nhập lại như trên.

Nếu GitHub đã tắt lịch chạy (xem `docs/van-hanh.md`, mục 60 ngày): vào Actions → Quet co phieu → **Enable workflow**. Nếu đã quá khoảng 7 ngày không chạy, đăng nhập lại trước, rồi chạy tay `daily`.

## Đổi mật khẩu dữ liệu

1. Mở `login.html`, bấm "Tạo mật khẩu", chép mật khẩu mới.
2. Cập nhật secret `DATA_PASSPHRASE`.
3. Chạy **Quet co phieu** với mode `all` (cách chạy ở mục dưới).

Hậu quả (theo đúng cách mã đang làm):
- Máy quét thấy mật khẩu mới không mở được gói cũ nên xoá toàn bộ gói cũ và quét lại từ đầu. Gói cũ không đọc được nữa.
- Bạn nhận một tin Telegram báo mật khẩu đã đổi.
- Lịch sử tín hiệu và thống kê hiệu quả bắt đầu lại từ đầu.
- Trang bộ lọc hỏi lại mật khẩu. Ai bạn đã chia sẻ phải nhận mật khẩu mới.
- Gõ nhầm mật khẩu trong secret cũng bị coi là "đổi mật khẩu" và xoá gói cũ. GitHub không cho xem lại secret nên bạn không biết mật khẩu đang dùng là gì. Cách gỡ: tạo mật khẩu mới ở `login.html` và ghi lại, dán vào `DATA_PASSPHRASE`, chạy `all`.
- Các dấu "đã gửi Telegram" và mốc thời gian quét cơ bản bị xoá. Bạn có thể nhận lại tin kết quả của phiên vừa gửi, và trang có thể báo "Chưa có chỉ số cơ bản" cho tới khi quét cơ bản đủ.

## Chạy tay

Vào **Actions → Quet co phieu → Run workflow** (file `scan.yml`; đừng chọn "Thu ket noi TCBS (ban thu)", đó là workflow thử cũ), chọn mode:

- `daily`: quét giá ngày, tuần, tháng (như lượt 15:47). Gửi Telegram nếu phiên đã đóng cửa (từ 15:00), chưa gửi cho phiên đó và đã quét đủ từ 98% số mã.
- `fund`: chỉ quét chỉ số cơ bản. Cần đã có dữ liệu giá từ trước.
- `all`: quét giá, quét cơ bản, tải lại toàn bộ lịch sử nến dài và đo hiệu quả. Lâu nhất (tối đa 5 giờ). Dùng cho lần chạy đầu tiên và sau khi đổi mật khẩu.

Lần chạy đầu tiên của cả dự án: dùng `all`, bấm sau 15:00 ngày giao dịch hoặc vào cuối tuần. Mã đăng nhập cũ lưu trên nhánh `main` chỉ sống tới khoảng 23/12/2026. Nếu chạy sau ngày đó, hoặc lượt đầu báo "Mất kết nối TCBS", hãy đăng nhập lại (cập nhật cả ba secret TCBS) rồi chạy lại `all`.

## Chia sẻ cho bạn bè

Gửi họ link trang bộ lọc và mật khẩu dữ liệu, mỗi thứ qua kênh riêng tư. Có mật khẩu là đọc được dữ liệu TCBS của bạn. Vì chưa kiểm tra điều khoản TCBS nên rủi ro do bạn tự chịu.

## Nghiệm thu: chạy thật trên GitHub

Tick từng ô khi xong.

**Lượt chạy tay đầu tiên (mode `all`)**
- [ ] Lượt chạy kết thúc xanh.
- [ ] Nhánh `data` có `state/tcbs-token.enc`, `manifest.json` và 6 file `.bin`: `d`, `wm`, `f`, `hist`, `signals`, `stats`.
- [ ] Tóm tắt lượt chạy chỉ có số đếm, thời gian, OK hoặc lỗi. Không có secret, không có danh sách mã.
- [ ] Nhận được tin kết quả bộ lọc trên Telegram. Chỉ có khi bấm chạy sau 15:00 ngày giao dịch (hoặc cuối tuần) và quét đủ từ 98% số mã.
- [ ] Trang bộ lọc mở được trên điện thoại bằng mật khẩu.

**Ba phiên giao dịch liên tiếp**
- [ ] Phiên 1: có lượt 15:47, có tin Telegram, ngày dữ liệu trên trang đã đổi.
- [ ] Phiên 2: như trên.
- [ ] Phiên 3: như trên.

**Một cuối tuần**
- [ ] Thứ 7: lượt quét cơ bản chạy xong.
- [ ] Chủ nhật: lượt chạy xong và có tin thống kê hiệu quả. Tin chỉ gửi một lần cho mỗi phiên: nếu lượt `all` đầu tiên đã gửi tin thống kê cho cùng phiên thứ 6 thì chủ nhật đó không gửi lại. Khi đó tick ô này vào chủ nhật của tuần sau. Xem `docs/van-hanh.md`.

**Đối chiếu**
- [ ] Cùng một phiên, số mã khớp trên trang bằng số mã trong tin Telegram (tin Telegram liệt kê tối đa 15 mã).

## Gặp sự cố

Xem `docs/van-hanh.md`: bảng các cảnh báo Telegram, băng cảnh báo vàng trên trang, quy tắc 60 ngày của GitHub, ghi chú cho điện thoại và các giới hạn đã biết.
