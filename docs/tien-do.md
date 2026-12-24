# Tiến độ phase 3 — quét tự động trên GitHub

Cập nhật sau mỗi bước lớn. Nhánh làm việc: `phase3-github-scanner`.
Tài liệu gốc: thiết kế `docs/superpowers/specs/2026-12-16-phase3-github-scanner-design.md`, kế hoạch `docs/superpowers/plans/2026-12-16-phase3-github-scanner.md` (20 task).

Cập nhật lần cuối: 24/12/2026 (mục mới nhất ở cuối file).

## Quyết định đã chốt

- Chạy trên GitHub Actions của repo công khai này, trang lọc trên GitHub Pages, báo sự cố qua Telegram (từ 22/12 không gửi kết quả bộ lọc). Không cần mở laptop.
- Nguồn dữ liệu duy nhất: TCBS. Đã bỏ Vietcap.
- Dữ liệu trên nhánh `data` được mã hóa bằng mật khẩu (AES-GCM, khóa từ PBKDF2 600k vòng). Mã hóa chỉ giảm rủi ro, không thay cho việc đọc điều khoản TCBS (điều khoản **chưa được kiểm**). Chia sẻ mật khẩu cho bạn bè là rủi ro của chủ dự án.
- Lịch quét: 15:05, quét bù 19:07 nếu thiếu dữ liệu.
- Giá hiển thị kiểu vi-VN: 48.350.
- Mục tiêu bộ lọc mẫu: kỳ vọng dương — tỉ lệ thắng khoảng 45–60%, lãi trung bình ≥ 1,5 lần lỗ trung bình (thay cho mục tiêu thắng 80%, không thực tế).
- Mã Telegram nằm trong secret `TELEGRAM_BOT_TOKEN`. Mã cũ đã thu hồi.
- Lịch sử nến: 750 phiên, lấy bằng 3 lần gọi 250 nến (TCBS giới hạn 250/lần, đã kiểm tải lùi theo trang chạy đúng).
- TCBS không có CASA, CAR, DCF; ROIC cũng không có sẵn nhưng máy quét tự tính (FEATURES.md mục 3). Chỉ số ngân hàng còn lại có đủ: nợ xấu, bao phủ nợ xấu, NIM, CIR, LDR, tăng trưởng tín dụng, dự phòng/lợi nhuận trước dự phòng, tỷ lệ xoá nợ.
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
| 14 | Backtest bộ Breakout | Xong, sau đó đã bỏ (nhánh `tang-truong-4`, chủ dự án thấy thừa) |
| 15 | Theo dõi tín hiệu, thống kê | Xong, sau đó đã bỏ (nhánh `tang-truong-4`) |
| 16–17 | Trang lọc | Xong (đã qua 1 vòng sửa sau kiểm tra chéo) |
| 18 | Kiểm thử trình duyệt với dữ liệu giả | Xong (10 kịch bản; đã qua 1 vòng sửa sau kiểm tra chéo; sửa lỗi nút bộ lọc mẫu bỏ qua sàn/GTGD) |
| 19 | Trang tạo mật khẩu dữ liệu | Xong |
| 20 | Chuyển mã TCBS, dọn bản thử, nghiệm thu | 20a xong (README + sổ vận hành `docs/van-hanh.md`, đã kiểm chéo và sửa); 20b (dọn file bản thử trên main) làm sau lượt chạy thật. Kiểm tra toàn nhánh: xong, qua 2 đợt sửa, kết luận đủ điều kiện gộp |

Mỗi task: một người viết, một người kiểm tra độc lập; phần khó (Task 3, 7, 13, 14) có thêm lượt kiểm tra chéo; Task 15, 16–17 cũng đã được kiểm tra chéo bổ sung.

## Việc còn lại

- Đã xong: kiểm tra toàn nhánh và 2 đợt sửa (npm test 509/509, kiểm thử trình duyệt 11/11). Kết luận lượt kiểm lại cuối: đủ điều kiện gộp.
- Đã gộp vào `main` ngày 16/12/2026 (dc41fb4). Bàn giao phiên mới: `HANDOVER.md`.
- Việc chủ dự án tự làm sau khi gộp (chi tiết trong README):
  - Kiểm secret `TELEGRAM_CHAT_ID` đã có.
  - Thêm secret `DATA_PASSPHRASE` (tạo trên trang đăng nhập).
  - Chạy tay workflow "Quet co phieu" với `mode=all` (sau 15:00 ngày giao dịch hoặc cuối tuần).
  - Kiểm nhánh `data`, phần tóm tắt, tin Telegram, trang lọc trên điện thoại.
  - (Tuỳ chọn) Trong một lượt `mode=daily` chạy tay, bấm Cancel một lần để xác nhận bước quét vẫn chạy tới khi lưu xong mã.
- Lượt chạy thật đạt: nhánh `data` có đủ `state/tcbs-token.enc`, `manifest.json` và 6 file `.bin` (kiểm 20/12/2026).
- Task 20b xong 20/12/2026: đã xoá `spike.yml`, `spike/`, `state/tcbs-token.enc` trên main; nâng `actions/checkout` và `actions/setup-node` lên `@v6` (chạy node24) và Node 24 cho cả 2 job. Còn: chủ dự án chạy một lượt `mode=daily` để xác nhận.

## Lộ trình sau góp ý 20/12/2026 (đã duyệt thứ tự)

1. Task 20b + Node 24 — xong, chờ lượt `mode=daily`.
2. (Đã gộp vào main (e955119)) Sửa backtest: nhãn phí (code tính 0,5% **mỗi chiều**, giao diện ghi "khứ hồi"), cắt lịch sử còn 3 năm lịch (hiện mã ít giao dịch kéo về tận 2010), ghi chú "chưa tính RS". Đã làm: nhãn phí ghi "0,5% mỗi chiều, khứ hồi khoảng 1%" (giữ mức phí, không đổi số); chỉ xét tín hiệu trong 3 năm lịch gần nhất (nến cũ hơn chỉ dùng để khởi động chỉ báo; nhóm đối chứng cắt cùng mốc); ghi chú RS nói rõ backtest lỏng hơn bộ lọc thật. Tab "Hiệu quả", dòng cảnh báo bộ lọc, backtest và theo dõi tín hiệu (`hist.bin`, `signals.bin`, `stats.bin`) **đã bỏ hẳn** (nhánh `tang-truong-4`) vì chủ dự án thấy thừa. Giữ nhận xét từng mã. Gói dữ liệu cũ còn các file đó thì trang và máy quét bỏ qua, để yên.
3. Chia thành bốn bước nhỏ:
   - 3a. Giao diện: tên công ty, ngành (getTickerOverview hằng tuần), lọc theo ngành, cột giá trị điều kiện, sửa bộ lọc đã lưu (chưa lưu / Cập nhật / Lưu mới / Hoàn tác), ô "Thêm điều kiện" chia nhóm Kỹ thuật / Cơ bản / Thị trường. **Xong, đã gộp vào `main`.** Cần chạy mode=daily (kiểm Node 24) và mode=fund (điền tên, ngành), rồi xem tỷ lệ mã có ngành và cột Ngành trên điện thoại.
   - 3b. Điều kiện mới — **đã gộp vào main (20/12/2026).** (bp đã gỡ 21/12.) Gồm: chọn loại đường MA (SMA mặc định, EMA, WMA, VWMA) cho giá–MA, MA–MA, MA đang lên, khoảng cách giá–MA; MA–MA trộn khung ngày/tuần/tháng (mỗi đường chọn riêng); chu kỳ RSI n (2–50, mặc định 14); RS n phiên (`rsN`) = hạng phần trăm 1–99 của % tăng n phiên so với các mã đang quét (~400 mã, phương án A); nền tích luỹ (`base`) = (đỉnh cao nhất − đáy thấp nhất)/đáy thấp nhất ≤ x% trong n tuần hoặc n tháng; % mua chủ động trong ngày (`bp`).
     - Đối chiếu với TCBS (FPT, 250 nến ngày tới 18/12/2026): SMA20 khớp; MACD tính từ EMA12 − EMA26 của mình khớp TCBS (TCBS ghi theo nghìn đồng), đường tín hiệu EMA9 khớp, RSI14 khớp → cách khởi tạo EMA (lấy SMA làm điểm đầu) **khớp** TCBS. TCBS không trả EMA20 riêng nên đối chiếu qua MACD.
     - Giới hạn: EMA cần 3n nến, tối đa 250 nến mỗi khung → EMA ngày chỉ tới n ≤ 83; dài hơn thì dùng khung tuần.
     - RS n phiên xếp hạng trên tập mã đang quét (~400), không phải toàn thị trường.
     - `bp` (% mua chủ động): **đã gỡ 21/12 theo quyết định chủ dự án (không khớp app TCBS** — lệch tới ~50 điểm, MCP không có trường nào khớp). Bộ lọc cũ còn điều kiện bp vẫn nạp được, điều kiện bp bị bỏ khi nạp.
     - Backtest điều kiện khung tuần/tháng chưa làm (báo "Chưa backtest được điều kiện khung tuần/tháng"), chuyển sang 3c.
     - Thời gian backtest thử (400 mã × 750 nến giả lập): toàn bộ bộ lọc mẫu ~57 giây, RS n ~5 giây, EMA20 ~10 giây — chấp nhận được cho Action.
   - Đã gộp vào main ngoài lộ trình (20/12): sửa tỷ suất cổ tức (bỏ dòng cổ tức giữ chỗ trước ngày niêm yết, cửa sổ 365 ngày; HPA từ 39,7% còn 16,7%); rà soát chỉ số (SMA5/SMA20/RSI14 của FPT khớp TCBS); sửa "Lưu thành bộ lọc mới" (gợi ý tên không trùng, hỏi lại khi trùng hoặc trống).
   - Chỉ số "Cổ tức cổ phiếu 3 năm" (`stockDiv3y`, nhánh `co-tuc-co-phieu`): tổng % chia cổ phiếu (TCBS ghi `issueMethod` = `share`, có thể gồm cả cổ phiếu thưởng — chưa kiểm) trong 1095 ngày tới phiên. Lọc mã chia cả tiền lẫn cổ phiếu bằng 2 điều kiện "Cổ tức" + "Cổ tức cổ phiếu 3 năm"; không thêm bộ lọc mẫu (chủ dự án chọn). Lịch sử cổ tức lấy 20 dòng (trước là 10). Có số liệu sau lượt `mode=fund` kế tiếp.
   - Sửa theo góp ý 21/12 (nhánh `sua-nhap-so-am-cot-ma`): nút ± đổi dấu cạnh ô % (bàn phím số iPhone không có dấu trừ) cho MA–MA khoảng %, khoảng cách giá–MA, % thay đổi n phiên và ô chỉ số cơ bản; ô % để trống = không giới hạn (vd "≤ −5%"), cần ít nhất một đầu; cột Mã cố định khi kéo ngang bảng. Bộ lọc cũ cho kết quả y như trước.
   - 3c. Nút "Thử bộ lọc đang chọn": chạy backtest ngay trên trình duyệt từ `hist.bin` (chỉ điều kiện kỹ thuật ngày; luôn kèm nhóm đối chứng). **Hoãn (theo chủ dự án, 21/12).**
   - 3d. Đồng bộ danh sách bộ lọc bằng Gist (PAT chỉ quyền Gist). **Đã làm, đã gộp main `135be63`:** gist bí mật `bo-loc-presets.json`, gộp theo `updatedAt` + bia mộ 90 ngày, id ngẫu nhiên `u-xxxxxxxxxx` (id cũ vẫn đọc được), module `src/ui/merge.js` (hàm thuần), `sync.js` (GitHub), `sync-ui.js`. Đặc tả: `docs/superpowers/specs/2026-12-21-3d-dong-bo-gist-design.md`; hướng dẫn token/ngắt: `docs/van-hanh.md` mục 11. Chưa thử với GitHub thật (test dùng fetch giả và page.route).
4. Cơ bản: tăng trưởng n năm / quý (EPS, biên lãi), sở hữu nhà nước (ước tính theo tên cổ đông lớn).
   - **Tăng trưởng, sở hữu nhà nước và cổ tức theo năm: đã gộp main.**
   - Dữ liệu (quét `fund` hằng tuần): lấy ~24 quý báo cáo tỷ số tài chính và thêm báo cáo kết quả kinh doanh (`incomeStatement`, một lệnh gọi TCBS mới cho mỗi mã; ngân hàng dùng `totalOperationIncome` làm doanh thu). Mỗi mã lưu thêm `gq` (8 quý gần nhất, mới trước: tăng trưởng EPS / LNST công ty mẹ / doanh thu so với cùng quý năm trước, ROE, biên lãi gộp, biên lãi ròng, đơn vị %) và `cagr` (tăng trưởng kép 1–5 năm của EPS, LNST, doanh thu; LNST và doanh thu dùng tổng 4 quý). Quý ghép theo (năm, quý), thiếu quý thì ô đó là null; gốc ≤ 0 hoặc (với CAGR) giá trị cuối ≤ 0 thì null. Giá trị làm tròn 2 chữ số thập phân. Các chỉ số cũ giữ nguyên cách tính.
   - Điều kiện mới trong nhóm "Tăng trưởng" (kèm ô `n`): `epsQ`, `profitQ`, `revenueQ` (tăng trưởng cùng kỳ), `roeQ`, `gmQ`, `nmQ` (n quý liên tiếp, n 1–8, mặc định 4) và `epsCagr`, `profitCagr`, `revenueCagr` (kép n năm, n 1–5, mặc định 3). Quý: đạt khi cả n quý gần nhất đều nằm trong [min, max]; cột kết quả hiện giá trị thấp nhất trong n quý. Năm: lấy giá trị kép n năm. Thiếu số liệu (null, hoặc mã chưa có `gq`/`cagr`) tính là "thiếu dữ liệu", giống các chỉ số cơ bản cũ. `n` ngoài khoảng được kẹp về khoảng hợp lệ. Không thêm bộ lọc mẫu, bộ lọc mẫu và bộ lọc đã lưu cho kết quả như cũ.
   - **Sở hữu nhà nước (ước tính):** quét `fund` gọi thêm `largeHolders` (`getLargeShareHolders`, size 20) cho mỗi mã, lỗi thường thì để null (giữ giá trị tuần trước), lỗi nặng/thử lại thì xử lý như `overview`. `src/shared/state-own.js` cộng tỉ lệ các cổ đông có mã tổ chức thuộc danh sách ngắn (`STATE_TICKERS`), hoặc tên chứa cụm như "nhà nước", "Bộ Tài chính", "UBND", hoặc bắt đầu "Tập đoàn"/"Tổng công ty", kết thúc "Việt Nam" và không có "cổ phần"/"CP"/"JSC"; bỏ dòng "Khác". Mỗi mã lưu `stateOwn` (%) và `stateHolders` (tối đa 5 cổ đông khớp). Điều kiện `stateOwn` ("Sở hữu nhà nước (ước tính, %)", nhóm "Sở hữu", mặc định ≤ 50). Trang chi tiết hiện "Nhà nước (ước tính)" và danh sách cổ đông khớp. Chỉ là ước tính theo tên.
   - **Cổ tức theo năm:** `dividends` lấy 40 dòng (trước 20). Mỗi mã lưu thêm `divByYear` (6 năm tài chính gần nhất, cộng dồn các đợt cùng `cashYear`, % mệnh giá, tiền mặt và cổ phiếu); `div`/`divShare` và tỷ suất cổ tức giữ nguyên. Điều kiện `cashDivYears` (mặc định n 3, ≥ 10%) và `stockDivYears` (n 3, ≥ 5%): mọi năm trong Y−1…Y−n (Y = năm của phiên) đều trong [min, max]; năm không có dòng nào tính 0; năm hiện tại không tính. Cột kết quả hiện giá trị thấp nhất. `stockDiv3y` cũ vẫn tính y như trước nhưng ẩn khỏi danh sách thêm điều kiện (bộ lọc đã lưu vẫn hiện và sửa được). Trang chi tiết thay dòng "CT cổ phiếu 3 năm" bằng bảng "Cổ tức theo năm" (5 năm, năm hiện tại ghi "đang chia").
   - **PEG:** `peg` = P/E ÷ tăng trưởng kép EPS 3 năm (`cagr.eps[2]`), làm tròn 2 chữ số, chỉ tính khi cả hai > 0 (ngược lại null). Điều kiện `peg` ("PEG (P/E ÷ tăng trưởng EPS 3 năm)", nhóm "Định giá", mặc định ≤ 1) và hiện ở trang chi tiết.
   - **Vận hành:** số liệu `gq`/`cagr` chỉ có sau lần quét `fund` kế tiếp (chủ nhật, hoặc chạy tay workflow "Quet co phieu" chế độ `fund`). Trước đó các điều kiện mới cho mọi mã là "thiếu dữ liệu". Quét `fund` tăng thêm 1 lệnh gọi TCBS cho mỗi mã cho báo cáo kết quả kinh doanh và thêm 1 lệnh nữa cho cổ đông lớn (`largeHolders`); số liệu sở hữu nhà nước và `divByYear` cũng chỉ có sau lần quét `fund` kế tiếp. Chủ nhật: nếu cơ bản tuần này đã đủ thì lượt chạy chỉ gia hạn mã (không còn bước đo hiệu quả).
5. Phương án A (nhận xét theo luật, có cỡ mẫu, cảnh báo kỳ vọng âm trước). **Bỏ icon Telegram** (theo chủ dự án, 21/12). **Đã làm, đã gộp main (`f15e27f`).** Đặc tả: `docs/superpowers/specs/2026-12-21-5-nhan-xet-design.md`. Module thuần `src/screener/comment.js` (`filterLine`, `tickerNotes`, `sampleOf`), dùng chung cho trang và Telegram; thêm một dòng nối `stats` vào `formatPresetMessage` (không truyền thì tin y như cũ). Ngưỡng (hằng số đặt tên trong module, dễ chỉnh): mẫu nhỏ < 30 lệnh; "ngang đối chứng" khi chênh kỳ vọng < 0,5 điểm % (chỉ so khi nhóm đối chứng ≥ 30 lệnh); kéo căng khi giá cao hơn MA20 ≥ 15%; quá mua khi RSI14 ≥ 75; thanh khoản thấp khi GTGD TB20 < 1 tỉ/phiên; cắt lỗ tham khảo = thấp hơn trong (đáy phiên, giá × 0,94); tối đa 3 dòng mỗi mã; Telegram 3 mã đầu × 2 dòng, tin ≤ 4.000 ký tự (cắt nhận xét trước, không cắt bảng mã). Lưu ý: đặc tả ghi "max(đáy phiên, giá × 0,94)" nhưng backtest dùng min — code theo backtest (xem báo cáo bước 5).

## Rà soát 21/12 (đã sửa, nhánh `tinh-chinh-giao-dien`)

- Ô tiền kiểu vi-VN: ô vốn hoá, dòng tiền KD (`cfo`), dòng tiền tự do (`fcf`) và GTGD TB20 hiểu "1.500" = 1500, "1,5" = 1,5, cho số âm ("-1.500"). Các ô %/chỉ số khác giữ như cũ; số đã lưu không đổi.
- TCBS trả HTTP 429/408: thử lại theo cơ chế sẵn có, tôn trọng `Retry-After` (giây, trần 60 giây).
- Test thời gian `ms < 200` nới lên 1000 ms khi có biến `CI`, để không làm hỏng lượt quét theo lịch (các assert đúng/sai giữ nguyên).
- `login.html`: không còn `innerHTML` với giá trị từ máy chủ (dùng `textContent`/`createElement`).
- Bộ lọc đã lưu: một điều kiện có loại lạ/hỏng chỉ bị bỏ riêng nó; các điều kiện hợp lệ giữ nguyên (trước đây cả bộ bị thay bằng bộ mẫu).
- `DATA_PASSPHRASE` sai: máy quét **dừng** (lỗi `pass_mismatch`, báo Telegram), không xoá/ghi đè gói cũ. Muốn chủ động đổi mật khẩu: chạy tay workflow với `rotate_data = true` (biến `ROTATE_DATA=1`). `manifest.json` đọc lỗi thì in cảnh báo (không in nội dung) và cũng dừng nếu còn file `.bin`.
- Banner "dữ liệu cũ" không báo nhầm ngày lễ nữa: lượt ngày lễ chỉ gia hạn mã nay ghi `checkedAt`/`checkedSession` vào manifest; giao diện coi gói là mới nếu TCBS đã xác nhận không có phiên mới hơn.
- Giao diện: chi tiết mã `aria-modal`; bảng 0 kết quả hiện "Không có mã nào khớp — thử nới điều kiện."; lần đầu theo `prefers-color-scheme` (có `color-scheme` cho thanh cuộn/ô nhập).
- Chưa làm (để sau, đã ghi trong báo cáo rà soát): quét ngày chỉ tải nến Ngày, nén `d.bin`, mã bộ lọc `u<n>` dùng UUID, ghim action theo SHA.

(Đã bỏ backtest.) Kết luận backtest trước khi bỏ: Breakout T+ (178 lệnh, kỳ vọng −1,3%) ngang nhóm đối chứng (−1,1 đến −1,2%), tức bộ lọc chưa tạo lợi thế; không tinh chỉnh tham số để "đẹp số" (curve-fit).
- Chưa kiểm: quy định T+2 và biên độ giá (thiết kế mục 6.8) còn đúng ở thời điểm làm.
- Để sau: 4 dashboard.
- Khi chạy thử GitHub xong: viết file bàn giao để mở phiên mới.

## Cập nhật 21/12 (đã gộp main)
- Nút xoá nhanh điều kiện: xoá tất cả, xoá các điều kiện đang tắt, xoá theo nhóm (nhánh `xoa-nhanh`).
- Lợi nhuận cốt lõi (phi ngân hàng): core = tổng 4 quý (LN từ HĐKD − |chi phí lãi vay|); `coreShare` = core / LN trước thuế × 100; `corePe` = P/E × LN trước thuế / core.
- "Không lỗ năm nào N năm" (`profitYears`, N 1–5, mặc định 5): LNST công ty mẹ từng cửa sổ 4 quý đều ≥ 0 (ngưỡng mặc định `min: 0`, chỉnh được).
- Khối ngoại theo sàn/ngành, chọn n phiên (bảng hiện hết các ngành, không cuộn trong khung).
- Khối ngoại từng mã: `fgn` tối đa 60 phiên, ước tính = KL ròng khối ngoại × giá đóng cửa; điều kiện `foreignNet` ("KN ròng n phiên ≥ x tỉ"); trang chi tiết hiện 5/20/60 phiên. Đã đối chiếu FPT với TCBS 21/12: khớp.
- (Đã gộp main `44b8ca3`) Điều kiện `foreignPct` ("Khối ngoại ròng / GTGD n phiên (%)"): v = tổng `fgn` n phiên gần nhất / tổng GTGD n nến ngày gần nhất (tỉ) × 100, để lọc theo thanh khoản của chính mã thay vì tỉ đồng tuyệt đối. n nguyên 1–60, `op` ≥/≤, giá trị cho phép âm, mặc định n = 20, ≥ 5%. Thiếu `fgn`, ít hơn n phiên hoặc GTGD ≤ 0 thì tính là thiếu dữ liệu. Không gọi thêm TCBS, không có trong bộ lọc mẫu.

## Cập nhật 21/12 — PEG và test chập chờn (đã gộp main `5845d8d`)

- Ghi chú PEG: dòng kết quả có ghi chú "PEG = P/E ÷ tăng trưởng kép EPS 3 năm (%/năm). Khác "TT EPS %" (EPS quý mới nhất so cùng kỳ)…"; trang chi tiết thêm chú thích cuối khối chỉ số cơ bản. Không đổi cách tính.
- Sửa test chập chờn `gitdata.test.js` ("credentials embedded in the remote URL…"): trước đây tạo sẵn cả hai promise rồi mới await lần lượt, khi máy bận lệnh thứ hai có thể lỗi trước khi được gắn handler → `unhandledRejection`. Nay gọi từng lệnh đúng lượt. Chỉ sửa test, không sửa code chạy.
- Kiểm: `npm test` 5 lần liền 776/0, e2e 31/31.
- Từ nay nhật ký bàn giao ngắn ghi ở `HANDOVER.md` (mục "Nhật ký bàn giao"); file này giữ lịch sử chi tiết.

## Cập nhật 22/12 — Sửa bộ lọc mẫu, tự chạy test (nhánh `sua-bo-mau`)

- "Cập nhật bộ lọc này" dùng được cho bộ có sẵn. Bản sửa lưu ở `bo-loc:presets:v1` với id của bộ có sẵn, đồng bộ qua Gist như bộ thường (mới hơn thắng); khôi phục để lại dấu xoá nên lan sang máy khác. Xuất file ghi tên "… (bản sửa)", nhập lại thành bộ thường.
- Tin Telegram dùng `config/telegram.json`, trang nhắc phải chép lại cấu hình (đã bỏ ở đợt `cai-tien-23-12`).
- `test.yml`: chạy khi push (trừ `data`) và pull request.
- Kiểm: `npm test` 781/0, e2e 31/31.

## Cập nhật 22/12 — 5 tab, 4 dashboard, giao diện mới (nhánh `dashboard`)

- Đặc tả, hợp đồng module và ô đánh dấu ở `docs/ke-hoach-dashboard.md`. Tính năng ở `FEATURES.md` mục 5.
- Lý do giữ danh mục trên máy: Gist bí mật ai có địa chỉ cũng đọc được, mật khẩu gói dữ liệu có thể chia cho bạn bè. Safari có thể xoá dữ liệu của trang chưa thêm vào màn hình chính, nên có file sao lưu.
- Bảng màu, font và lớp CSS dùng chung ở `styles.css`. Font tự chứa trong repo, trang không gọi ra ngoài.
- Khối ngoại theo ngành lấy từ chuỗi ngành của TCBS (giống bảng khối ngoại), không cộng từng mã.
- Đã gộp vào `main` 22/12 (chủ dự án duyệt). Kiểm trước khi gộp: `npm test` 849/0, e2e 42/42. Chưa kiểm: iPhone thật, số liệu TCBS thật trong 4 tab mới, đồng bộ Gist thật.

## Cập nhật 22/12 — Góp ý sau khi dùng thật (nhánh `cai-tien-22-12`, đã gộp `main` 22/12, `11bbd16`)

- Ngành: trước đây nhóm cố định theo 20/60 phiên và chỉ dùng trung vị nên bấm khung khác không đổi. Giờ nhóm theo khung đang chọn, có thêm cách tính theo vốn hoá vì VN-Index cũng tính theo vốn hoá. Hai cách có thể trái dấu khi vài mã lớn kéo cả ngành.
- Bộ mẫu mới: `profitAccel`, `garp`, `foreignBuy`, `tightBase`. **Chưa có bằng chứng hiệu quả hơn chọn ngẫu nhiên**, giao diện có ghi điểm yếu từng bộ. Nhánh `data` chỉ giữ 1 commit nên chưa đo được; cần nhật ký tín hiệu.
- Đồng bộ dữ liệu riêng: quy tắc gộp ở `src/ui/personal-sync.js` (`mergePersonal`), cách dùng ở `docs/van-hanh.md` mục 11.
- Soát chéo phần đồng bộ dữ liệu riêng: tái hiện 10 lỗi, sửa 9, lỗi còn lại mới chỉ đổi lời báo (hai máy gửi chồng nhau, mất phản hồi khi gửi, máy lâu không mở, dữ liệu hỏng một phần, bộ nhớ đầy…), phần lớn có bài kiểm trong `test/unit/personal-sync.test.js`. Lỗi chưa sửa hẳn: hai máy sửa cùng một ô thì bản của máy sửa gần nhất được dùng, tính theo máy chứ chưa theo từng mã; có thông báo kèm bản kia.
- Việc nên làm tiếp: (1) nhật ký tín hiệu (đã viết, xem mục dưới); (2) nêu tên các mã bị loại vì thiếu dữ liệu.
- Chưa kiểm: iPhone thật, Gist thật, số liệu TCBS thật trong các phần mới.

## Cập nhật 22/12 — Nhật ký tín hiệu (nhánh `nhat-ky-tin-hieu`, đã gộp `main`, `bdeb49b`)

- Lý do: chưa có bằng chứng bộ lọc nào chọn mã tốt hơn ngẫu nhiên, mà nhánh `data` bị ghi đè mỗi lượt nên không còn dấu vết ngày nào chọn mã nào.
- Khác hệ thống đo đã bỏ ngày 21/12: không backtest, không tab, không tin thống kê, không chấm điểm. Chỉ ghi thêm một file.
- Cách ghi và giới hạn: `docs/van-hanh.md` mục 13. Bài kiểm: `test/unit/journal.test.js`, `test/unit/run.test.js`.
- Chưa kiểm với dữ liệu TCBS thật; lượt quét đầu tiên sau khi gộp mới là lần thử thật.

## Cập nhật 22/12 — Đợt `cai-tien-23-12` (đã gộp `main` 22/12)

- [x] Xoá từng lần mua (`removeBuy` trong `src/dash/portfolio.js`).
- [x] Bỏ tin kết quả bộ lọc và cấu hình Telegram; giữ cảnh báo sự cố.
- [x] Xem Nhật ký tín hiệu trong tab Lọc (`src/shared/journal.js`, `src/dash/journal.js`, `src/ui/journal-ui.js`).
- [x] Bảo vệ khi HNX chuyển sang HOSE (`docs/van-hanh.md` mục 14).
- [x] Ô Nhận xét chấm 3 điểm kèm lý do (`src/dash/score.js`).
- [x] P/E thị trường và biểu đồ % số mã trên MA20/50/200 (`src/dash/market.js`).
- [x] Kiểm chéo độc lập, sửa 4 lỗi tìm được (3 lỗi quanh đợt đổi sàn, 1 lỗi cờ "ước tính" khi xoá lần mua). `npm test` 958/0, e2e 50/50.
- [x] Kịch bản trình duyệt 32 từng hỏng riêng trên GitHub (Chromium 153): trang bỏ dở nội dung phản hồi 404 của `journal.bin`. Đã sửa ở `src/ui/loader.js`; 50/50 trên cả Chromium 153 và 158.

Chưa kiểm: số liệu TCBS thật trong mọi phần trên, `journal.bin` thật, iPhone thật, TCBS trả gì quanh 24–28/12.

Giới hạn đã biết:
- Hai máy cùng sửa một mã trong Danh mục: bản mới hơn thắng cả mã, dòng mua vừa xoá có thể quay lại (có báo xung đột).
- P/E thị trường chưa nói được đắt hay rẻ cho tới khi nhật ký có lịch sử.
- Mã HNX/UPCOM giá dưới 1.000đ có thể bị báo nhầm "giá trần" (lỗi có từ trước).

Việc tiếp theo:
1. Sau lượt quét đầu tiên kể từ khi gộp: nhật ký Actions có `journal: sessions=1`, trang mở được Nhật ký tín hiệu.
2. 24/12 và 28/12: xem dòng `kept=…` và số mã trên trang.
3. Nêu tên các mã bị loại vì thiếu dữ liệu.
4. Khoảng tháng 3/2027, khi mốc 5 phiên có trên 40 phiên đo được: xem bộ lọc nào hơn nhóm đối chứng, ở cả % lượt và số phiên. Mốc 10 và 20 phiên cần khoảng 80 và 160 phiên.

## Cập nhật 22/12 — Đợt `cai-tien-ban-giao`

- [x] Phí mua 0,03%, bán 0,13% (gồm thuế 0,1%); lãi/lỗ tạm tính cùng cách với TCBS.
- [x] Siết chấm điểm theo góp ý của lượt soát chuyên môn; lọc theo điểm trong tab Lọc.
- [x] Hai bộ mẫu mới, ghi chú cách dùng và điểm yếu cho 15 bộ.
- [x] Nhật ký hiện số phiên riêng của từng bộ; test cho bộ xuất hiện giữa chừng.
- [x] Số phiên để bán hết trong Danh mục.
- [x] Bù thanh tab bị lệch trên iOS 26. Chỉ thử bằng độ lệch giả, chưa thử iPhone thật.
- [x] `docs/cuu-ho.md`; kiểm `npm test` ở ba mốc ngày tương lai.

- [x] Viết lại `docs/ban-giao.md` cho Antigravity và Sonnet chat. Chủ dự án duyệt gộp `main` 22/12.

Đề xuất tiếp theo: xem `docs/ban-giao.md` phần E.

## Cập nhật 23/12 — Đợt `bo-mau-23-12`

- [x] Ẩn nút hai bộ "Vừa cắt MA50", "RSI quá bán trên MA200" (nhật ký vẫn ghi).
- [x] "Breakout T+ A+" thành ô "Chặt hơn" trong Breakout T+.
- [x] Đổi tên "Cổ tức tiền mặt bền" thành "Cổ tức tiền mặt cao"; tên cũ vẫn được giữ chỗ.
- [x] Bộ mới "Khoẻ khi thị trường yếu". Chưa kiểm chứng bằng dữ liệu quá khứ, chưa xem số mã lọt trên dữ liệu thật.
- [x] Chủ dự án duyệt gộp `main` 23/12.

## Cập nhật 23/12 — Đợt `nang-cap-23-12`

- [x] Lọc: "Mã chỉ trượt 1 điều kiện", tự mở khi 0 mã.
- [x] Theo dõi: nhãn "Lọt N bộ lọc" và tên bộ.
- [x] Danh mục: tính số cổ phiếu mua theo mức lỗ chịu được.
- [x] Sửa: báo nhầm giá trần ở mã giá rất thấp; giá vốn lẻ nửa đồng.
- [x] Chủ dự án duyệt gộp `main` 23/12.
- Chưa kiểm: số TCBS thật, iPhone thật. Để sau: nhãn "Mới lọt" (cần ít nhất hai phiên nhật ký), nhãn hàng về T+ (phải kiểm quy định trước).

## Cập nhật 23/12 — Đợt `sua-luot-23-12` (theo video quay màn hình)

- [x] Điện thoại: hai thanh đứng yên, chỉ nội dung giữa cuộn. Đánh đổi: thanh địa chỉ của Chrome luôn hiện; kéo xuống để tải lại có thể không còn, dùng nút tải lại trên trang.
- [x] Số tiền, giá, số lượng tự có dấu chấm khi gõ (Danh mục, mức báo giá ở Theo dõi).
- [x] Ô ngày mua không tràn khung; mở trang ở nền tối không chớp trắng; tab Lọc nhớ vị trí cuộn từ lần đầu.
- [x] Chủ dự án duyệt gộp `main` 23/12.
- [x] Chủ dự án thử trên iPhone thật: ổn.

## Cập nhật 23/12 — Đợt `co-tuc-23-12`

- [x] Danh mục: nút "Cổ tức" cho cổ tức tiền mặt, cổ phiếu thưởng, tách cổ phiếu. Nhập đồng/cp hoặc %, xem trước, lưu, hoàn tác.
- [x] Chỉ tính cho số cp mua trước ngày không hưởng quyền; tính lại số lượng, giá vốn, cắt lỗ, chốt lời, mức báo ở Theo dõi.
- [x] Chủ dự án duyệt gộp `main` 23/12.
- Không tự ghi cổ tức: danh sách của TCBS có thể thiếu đợt mới. Từ 24/12 (`diem-9`) có ô nhắc đợt đã qua mà chưa ghi, bạn bấm mới điền. Quyền mua thêm: nộp tiền xong thì ghi bằng "Mua thêm" (chưa chỉnh giá vốn vào ngày GDKHQ).

## Cập nhật 23/12 — Đợt `giao-dien-23-12`

- [x] Lọc: số mã khớp trên từng bộ mẫu; bộ cần nến tuần/tháng chỉ có số sau khi mở một bộ như vậy.
- [x] Lọc: nút nổi "Xem N mã", bấm cả dòng để mở chi tiết, chép danh sách mã.
- [x] Mã và bảng chi tiết: chuyển mã trước/sau theo danh sách vừa xem; hàng "Vừa xem", xoá được.
- [x] Chỉnh nhỏ: chữ và số không bị ngắt giữa chừng, chuyển tab êm hơn, giữ tiêu điểm bàn phím khi chuyển mã.
- [x] Chủ dự án duyệt gộp `main` 23/12.
- Chưa kiểm: iPhone thật, số TCBS thật.

## Cập nhật 23/12 — Đợt `ghim-dau-23-12`

- [x] Bảng chi tiết ở Lọc và tab Mã: ghim phần đầu khi lướt. Theo dõi: bấm chữ mã vào thẳng trang phân tích.
- [x] Sửa: mở lại mã đã xem thì trang nhảy về giữa chừng; tới mã cuối danh sách thì mất con trỏ bàn phím.
- [x] Test: 1022 unit, 64 kịch bản trình duyệt đạt trên hai bản Chromium. Chưa thử được trên Safari/iPhone thật.
- [x] Chủ dự án duyệt gộp `main` 23/12.

## Cập nhật 23/12 — Đợt `goi-b-23-12`

- [x] Cờ rủi ro ở kết quả lọc, Danh mục và tab Mã.
- [x] Danh mục: dòng "Nếu kẹt sàn 3 phiên…" khi tính số lượng mua.
- [x] Chấm điểm: lãi ở đỉnh thì P/E, PEG theo lãi bình quân; lãi ngoài cốt lõi nhưng đều thì không trừ oan.
- [x] Ngân hàng chất lượng: NIM 2,5%. Công ty không vay không còn bị loại vì trống "EBIT/lãi vay".
- [x] Test: 1046 unit, 66 kịch bản trình duyệt đạt trên hai bản Chromium.
- [x] Chủ dự án duyệt, gộp `main` 23/12.
- Chưa kiểm: số TCBS thật, iPhone thật. CASA, CAR: TCBS không cung cấp số để tính.

## Cập nhật 23/12 — Đợt `gon-loc-23-12`

- [x] Điện thoại: chọn bộ lọc mẫu thì khối điều kiện gập lại, bấm vào mới mở.
- [x] ROIC theo quý (8 quý) và tab ROIC cạnh ROE ở tab Mã. Công thức đã rà lại, giữ nguyên.
- [x] Test: 1050 unit, 67 kịch bản trình duyệt đạt trên hai bản Chromium.
- [x] Chủ dự án duyệt gộp `main` và chạy tay một lượt quét cơ bản 23/12 (tab ROIC cần lượt này mới có số).

## Cập nhật 23/12 — Đợt `ban-giao-cuoi-23-12`

- [x] Rà soát cuối: tìm ra và sửa lỗi mất dòng tiền, FCF, CAGR 5 năm vào tháng 1 (test `january.test.js`).
- [x] Điều kiện "ROIC n quý liên tiếp".
- [x] Tab Mã: phần ghim luôn hiện mã đang xem.
- [x] `docs/ban-giao.md`: MCP, bắt đầu với Antigravity, câu lệnh dán sẵn.
- [x] Tab Mã hiện thêm Dòng tiền KD, FCF, Dòng tiền KD/LN và tăng trưởng kép 3 năm (EPS, LNST, doanh thu). Trước đó chỉ lọc được, không xem được số.
- [x] Hỏi thử TCBS một mã: `fromYear` lấy trọn cả năm được hỏi, nên bản sửa tháng 1 đủ quý.
- [x] Test: 1060 unit, 67 kịch bản trình duyệt đạt.
- [x] Chủ dự án duyệt gộp `main` 23/12.

## Cập nhật 23/12 — Đợt `fcf-nhieu-nam-23-12`

- [x] Điều kiện "FCF cộng dồn n năm" (tổng n năm, không bắt năm nào cũng dương).
- [x] Tab Mã: thêm CFO và FCF theo quý (tổng 4 quý) cạnh ROE, ROIC.
- [x] Điểm chất lượng: ROIC gộp với ROE; dòng tiền kinh doanh xét cả nhiều năm; thêm FCF nhiều năm.
- [x] Thêm điều kiện theo cây thư mục; nhóm điều kiện đang có gập được.
- [x] Test: 1071 unit, 69 kịch bản trình duyệt đạt.
- [x] Chủ dự án duyệt gộp `main` và chạy tay một lượt quét cơ bản 23/12.
- [x] Chủ dự án duyệt 23/12: thêm FCF cộng dồn 3 năm ≥ 0 vào bộ "Cổ tức tiền mặt cao", ROIC ≥ 12% vào bộ "Tăng trưởng chất lượng" (nhánh `bo-mau-fcf-23-12`). Mười bốn bộ còn lại giữ nguyên.
- [x] Hai lượt quét chiều 23/12 trên bản này: hằng ngày 397/397 mã (391 mã có nến đúng phiên, `kept=0`), nhật ký có phiên đầu cho 16 bộ; cơ bản 397/397, 0 lỗi.
- [ ] Chưa kiểm: số liệu thật trên trang (cần mật khẩu của chủ dự án), nhất là bộ "Cổ tức tiền mặt cao" sau khi thêm FCF. Các mốc phải xem tiếp: `docs/ban-giao.md` mục E1.

## Cập nhật 23/12 — Đợt `dong-tien`

- [x] Dòng VN-Index: dưới/trên MA20, MA50, MA200 thay cho độ dốc MA20 (nhiễu).
- [x] Tab Ngành: thẻ "Dòng tiền phiên" (mức giao dịch so trung bình 20 phiên trước). Không cần quét lại.
- [x] Rà nhật ký: thêm số phiên hơn nhóm chung, mốc đủ phiên 40/80/160 theo hạn 5/10/20, sửa câu giải thích 50%.
- [x] Rà thẻ dòng tiền: ngành nhỏ xếp cuối, phần tiền ở mã đứng giá, mã chiếm từ 50% giá trị ngành, 5 phiên gần đây.
- [x] Test: 1094 unit, 74 kịch bản trình duyệt đạt.
- [x] Chủ dự án đã duyệt gộp `main`.
- [ ] Chưa kiểm: số liệu thật và iPhone thật.
- [ ] Chưa kiểm: iPhone thật và số liệu thật.

## Cập nhật 23/12 — Đợt `chi-so-nganh`

- [x] Trung vị ngành: tính cả mã đang xem, ghi rõ tính từ bao nhiêu mã (trước đây bỏ mã đang xem nên mỗi mã thấy một số khác).
- [x] Doanh nghiệp thường: biểu đồ 8 quý biên gộp, biên ròng, ngày tồn kho, ngày phải thu; nợ vay ròng/vốn chủ.
- [x] Ngân hàng: biểu đồ 8 quý trong thẻ "Chỉ số ngân hàng"; thêm dự phòng/lợi nhuận trước dự phòng và tỷ lệ xoá nợ.
- [x] Test: 1100 unit, 75 kịch bản trình duyệt đạt.
- [x] Chủ dự án đã duyệt gộp `main` và chạy một lượt quét cơ bản.
- [ ] Chưa kiểm: iPhone thật và số liệu thật.

## Cập nhật 23/12 — Đợt `gap-gon`

- [x] Tab Mã: 8 ô chỉ số chính (ngân hàng 6), còn lại trong "Xem thêm"; Sở hữu và Cổ tức gập một dòng.
- [x] Tab Danh mục: form thêm mở bằng nút, có "Huỷ"; "Phí và sao lưu", "Cách tính và lưu ý" gập.
- [x] Tab Ngành: lời giải thích vào "Cách đọc". Tab Lọc: ô "Tra mã" đổi thành "Soi theo bộ lọc".
- [x] Test: 1106 unit, 76 kịch bản trình duyệt đạt.
- [x] Chủ dự án đã duyệt gộp `main`. Không cần quét lại.
- [x] Lượt quét cơ bản của đợt `chi-so-nganh`: 397/397 mã, 0 lỗi.
- [ ] Chưa kiểm: iPhone thật và số liệu thật.

## Cập nhật 24/12 — Đợt `ux-trua`

- [x] Lọc, Mã: tra theo tên công ty. Mã: hàng "Đi nhanh tới mục", thẻ "Mã cùng ngành".
- [x] Theo dõi: còn bao nhiêu % tới mức báo, xếp theo "Gần mức", vùng bấm chữ mã rộng hơn.
- [x] Danh mục: nhắc sao lưu, thống kê theo khoảng thời gian, màn hình lúc chưa có mã.
- [x] Chung: số trên tab khi có mã chạm mức, nút "Hoàn tác" sau khi xoá, xin trình duyệt giữ dữ liệu.
- [x] Test: 1123 unit, 84 kịch bản trình duyệt đạt.
- [x] Chủ dự án giao tự quyết gộp `main`. Không cần quét lại.
- [ ] Chưa kiểm: iPhone thật và số liệu thật.
