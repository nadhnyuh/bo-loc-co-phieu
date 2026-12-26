# Sổ tay vận hành

Dành cho chủ dự án. Mỗi mục ngắn, mỗi điều đều đã đối chiếu với mã nguồn (`scanner/`, `.github/workflows/scan.yml`, `src/ui/`, `login.html`).

## 1. Lần chạy đầu tiên sau khi gộp vào main (đã xong, giữ để tra cứu)

**Đã chạy thành công.** Máy quét đang tự gia hạn đăng nhập trên nhánh `data`, mốc 23/12/2026 ở bước 0 không còn hiệu lực. Mất kết nối TCBS sau này thì làm theo mục 2, không làm lại mục này.

Lịch tự động và nút "Run workflow" chỉ chạy từ nhánh `main`. Vì vậy lượt đầu tiên xảy ra sau khi bạn gộp nhánh vào `main`.

0. Mã đăng nhập cũ trên `main` chỉ sống tới khoảng **23/12/2026** (7 ngày sau lần thử cuối; workflow thử không có lịch nên không gì giữ nó sống). Nếu chạy lượt đầu sau ngày đó, hoặc lượt đầu báo "Mất kết nối TCBS": đăng nhập lại ở `login.html`, cập nhật cả ba secret TCBS (xem README), rồi chạy lại mode `all` (không phải `daily`).
1. Thêm secret `DATA_PASSPHRASE` (tạo ở `login.html`). Bảy secret trong README phải đủ, kể cả `TELEGRAM_CHAT_ID`.
2. Vào **Actions → Quet co phieu → Run workflow** (đừng chọn "Thu ket noi TCBS (ban thu)"), chọn mode `all`. Nên bấm sau 15:00 ngày giao dịch hoặc vào thứ 7, chủ nhật: trong giờ giao dịch phiên chưa đóng nên sẽ không có tin kết quả bộ lọc.
3. Đợi xong (có thể lâu, tối đa 5 giờ). **Đừng bấm Cancel** khi lượt đang chạy: huỷ giữa lúc gia hạn có thể làm mất mã gia hạn mới (TCBS đã thu hồi mã cũ, mã mới chưa kịp lưu lên nhánh `data`). Lỡ bấm Cancel một lần thì bước quét vẫn chạy tiếp tới khi lưu xong mã mới rồi mới dừng, đó là bình thường; **tuyệt đối không bấm "Force cancel"** (cái này giết ngay, có thể mất mã). Hai lượt cũng dùng chung một mã nên GitHub chỉ cho chạy lần lượt; lượt sau tự xếp hàng chờ. Kiểm tra:
   - Nhánh `data` có `state/tcbs-token.enc`, `manifest.json` và 3 file `.bin`: `d`, `wm`, `f`, cùng `journal.bin` (nhật ký tín hiệu, mục 13, đừng xoá) (gói cũ có thể còn `hist`, `signals`, `stats`: bị bỏ qua, để yên).
   - Nhật ký có dòng `data branch: none, token migrated from main`. Nghĩa là mã đăng nhập cũ nằm trên `main` đã được chuyển sang nhánh `data`.
   - Tóm tắt lượt chạy chỉ có số đếm.
   - Không có tin báo lỗi trên Telegram. Trang mở được bằng mật khẩu.
4. Chỉ khi lượt đầu thành công, người bảo trì mới xoá file thử nghiệm cũ và mã cũ trên `main` (công việc "Task 20b"). Đừng xoá sớm, vì lượt đầu cần mã cũ trên `main` để chuyển.

## 2. Cảnh báo Telegram

Các tin dưới đây do `scanner/run.mjs` và `scanner/telegram.mjs` gửi. Tên khoá (cột đầu) là tên trong mã nguồn.

| Khoá | Tin báo | Ý nghĩa | Bạn làm gì |
|---|---|---|---|
| `renew_failed` | Mất kết nối TCBS | Gia hạn mã đăng nhập thất bại, hoặc TCBS từ chối khi quét, hoặc không lưu được mã mới lên nhánh data sau nhiều lần thử | Đăng nhập lại ở `login.html`, cập nhật cả ba secret `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`, rồi chạy `daily` (xem README) |
| `refresh_expiring` | Mã gia hạn TCBS còn dưới 2 ngày | Mã sắp hết hạn | Như trên |
| `missing_secret` | Thiếu secret ... | Tin nêu tên secret thiếu. Cũng dùng khi `DATA_PASSPHRASE` ngắn hơn 12 ký tự | Thêm hoặc sửa secret, chạy lại |
| `token_push_failed` | Mã gia hạn mới chưa lưu được lên nhánh data | Lần đẩy mã mới lên nhánh `data` đầu tiên bị lỗi. Lượt chạy tự thử lại nhiều lần, kể cả lúc kết thúc | Đợi lượt đó chạy xong, **đừng huỷ và đừng chạy lại** (chạy lại chỉ dùng mã cũ đã chết, không lấy được mã mới trên máy chạy). Nếu không có tin nào khác thì không cần làm gì. Nếu sau đó nhận tin "Mất kết nối TCBS" thì mã đã mất: đăng nhập lại, cập nhật cả ba secret (README) |
| `renew_step_failed` | Gia hạn đã đổi mã nhưng bước sau đó lỗi | Mã mới đã lưu, nhưng lượt chạy dừng giữa chừng. Nếu tin ghi "CHƯA lưu được lên nhánh data" thì mã mới chưa lên nhánh `data`; lượt chạy sẽ thử lại khi kết thúc | Tin "đã được lưu": xem nhật ký Actions rồi chạy lại. Tin "CHƯA lưu được": đừng huỷ, đừng chạy lại; nếu sau đó nhận "Mất kết nối TCBS" thì đăng nhập lại (README) |
| `tests_failed` | Bộ kiểm thử lỗi | Chỉ gia hạn và lưu mã, không quét. Nếu bước kiểm thử bị bỏ qua (không chạy) thì cũng chỉ gia hạn, không quét, nhưng không có tin này (xem nhật ký) | Cần sửa mã nguồn |
| `journal_failed` | Phiên này chưa ghi được nhật ký tín hiệu | Chỉ hỏng phần nhật ký (mục 13), dữ liệu và bộ lọc vẫn bình thường | Lặp lại nhiều phiên thì xem nhật ký Actions |
| `run_failed` | Lượt quét gặp lỗi không mong đợi | Lỗi ngoài dự kiến | Xem nhật ký Actions |
| `catchup_incomplete` | Lượt bù đã chạy xong nhưng dữ liệu chưa đủ | Dữ liệu dưới 98% số mã sau lượt 19:07, hoặc lượt 19:07 bị ngắt (hết thời gian, TCBS chậm) nên phiên mới bị loại và trang vẫn hiện dữ liệu phiên trước | Chờ phiên sau, hoặc chạy tay `daily` |
| `pass_rotated` | Mật khẩu dữ liệu đã được đổi | Gói cũ bị thay | Nếu bạn vừa đổi: nhập mật khẩu mới trên trang. Nếu bạn **không** đổi: secret `DATA_PASSPHRASE` đã bị sửa nhầm và dữ liệu cũ đã mất; tạo mật khẩu mới ở `login.html`, dán vào secret, chạy `all` (mục 6) |

Không nhận được tin nào (kể cả khi lượt chạy đỏ): kiểm tra secret `TELEGRAM_BOT_TOKEN` và `TELEGRAM_CHAT_ID`, và bạn đã nhắn `/start` cho bot. Máy quét không báo được lỗi này qua Telegram; chỉ thấy trong tóm tắt hoặc nhật ký lượt chạy ("Chưa cấu hình Telegram" hoặc "Không xác định được chat Telegram").

Ngoài ra có tin nhắc quy tắc 60 ngày (mục 5), không phải báo lỗi. Kết quả bộ lọc không còn gửi qua Telegram: xem trên trang.

**Im lặng nghĩa là ổn, trừ một trường hợp:** nếu GitHub ngừng chạy lịch thì cũng không có tin nào. Thấy trang báo "dữ liệu cũ" thì mở tab Actions kiểm tra.

Ghi chú: mã nguồn còn khoá `keepalive` ("Bộ quét vẫn đang chạy") nhưng `run.mjs` hiện không gọi tới nó.

## 3. Băng cảnh báo vàng trên trang

Trang hiện "Dữ liệu chưa được cập nhật — có thể GitHub đã dừng lịch chạy hoặc mất kết nối TCBS" khi:
- Phiên mới nhất trong dữ liệu cũ hơn phiên đáng lẽ phải có. Trước 20:30 giờ Việt Nam, phiên đáng lẽ phải có là ngày làm việc trước đó. Từ 20:30, là hôm nay (nếu là ngày thứ 2 đến thứ 6).
- Hoặc dữ liệu đang là phiên chưa đóng cửa mà đã sang ngày khác, hoặc đã qua 20:30.

Giới hạn đã biết: trang không có lịch nghỉ lễ. Ngày lễ rơi vào thứ 2 đến thứ 6, sau 20:30 trang vẫn có thể báo cũ dù không có phiên. Khi đó không phải lỗi.

## 4. Lịch quét tự động và chế độ chạy tay

- **15:05 thứ 2–6 (giờ VN):** lượt chính quét nến D/W/M (cron đặt 14:07 vì GitHub hay khởi động trễ, bước chờ giữ tới 15:05).
- **19:07 thứ 2–6:** lượt bù cho các mã còn thiếu trong phiên.
- **07:45 sáng thứ 3–thứ 7 (cron 07:05 chờ tới 07:45):** lượt nhẹ chỉ quét **khối ngoại** (toàn thị trường đã chốt sau phiên trước + bù các mã còn thiếu khối ngoại) dựa trên gói nến sẵn có, không gọi lại nến.
- **09:23 thứ 7:** quét chỉ số cơ bản (`fund`). **09:23 chủ nhật:** quét cơ bản bù khi tuần này chưa đủ; đã đủ thì chỉ gia hạn mã đăng nhập.
- **Chạy tay** (`Actions → Quet co phieu → Run workflow → mode`):
  - `daily`: quét nến ngày + khối ngoại như lượt chính.
  - `foreign`: chỉ quét khối ngoại (toàn thị trường + bù mã thiếu) trên gói nến hiện có, nhanh và không gọi lại nến.
  - `fund`: quét chỉ số cơ bản.
  - `all`: quét cả nến và chỉ số cơ bản.

Hệ thống đo hiệu quả (backtest, theo dõi tín hiệu, tab "Hiệu quả", dòng cảnh báo bộ lọc, tin thống kê tuần) đã bỏ hẳn vì chủ dự án thấy thừa.

## 5. Quy tắc 60 ngày của GitHub

Repo công khai không có hoạt động 60 ngày thì GitHub tắt lịch chạy. Mã làm hai việc (`scanner/keepalive.mjs`), chỉ trong lượt chạy theo lịch:
- Commit cuối trên `main` cũ hơn 45 ngày: tự tạo một commit rỗng "Giữ lịch chạy". Chưa chắc GitHub tính commit này là hoạt động.
- Commit cuối của người (không phải bot) cũ hơn 50 ngày: Telegram nhắc, và chỉ nhắc ở lượt 15:05 các ngày thường. Nội dung: "Để GitHub không tắt lịch chạy: vào repo trên GitHub, sửa một dòng bất kỳ trong README rồi lưu (Commit directly to the main branch)."

Bạn làm gì: sửa một dòng bất kỳ trong README trên điện thoại (qua giao diện web GitHub) và lưu, chọn "Commit directly to the main branch". Cách này chắc chắn được tính.

Nếu GitHub đã tắt lịch (trang báo dữ liệu cũ, không có tin Telegram, trang Actions báo workflow bị tắt): vào Actions → Quet co phieu, bấm **Enable workflow**. Nếu đã quá khoảng 7 ngày không chạy, đăng nhập lại và cập nhật cả ba secret TCBS trước (README), rồi chạy tay `daily` (hoặc `all` nếu dữ liệu trông thiếu).

## 6. Đổi mật khẩu dữ liệu: hậu quả

Cùng nội dung README. Tóm tắt theo mã: mật khẩu không mở được gói cũ thì máy quét **dừng** (tin `pass_mismatch`), không xoá gì; chỉ khi chạy tay workflow với `rotate_data = true` thì máy quét xoá các file `.bin` cũ, quét lại tất cả (giá, cơ bản), và nếu trước đó đã có gói thì gửi tin `pass_rotated`. Gõ nhầm mật khẩu không còn gây hiệu ứng này: chỉ cần sửa lại secret. Ngoài ra các dấu "đã gửi Telegram" (kết quả) và mốc quét cơ bản bị xoá: có thể nhận lại tin của phiên vừa gửi và quét lại cơ bản. Gỡ lỗi gõ nhầm: tạo mật khẩu mới, ghi lại, dán vào `DATA_PASSPHRASE`, chạy `all`.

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
- Tên và ngành có sau lần quét fund đầu tiên sau khi gộp 3a; có thể chạy tay workflow Quet co phieu với mode=fund.
- Đơn vị của `cfo`, `fcf`, `epsGrowth` cần xác nhận lại với dữ liệu thật.

## 11. Đồng bộ bộ lọc giữa các thiết bị (Gist)

Đồng bộ danh sách **bộ lọc của bạn** (không gồm bộ có sẵn, Telegram, dữ liệu TCBS) qua một Gist **bí mật** trong tài khoản GitHub của bạn. Mỗi người dùng có token và gist riêng; muốn chia sẻ cho người khác thì vẫn dùng Xuất/Nhập.

Tạo token (một lần):
1. GitHub → Settings → Developer settings → Personal access tokens.
2. Cách dễ nhất: **Tokens (classic)** → Generate new token (classic) → chỉ tick **gist** → đặt hạn (vd 1 năm) → Generate. Hoặc **Fine-grained**: quyền tài khoản **Gists: Read and write**, không cấp gì khác.
3. Sao chép token (chỉ hiện một lần). Không dán vào chat, issue hay commit.

Bật trên mỗi thiết bị: trang Bộ lọc → **Đồng bộ thiết bị** → dán token → **Kết nối**. Trang tìm gist có tệp `bo-loc-presets.json`; chưa có thì tạo gist bí mật và đẩy bộ lọc của máy lên. Máy thứ hai dán cùng token là thấy bộ lọc.

Khi nào đồng bộ: lúc mở trang, ~2 giây sau mỗi lần lưu/sửa/đổi tên/xoá, khi bấm **Đồng bộ ngay**, và khi quay lại tab (tối đa 1 lần mỗi 60 giây). Dòng trạng thái ghi "Đã đồng bộ lúc HH:MM" hoặc lỗi.

Quy tắc gộp: xoá và sửa — bên nào mới hơn thắng; hai bên cùng sửa — bản mới hơn thắng; lần đầu hai bộ cũ trùng id mà khác nội dung — giữ cả hai; trùng tên thì thêm " (2)". Dấu "đã xoá" giữ 90 ngày. Hai máy sửa cùng một bộ trong vài giây thì lần đẩy sau có thể đè lần trước (không có khoá).

**Theo dõi và Danh mục** (tắt sẵn, tự bật nếu muốn): sau khi kết nối token, trong cùng bảng đó đặt một **mật khẩu đồng bộ** từ 8 ký tự. Mỗi máy nhập đúng mật khẩu này một lần.
- Dữ liệu được mã hoá ngay trên máy rồi mới gửi lên, nằm ở tệp `bo-loc-rieng.enc` trong cùng Gist. Ai có địa chỉ Gist chỉ thấy chuỗi mã hoá. Đừng dùng lại mật khẩu dữ liệu đã chia cho bạn bè.
- Hai máy sửa hai mã khác nhau: giữ cả hai. Cùng sửa một mục: bản mới hơn thắng và có ghi chú để kiểm lại. Một máy xoá, máy kia sửa: giữ lại và ghi chú.
- **Tắt trên máy này**: máy ngừng đồng bộ, dữ liệu vẫn còn. **Quên mật khẩu**: xoá bản mã hoá trên Gist rồi đặt mật khẩu mới từ máy còn dữ liệu; không có cách lấy lại mật khẩu cũ.
- Không đồng bộ: giao diện sáng/tối, bộ lọc đang mở dở, mật khẩu. Vẫn nên xuất file sao lưu định kỳ.

Lỗi thường gặp:
- "Token hết hạn hoặc thiếu quyền Gist": tạo token mới đúng quyền, bấm **Ngắt đồng bộ** rồi kết nối lại. Trang dừng tự đồng bộ cho đến khi bạn bấm **Đồng bộ ngay**.
- "Không thấy Gist đã lưu" (bạn xoá gist): bấm **Tìm lại** (tìm gist khác có tệp đó) hoặc **Tạo mới**.
- "Chưa đồng bộ được, sẽ thử lại": mạng hoặc GitHub lỗi; bộ lọc trên máy không mất, trang tự thử lại sau ~1 phút.

Ngắt: bấm **Ngắt đồng bộ** trên máy đó (xoá token và id gist khỏi máy, bộ lọc vẫn giữ). Muốn thu hồi hẳn: GitHub → Settings → Developer settings → xoá token; muốn xoá dữ liệu: xoá gist `bo-loc-presets.json` trong gist.github.com. Token nằm trong localStorage của trình duyệt (khoá `bo-loc:sync:v1`), không vào tệp xuất, không vào URL, chỉ gửi tới api.github.com. Ai dùng được máy đó mở được token: nên dùng token chỉ quyền Gist và đặt hạn.

## 12. Đọc nhận xét tự động
- **Mục "Nhận xét" trong bảng chi tiết mã** (bấm vào mã): tối đa 3 dòng về điều bộ lọc không kiểm tra — đóng cửa giá trần, giá kéo căng so với MA20 / RSI quá mua, cắt lỗ tham khảo (chỉ bộ lọc giao dịch), thanh khoản thấp. Đó là quy tắc cố định, không phải khuyến nghị mua bán, không dùng tin tức hay AI.
- **Ô Nhận xét ở tab Mã**: ba điểm 0–10 cho định giá, chất lượng, kỹ thuật, mỗi điểm kèm lý do. Mốc chấm là quy ước, chưa kiểm bằng lịch sử. Điểm kỹ thuật cao nghĩa là xu hướng mạnh, không phải điểm mua.
- Muốn chỉnh ngưỡng: nhận xét ở đầu `src/screener/comment.js`, điểm ở `src/dash/score.js`.

## 13. Nhật ký tín hiệu

Sau mỗi phiên đã đóng cửa, máy quét ghi vào `journal.bin` trên nhánh `data` (mã hoá cùng mật khẩu với gói dữ liệu):
- Mã nào lọt từng bộ lọc mẫu, kèm số mã bị loại vì thiếu dữ liệu.
- Nhóm đối chứng: mọi mã cùng sàn và đủ thanh khoản. Bộ lọc chỉ đáng tin nếu mã nó chọn tăng hơn nhóm này.
- Giá đóng cửa của các mã trong nhóm, VN-Index và P/E thị trường.
- Kết quả sau 5/10/20 phiên của từng phiên cũ, ghi thêm khi đủ số phiên (`settleJournal`). Gói giá chỉ giữ khoảng 1 năm; nhờ phần lưu này phiên cũ hơn vẫn đo được.

Xem ở tab Lọc → "Nhật ký tín hiệu"; trang tải file này khi bạn mở mục đó, hoặc khi đang mở một bộ lọc mẫu (để gắn nhãn "Mới lọt"). Lượt chạy lại trong cùng phiên giữ bản đầu, trừ khi lần sau tải được nhiều mã hơn.

Giới hạn cần nhớ:
- **Không quét lại được.** Đừng xoá `journal.bin` hay `journal-old-*.bin`.
- Bộ lọc bạn tự tạo hoặc tự sửa trên máy không được ghi.
- Sửa điều kiện một bộ mẫu trong code thì phần sau được ghi thành bộ khác, không trộn với kết quả cũ.
- Đổi mật khẩu gói: nhật ký cũ được đổi tên thành `journal-old-<số>.bin` và chỉ mở được bằng mật khẩu cũ, nên hãy giữ mật khẩu cũ (hàm `readJournal` trong `scanner/journal.mjs`).
- Giá là giá lúc ghi, chưa điều chỉnh cho cổ tức và chia tách về sau. Trang tự điều chỉnh theo giá trong gói hiện tại khi tính % sau 5/10/20 phiên. Phiên đã quá cũ so với gói thì giữ số lưu lần cuối.
- Vài tuần đầu số tín hiệu quá ít và nhiều mã lặp lại qua các ngày, chưa kết luận được gì.

## 14. HNX chuyển sang HOSE (28/12/2026)

Lịch công bố: 299 mã HNX giao dịch phiên cuối 23/12, nghỉ 24 và 25/12, sang HOSE từ 28/12. **Chưa biết** TCBS trả gì cho các mã này trong những ngày nghỉ và khi nào đổi tên sàn.
- Mã tạm biến mất khỏi mọi danh sách sàn được giữ tối đa 30 ngày kể từ phiên cuối, máy quét vẫn hỏi giá mới mỗi lượt. Trang ghi "Chưa có giá phiên mới". Mã bị huỷ niêm yết cũng ở lại tới 30 ngày.
- Mã đang giữ như vậy không được ghi vào nhật ký tín hiệu.
- Mã HNX được hỏi sau cùng, ở hàng đợi riêng: chúng lỗi hàng loạt thì HOSE và UPCOM vẫn có giá mới, gói vẫn được ghi.
- `fresh` trong manifest và nhật ký Actions là số mã có nến của đúng phiên. Dưới 98% thì lượt bù 19:07 hỏi lại riêng các mã thiếu. Vì vậy ngày 24 và 25/12 lượt bù chạy (`plan: backup_catch_up`) là bình thường.
- Nhận xét "đóng cửa giá trần" tạm tắt cho mọi mã HOSE ở các phiên tới hết 23/12, vì biên độ HNX là 10% còn HOSE 7%. Lịch dời thì sửa `HNX_LAST_SESSION` trong `src/screener/comment.js`.
- Sau khi chuyển, bộ lọc chỉ chọn HNX sẽ rỗng: đổi sang HOSE.
- Kiểm: nhật ký Actions có dòng `kept=… old-bars=…`. Nếu TCBS gỡ các mã này trong lúc chuyển thì `kept` sẽ tăng vọt rồi về gần 0 khi chúng xuất hiện ở HOSE; nếu không gỡ thì `kept` gần 0 suốt.

## 15. Khi có gì đó hỏng

Xem `docs/cuu-ho.md`: tra triệu chứng, quay về bản ổn định, sửa nhỏ bằng khung chat.
