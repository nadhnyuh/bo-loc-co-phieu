# FEATURES — danh sách tính năng

Ngắn gọn: tính năng gì, tính thế nào, nằm ở đâu. Chi tiết và lý do ở `docs/tien-do.md`. Quy tắc sửa ở `HANDOVER.md`.
Cập nhật khi thêm/đổi tính năng. Cập nhật lần cuối: 24/12/2026.

## 1. Dữ liệu (máy quét, `scanner/`)

| Dữ liệu | Khi nào | Ghi chú |
|---|---|---|
| Nến Ngày/Tuần/Tháng, 750 phiên (3 × 250) | 15:05 thứ 2–6, bù 19:07 | ~400 mã HOSE/HNX/UPCOM |
| Chỉ số cơ bản, ~24 quý tỷ số + KQKD, cổ đông lớn, cổ tức 40 dòng, tên/ngành | thứ 7 9:23, bù chủ nhật | chỉ số mới chỉ có sau lượt `fund` kế tiếp |
| Khối ngoại từng mã (`fgn`, tối đa 60 phiên) và theo sàn/ngành | lượt ngày | ước tính = KL ròng × giá đóng cửa |
| Gói dữ liệu | mỗi lượt | `*.bin` AES-GCM (PBKDF2 600k) trên nhánh `data`; mật khẩu sai → dừng, không ghi đè |
| Nhật ký tín hiệu | mỗi phiên đã đóng | `journal.bin` (mã hoá): mã lọt từng bộ mẫu, nhóm đối chứng, giá đóng cửa, P/E thị trường, kết quả sau 5/10/20 phiên. Xem ở tab Lọc (`journal.mjs`) |
| Mã tạm vắng khỏi mọi danh sách sàn | lượt ngày | giữ giá và chỉ số cũ tối đa 30 ngày kể từ phiên cuối, vẫn hỏi giá mới; trang ghi "Chưa có giá phiên mới". Dành cho đợt HNX chuyển sang HOSE 28/12/2026 |

## 2. Loại điều kiện (`src/screener/model.js` `UNITS_BY_TYPE`, chấm ở `evaluate.js`)

Thứ tự trong code là thứ tự cố định, chỉ thêm vào cuối.

| type | Nhãn | Ý nghĩa ngắn |
|---|---|---|
| priceMa | Giá so với MA | giá trên/dưới MA (SMA/EMA/WMA/VWMA), khung D/W/M |
| maMa | MA so với MA | hai đường MA, mỗi đường chọn khung riêng, có khoảng % |
| maRising | MA đang dốc lên | MA hiện tại > MA k phiên trước |
| priceMaDist | Giá cách MA (%) | khoảng cách % giá–MA |
| priceChange | Tăng/giảm N phiên (%) | |
| breakHL | Phá đỉnh/đáy | phá đỉnh/đáy n phiên trong k phiên |
| rsiRange | RSI trong khoảng | chu kỳ n 2–50, mặc định 14 |
| rsiCrossUp | RSI vừa cắt lên mức | |
| rsN | RS n phiên (hạng %) | hạng 1–99 của % tăng n phiên so với các mã đang quét |
| base | Nền tích luỹ | (đỉnh − đáy)/đáy ≤ x% trong n tuần/tháng |
| volSpike | Khối lượng so với TB | |
| volHigh | KL cao nhất N phiên | |
| closeNearHigh | Đóng cửa gần đỉnh phiên | |
| rs | RS (TCBS) tối thiểu | số RS do TCBS trả |
| range52 | Vị trí trong biên 52 tuần | |
| fund | Chỉ số cơ bản | xem mục 3 |
| vnindexMa | VN-Index so với MA | |
| foreignNet | Khối ngoại ròng n phiên | tổng `fgn` n phiên ≥/≤ x tỉ |
| foreignPct | Khối ngoại ròng / GTGD n phiên (%) | tổng `fgn` n phiên / tổng GTGD n phiên × 100; n 1–60 |
| volRatio | Tỷ lệ KL TB ngắn / dài | KL TB ngắn phiên / KL TB dài phiên (mặc định 5 / 20) ≥/≤ x lần |
| foreignDays | Số phiên khối ngoại mua ròng | số phiên có `fgn > 0` trong n phiên gần nhất (n 1–60) |

Đã gỡ: `bp` (% mua chủ động, không khớp app TCBS). Bộ lọc cũ có `bp` vẫn nạp được, điều kiện đó bị bỏ.

## 3. Chỉ số cơ bản (`type: 'fund'`, `FUND_METRICS`; nhãn ở `FUND_INFO` trong `src/ui/view.js`; tính ở `src/shared/fund.js`)

| Nhóm | Chỉ số (metric) |
|---|---|
| Định giá | pe, pb, evEbitda, capBn (tỉ), peg |
| Hiệu quả | roe, roa, roic, grossMargin, netMargin |
| Tăng trưởng | growth5y, epsGrowth; epsQ/profitQ/revenueQ (cùng kỳ, n quý liên tiếp, n 1–8); roeQ/gmQ/nmQ/roicQ (n quý liên tiếp đạt mốc; ROIC mỗi quý tính trên 4 quý gần nhất nên các quý liền nhau trùng dữ liệu, ngân hàng, chứng khoán, bảo hiểm không có số); epsCagr/profitCagr/revenueCagr (kép n năm, n 1–5) |
| Chất lượng lợi nhuận | coreProfit, coreShare, corePe, profitYears |
| Sức khoẻ tài chính | de, debtEq, ebitInt, netDebtEq (nợ vay ròng/VCSH, phi ngân hàng/tài chính), newCap (vốn mới 4 quý / vốn chủ đầu kỳ, %) |
| Dòng tiền | cfo, fcf (4 quý, tỉ), cfoProfit; fcfYears (FCF cộng dồn n năm, n 1–5, mặc định 3 năm, từ 0 tỉ); fcf = `fromSale` + `investCost`, không dùng trường `freeCashFlow` của TCBS vì số không khớp phép tính này |
| Cổ tức | divYield, cashDivYears, stockDivYears (stockDiv3y ẩn, vẫn tính cho bộ lọc cũ) |
| Sở hữu | stateOwn (ước tính theo tên cổ đông lớn, `src/shared/state-own.js`) |
| Ngân hàng | npl, coverage, nim, cir, ldr, loanGrowth, provRate (dự phòng/LN trước dự phòng), writeoff (tỷ lệ xoá nợ) |

Công thức đáng nhớ:
- **PEG** = P/E ÷ `cagr.eps[2]` (tăng trưởng kép EPS 3 năm; số EPS của TCBS chia theo số cổ phiếu hiện tại nên gần bằng tăng trưởng LNST, chưa tính pha loãng), chỉ tính khi cả hai > 0. Khác "TT EPS %" (EPS quý mới nhất so cùng kỳ). Ô "EPS kép 3 năm" đã bỏ khỏi thẻ Chỉ số cơ bản (chỉ giữ "LNST kép 3 năm"); điều kiện lọc `epsCagr` vẫn giữ kèm ghi chú.
- **Tỷ suất cổ tức** = tổng cổ tức tiền mặt 365 ngày gần nhất ÷ giá đóng cửa (bỏ dòng trước ngày niêm yết).
- **LN cốt lõi** (phi ngân hàng) = tổng 4 quý (LN từ HĐKD − |chi phí lãi vay|); `coreShare` = core / LN trước thuế × 100; `corePe` = P/E × LN trước thuế / core.
- **ROIC %** (`roicOf`, không có cho ngân hàng, chứng khoán, bảo hiểm) = LN hoạt động 4 quý × (1 − thuế suất) ÷ bình quân đầu và cuối kỳ của (vốn chủ + nợ vay ngắn hạn + nợ vay dài hạn). Thuế suất = 1 − LN sau thuế / LN trước thuế, giữ trong 0–50%; không tính được thì lấy 20%. **Không trừ tiền mặt**, nên công ty giữ nhiều tiền ra thấp hơn. Mức mặc định ≥ 12% là quy ước. Quanh lúc bán công ty con, vốn đầu kỳ và cuối kỳ không cùng phạm vi nên số kém tin cậy.
- **ROIC theo quý** (`gq.roic`, 8 quý, mới nhất trước): tại mỗi quý tính y như trên, với 4 quý kết thúc ở quý đó và vốn đầu, cuối của 4 quý ấy. Cần 12 bảng cân đối; thiếu quý nào thì các quý dùng tới nó để trống. Tab Mã vẽ mức ROIC cạnh ROE, không vẽ % tăng trưởng; tab ROIC ẩn khi mã không có số.
- "EBIT/lãi vay" trống mà nợ vay/vốn chủ từ 0 đến 0,05 thì vẫn đạt điều kiện mức tối thiểu (gần như không vay). Không biết nợ thì vẫn là thiếu dữ liệu.
- **profitYears**: LNST công ty mẹ mỗi cửa sổ 4 quý trong n năm đều ≥ ngưỡng (mặc định 0).
- **fcfYears**: cộng FCF của n năm (mỗi năm = 4 quý liền nhau, lùi từ quý mới nhất) rồi so với khoảng đặt, không bắt năm nào cũng dương. Thiếu một năm là thiếu dữ liệu; ngân hàng không có số.
- **CFO, FCF theo quý** (`gq.cfo`, `gq.fcf`): mỗi quý là tổng 4 quý kết thúc ở quý đó, tỉ đồng. Có mã từ 10.000 tỉ thì biểu đồ vẽ bằng nghìn tỉ. `yr.cfo`, `yr.fcf` là 5 năm dùng cho điểm chất lượng.
- **Quý liên tiếp**: đạt khi cả n quý gần nhất trong [min, max]; cột kết quả hiện giá trị thấp nhất.
- **cashDivYears/stockDivYears**: n năm tài chính gần nhất đã chốt cổ tức, mỗi năm trong [min, max]; năm không chia tính 0; năm hiện tại không tính. Trước 1/7 năm ngoái cũng chưa tính (đại hội mùa xuân mới chốt cổ tức năm trước), nên tháng 1/2027 lọc từ năm 2025 trở về; mốc 1/7 là quy ước (`closedDivYear`).
- Thiếu số liệu → "thiếu dữ liệu", không tính là đạt.

## 4. Bộ lọc mẫu (`PRESETS`, không sửa nếu chưa được duyệt)

minervini (Xu hướng mạnh), cross50 (Vừa cắt MA50), rsiOversold (RSI quá bán trên MA200), breakoutT (Breakout T+), pullbackT (Pullback T+), quality (Tăng trưởng chất lượng), breakoutTA (Breakout T+ A+), bankQuality (Ngân hàng chất lượng), cashDividend (Cổ tức tiền mặt cao), profitAccel (Lợi nhuận tăng tốc), garp (Tăng trưởng giá hợp lý), foreignBuy (Khối ngoại gom), tightBase (Nền chặt gần đỉnh), assetValue (Rẻ theo tài sản, lãi đều), cycleTurn (Chu kỳ vừa hồi), weakMarket (Khoẻ khi thị trường yếu; chỉ có mã khi VN-Index dưới MA50), netCashDiv (Tiền mặt ròng & Cổ tức đều), cleanGrowth (Tăng trưởng sạch), vcp (VCP — Siết nền cạn vol). Mười bộ cuối chưa kiểm chứng bằng dữ liệu quá khứ, ghi rõ trong mục «Cách dùng và điểm yếu» khi mở bộ. Bộ có sẵn đổi tên được (tên nằm ở `label`, `name` gốc giữ nguyên) và khôi phục được. cross50, rsiOversold và breakoutTA không có nút riêng (`HIDDEN` trong `src/ui/presets.js`): nhật ký vẫn ghi, bộ đã sửa hoặc đổi tên thì vẫn hiện nút. breakoutTA mở bằng ô «Chặt hơn» khi đang mở Breakout T+. Telegram mặc định: breakoutT, quality.

Đổi ngày 23/12 (đã duyệt): quality thêm `roic` ≥ 12; cashDividend thêm `fcfYears` ≥ 0 với n = 3. Ai đã tự sửa hai bộ này trên máy thì vẫn dùng bản đã sửa cho tới khi bấm khôi phục.

## 5. Giao diện (`index.html`, `styles.css`, `src/ui/`)

Năm tab: Lọc, Mã, Theo dõi, Danh mục, Ngành. Số nhỏ trên tab Theo dõi, Danh mục là số mã đã chạm mức báo, cắt lỗ hoặc chốt lời bạn đặt (`src/dash/alerts.js`). Xoá mã hoặc lệnh xong có nút "Hoàn tác" trong 8 giây. Điện thoại: đầu trang và thanh tab ở đáy đứng yên, chỉ nội dung giữa cuộn (`#page`, `src/ui/scroller.js`; bù phần lệch sau khi đóng bàn phím: `src/ui/viewport-shift.js`); bấm lại tab đang mở để về đầu; máy tính: ở đầu trang, tab Lọc chia 2 cột. Giá trong mọi tab là giá đóng cửa phiên gần nhất, không phải trực tiếp.

### Tab Lọc

- Nhập mật khẩu → tải và giải mã gói; banner "dữ liệu cũ" (biết ngày lễ).
- "Nhật ký tín hiệu" (mục gập): mã lọt từng bộ theo phiên; trung bình sau 5/10/20 phiên so với nhóm đối chứng và VN-Index, giá đã điều chỉnh, chưa trừ phí thuế. Dưới 40/80/160 phiên đo được (theo mốc 5/10/20) thì ghi "còn quá ít để kết luận" (`src/dash/journal.js`). Thống kê chọn "Mọi lượt" hoặc "Chỉ mới lọt" (mỗi đợt lọt liên tục tính một lượt), kèm % lượt và số phiên hơn nhóm chung. Kết quả từng phiên được lưu vào nhật ký khi đủ số phiên, nên phiên cũ hơn gói giá (khoảng 1 năm) vẫn đo được. `journal.bin` tải khi mở mục này hoặc khi đang mở một bộ mẫu.
- Nhãn "Mới lọt" ở mã đang lọt bộ mẫu đang mở mà phiên ghi liền trước chưa lọt; dòng ghi chú đếm số mã. Chỉ có khi bộ mẫu chưa sửa điều kiện và đọc được nhật ký.
- "Lọc theo điểm" (`src/dash/score-filter.js`): mỗi điểm định giá/chất lượng/kỹ thuật chọn từ 6, từ 7,5, không có tiêu chí yếu, hoặc đạt mọi tiêu chí. Số tiêu chí khác nhau theo ngành nên không lọc theo "8/8" cố định; mã chấm được dưới 75% số tiêu chí thì không lọt.
- Lọc theo sàn, GTGD tối thiểu, ngành (tối đa 30); "+ Thêm điều kiện" mở cây thư mục (Kỹ thuật / Chỉ số cơ bản, có nhóm con / Thị trường, `addTree` ở `src/ui/view.js`); điều kiện đang có cũng gập được theo nhóm, điều kiện đang lỗi thì luôn hiện.
- "Mã chỉ trượt 1 điều kiện" (`src/screener/near.js`, `src/ui/near-ui.js`): bỏ điều kiện nào thì thêm những mã nào, kèm giá trị hiện tại; tự mở khi kết quả là 0 mã, nhớ lựa chọn đóng/mở trong lần xem. Chỉ để hiểu vì sao ít mã, không phải gợi ý nới ngưỡng.
- Vốn chủ âm thì ROE, nợ/vốn chủ, nợ vay/vốn chủ, nợ vay ròng/vốn chủ coi là không đạt; P/E, P/B, P/E cốt lõi, EV/EBITDA từ 0 trở xuống không tính là "rẻ" (`POSITIVE_ONLY`, `OVER_EQUITY` trong `src/screener/evaluate.js`).
- Nút "Tất cả bộ mẫu" / "Thu gọn" dưới hàng bộ mẫu: xem hết một lượt; chọn xong tự gom lại. Màn hình rộng không có nút này.
- Bảng kết quả: thứ tự cột Mã, Giá, % ngày, RS, rồi giá trị từng điều kiện, điểm, RSI, % so MA, GTGD, Ngành, Sàn; cột Mã cố định khi kéo ngang, ghi chú dòng (PEG, khối ngoại…).
- Bộ lọc đã lưu: chưa lưu / Cập nhật / Lưu mới / Hoàn tác; sửa được cả bộ mẫu (có dấu •, "Khôi phục bản gốc"); điều kiện hỏng chỉ bỏ riêng nó; xoá nhanh (tất cả / đang tắt / theo nhóm).
- Nút ± đổi dấu cho ô % (bàn phím iPhone không có dấu trừ); ô tiền hiểu kiểu vi-VN "1.500".
- Tra mã (ô "Mã cần soi", nút "Soi theo bộ lọc" ở tab Lọc; gõ mã hoặc tên công ty, nhiều kết quả thì hiện danh sách để chọn): xem mã đạt hay trượt từng điều kiện và mở chi tiết bất kỳ mã đã quét (chỉ số cơ bản, sở hữu, cổ tức theo năm, khối ngoại 5/20/60 phiên).
- Dòng VN-Index ghi đang dưới/trên MA20, MA50, MA200 (đường chưa đủ phiên thì bỏ). Màu chỉ theo MA50 và MA200: trên cả hai xanh, dưới cả hai đỏ, còn lại vàng (`renderMarket` ở `src/ui/view.js`).
- Bảng khối ngoại theo sàn/ngành dưới dải VN-Index, chọn n phiên.
- Nhận xét theo luật từng mã (`src/screener/comment.js`): đóng cửa giá trần/sàn, kéo căng, quá mua, thanh khoản thấp, nến râu trên dài (áp lực bán).
- Điện thoại: khối điều kiện luôn gập khi mở trang và khi chọn bộ lọc mẫu, bấm vào mới mở; khối công cụ gập và nhớ trạng thái. Màn rộng (từ 1000px): khối điều kiện mở sẵn và nhớ trạng thái, chọn bộ mẫu không gập. Mỗi điều kiện là một dòng chữ, bấm "Sửa" mới hiện ô nhập.
- Đồng bộ danh sách bộ lọc qua Gist bí mật (PAT chỉ quyền Gist; `docs/van-hanh.md` mục 11).
- Chế độ sáng/tối theo máy; `aria-modal` cho chi tiết mã.
- Mỗi nút bộ mẫu có số mã khớp (`src/ui/preset-counts.js`, đếm lúc máy rảnh); bộ cần nến tuần/tháng chỉ có số khi đã tải nến đó.
- Nút nổi "Xem N mã" đưa tới kết quả (`src/ui/jump.js`) kèm nút "↑ Bộ lọc" ở đầu bảng kết quả để quay lên đầu trên điện thoại; khi nhảy sang Tab Lọc từ tab khác (ví dụ "Lọc trong ngành này" hoặc "Đồng bộ sang máy khác"), hiện nút "‹ <Trang trước>" ở đầu tab để quay lại đúng chỗ cũ; bấm cả dòng để mở chi tiết; "Chép danh sách mã".
- Bảng chi tiết: nút mã trước/sau theo thứ tự đang xếp (`src/dash/trail.js`); phần đầu bảng (tên mã, chuyển mã, hai nút) ghim lại khi lướt.

### Tab Mã (`src/dash/ticker.js`, `src/ui/dash-ticker.js`)
- Tra theo mã hoặc tên công ty, không cần gõ dấu (`searchTickers`): khớp đúng mã, hoặc từ 4 ký tự mà chỉ ra một công ty thì mở luôn; còn lại hiện tối đa 6 mã để chọn.
- Hàng "Đi nhanh tới mục" nhảy thẳng tới thẻ cần xem và hiện nút ngữ cảnh "‹ Mục lục" tại mục vừa nhảy tới để quay lại đầu trang. Thẻ "Mã cùng ngành" (gập) liệt kê tối đa 8 mã, có nút "Lọc trong ngành này".
- Mã trước/sau theo danh sách vừa mở (kết quả lọc, theo dõi, danh mục, ngành, nhật ký); hàng "Vừa xem" tối đa 9 mã, chỉ lưu trên máy, xoá được.
- Ô tra mã, "Vừa xem", tên mã đang xem và nút chuyển mã ghim ở đầu khi lướt (màn hình thấp dưới 480 px thì không ghim). Mở mã nào cũng bắt đầu từ đầu trang; nút Quay lại về đúng chỗ đang đọc.
- Nút "‹ Theo dõi / Lọc / Danh mục / Ngành / <mã trước>" trong phần ghim: về nơi đã mở mã, danh sách giữ chỗ cuộn cũ; còn nguyên khi chuyển mã trước/sau và tải lại trang. Mở trang thẳng bằng địa chỉ thì không có nút.
- Ô Nhận xét: ba điểm 0–10 riêng (định giá, chất lượng, kỹ thuật) kèm lý do, chấm theo quy tắc cố định ở `src/dash/score.js`, không dùng AI. Có dưới 3 tiêu chí hoặc dưới một nửa thì không chấm. Ngưỡng là quy ước, chưa kiểm bằng lịch sử, không phải khuyến nghị. Mỗi điểm kèm số tiêu chí đạt / trung bình / yếu.
- Điểm chất lượng của công ty có 8 tiêu chí. ROE và ROIC là một tiêu chí (trung bình hai phần; ROE đạt mà ROIC dưới 12% và nợ/vốn từ 1 thì ghi "ROE cao một phần nhờ vay nợ"). Dòng tiền kinh doanh/lợi nhuận xét cả 4 quý gần nhất và 3–5 năm cộng dồn. FCF cộng dồn 3–5 năm so với lợi nhuận, mốc 0,3.
- Trần điểm: giá cao hơn MA20 từ 15% thì kỹ thuật tối đa 6; khớp dưới 1 tỉ/phiên tối đa 4, từ 1 đến 5 tỉ tối đa 6; ROE dưới 8% thì P/B thấp không tính là rẻ; lãi cốt lõi dưới 50% thì chất lượng tối đa 5. Có P/E trên lợi nhuận bình quân nhiều năm để cảnh báo mã đang ở đỉnh lợi nhuận.
- Lãi 12 tháng từ gấp đôi bình quân 5 năm: P/E, PEG chấm theo lãi bình quân. Lãi phần lớn ngoài kinh doanh chính nhưng 5 năm đều có lãi, năm thấp nhất từ 60% bình quân và chưa ở đỉnh: chấm theo lãi thật, bỏ mức trần 5 điểm chất lượng (suy đoán là lãi lặp lại, TCBS không tách lãi công ty liên kết).
- Cờ rủi ro (`src/dash/flags.js`): Dòng tiền âm, Lãi ở đỉnh, Vừa gọi thêm vốn (vốn mới 4 quý từ 10% vốn chủ, ước tính bằng `newCap` ở `src/shared/fund.js`), Ít lãi cốt lõi, Phải thu tăng nhanh (số ngày phải thu quý mới nhất từ 90 ngày và tăng ≥ 30% so với bình quân 4 quý trước, doanh nghiệp thường), và riêng ngân hàng: Nợ xấu cao (≥ 3%), Bao phủ nợ xấu thấp (< 60%). Kết quả lọc và Danh mục hiện tối đa 2 cờ, tab Mã hiện đủ kèm giải thích. Không cộng điểm, không lọc theo cờ, không gửi Telegram; thiếu dữ liệu thì không có cờ.
- Bảng "Nhận định nhanh" trên đầu trang Tab Mã (mở bằng nút `Nhận định`; `quickAssessment` + `aiBriefText` ở `src/dash/ticker.js`): hiện dải chip 3 điểm riêng + RRG, bối cảnh VN-Index/ngành và 4 lăng kính đọc sâu trên máy (Lợi thế & Chất lượng kinh doanh, Biên an toàn & Định giá, Phản biện ngược kèm phát hiện mâu thuẫn tự động, Câu hỏi tự kiểm đo ni đóng giày theo mã), kèm nút duy nhất "Chép hồ sơ cho AI" xuất đủ bối cảnh thị trường/ngành/sở hữu/cổ tức/4 quý, phân tích biểu đồ kỹ thuật và khung phản biện 4 mục để dán sang ChatGPT/Gemini (không gọi API trực tiếp, không khuyến nghị mua/bán).
- Thẻ Giá nâng cao & **Nhận định biểu đồ** (`src/dash/chart-analysis.js`, `src/ui/charts.js`, `src/ui/chart-card.js`): mặc định biểu đồ nến 120 phiên ngày (`MA20·50·200`, co giãn tối đa 250 phiên) / full Tuần & Tháng từ IPO cho cổ phiếu và từ năm 2000 cho VN-Index, chuyển nhanh `Ngày/Tuần/Tháng`, `Nến/Rỗng/HA/Đường` (nến Rỗng tách râu trên/dưới không xuyên thân), tự lưu cài đặt nến/MA/Mốc & Kênh/khung phụ vào máy (`bo-loc:chart-prefs:v1`), bật/tắt `Mốc & Kênh` (nhãn giá S&R nền mờ chống đè nến, tự tính lại theo vùng zoom/kéo), nút `Soi nến` + nhấn giữ 0,25s rê mượt vạch đứng kèm vạch gióng ngang/hộp giá trục Y & `% thay đổi phiên`, dải nút zoom nhanh (`3T/6T/1N/Tất cả`), tô màu VSA cột khối lượng + MA20 KL, bật khung phụ `MACD`/`RSI` (phân kỳ/hội tụ màu xanh dương/hồng tím nổi bật, bắt nhạy trên cả 3 khung) hoặc `Dòng tiền` (`CMF 20` + `OBV` + dấu kim cương xanh chàm nhận diện Pocket Pivot/Breakout KL/Rũ bỏ rút chân), và mở sẵn khối nhận định biểu đồ khách quan (không giá mục tiêu).
- Mục "Lịch sử lọt bộ lọc (30 phiên gần nhất)" trong thẻ Nhận xét Tab Mã (`tickerJournalHistory` ở `src/dash/journal.js`) và nhận xét động mở rộng (xu hướng biên gộp mở rộng/thu hẹp, bóc tách nguồn gốc ROE theo đòn bẩy/biên ròng/vòng quay tài sản).
- Giá, % 5/20/60 phiên và "Hơn/Kém VN-Index" bao nhiêu điểm % trong cùng khoảng (tính trên đúng các ngày của mã).
- Biểu đồ 250 phiên + MA20/50/200 + khối lượng, chạm hoặc rê để xem từng phiên. Gói chỉ có 250 nến nên MA200 chỉ vẽ được khoảng 51 phiên cuối.
- Ngân hàng có thẻ riêng: nợ xấu, bao phủ nợ xấu, NIM, CIR, LDR, tăng trưởng tín dụng, dự phòng/lợi nhuận trước dự phòng, tỷ lệ xoá nợ, so với trung vị ngành; biểu đồ 8 quý đổi bằng nút. TCBS không cung cấp CASA, CAR; vốn chủ/tổng tài sản không phải CAR.
- Tăng trưởng LNST/doanh thu/EPS và mức ROE 8 quý; P/E, P/B, EV/EBITDA, PEG, ROE so với trung vị ngành, tính cả mã đang xem nên mọi mã cùng ngành thấy một số (cần ≥ 4 mã có số; bỏ hệ số không dương); khối ngoại cộng dồn; cơ bản, sở hữu, cổ tức, nhận xét.
- Doanh nghiệp thường có biểu đồ 8 quý: biên gộp, biên ròng, số ngày tồn kho, số ngày phải thu (hai mục sau ẩn với bất động sản, chứng khoán, bảo hiểm) và nợ vay ròng/vốn chủ = (nợ vay − tiền − đầu tư ngắn hạn) / vốn chủ.

### Tab Theo dõi (`src/dash/watch.js`, `src/ui/dash-watch.js`)
- Giá, % ngày, sparkline 30 phiên; mở ra thấy % 5/20 phiên, RSI, so MA20/MA50, khối ngoại 5 phiên, ghi chú.
- Bấm chữ mã: mở trang phân tích. Bấm phần còn lại của dòng: mở/đóng chi tiết.
- Nhãn "Lọt N bộ lọc" và tên các bộ đang lọt (bộ mẫu đang hiện + bộ tự lưu); bộ cần nến tuần/tháng mà chưa tải thì ghi "Chưa xét".
- Vuốt một dòng sang trái để hiện "Xóa"; chỉ hỏi lại khi mã có ghi chú hoặc mức báo. Dùng chuột thì "Bỏ theo dõi" vẫn nằm trong chi tiết dòng.
- Mức báo trên/dưới so với giá đóng cửa; mã chạm mức lên đầu. Chỉ báo trong trang.
- Dòng "Còn 3,2% lên 50.000" cho biết giá còn cách mức báo gần nhất bao xa.
- Xếp theo mã, % ngày, % 20 phiên, RSI hoặc "Gần mức" (gần mức báo nhất lên trước); mỗi dòng hiện đúng số đang xếp, bấm lại thì đảo chiều.

### Tab Danh mục (`src/dash/portfolio.js`, `src/ui/dash-portfolio.js`)
- Đã có mã thì form thêm ẩn, mở bằng "Thêm cổ phiếu" hoặc "Mua thêm", đóng khi lưu hoặc "Huỷ". "Phí và sao lưu" (tự mở khi phí nhập sai) và "Cách tính và lưu ý" gập sẵn.
- Ô số tiền, giá, số lượng tự thêm dấu chấm khi gõ (1000 → 1.000); mức báo giá ở Theo dõi cũng vậy. Ô % không đổi.
- Mở mã → "Cổ tức" (`applyDividend`): tiền mặt (đồng/cp, trừ thuế mặc định 5%) làm giảm giá vốn, cổ phiếu (%) làm tăng số lượng và giảm giá vốn; chỉ tính cp mua trước ngày không hưởng quyền, cp lẻ bỏ. Có thể chỉnh luôn cắt lỗ, chốt lời, mức báo. Xem trước rồi mới lưu, có xác nhận khi trùng ngày hoặc số tiền quá nhỏ, "Hoàn tác" tới khi tải lại trang. Lịch sử giữ 40 lần (`divs`).
- "Có cổ tức chưa ghi" (`pendingDividends`): đợt trong danh sách TCBS đã qua ngày không hưởng quyền, bạn có cổ phiếu mua trước ngày đó mà chưa ghi thì hiện ô nhắc. "Điền vào ô" chỉ điền sẵn form, bạn xem rồi mới lưu; "Bỏ qua" thì không nhắc lại đợt đó; nhiều đợt thì có "Bỏ qua cả N đợt". Không giới hạn đợt cũ bao lâu. Không tự ghi. TCBS thiếu đợt nào thì không nhắc được đợt đó.
- Mở mã → "Các lần mua": xoá từng dòng nhập sai; khối lượng, giá vốn, ngày mua đầu tính lại, lệnh đã bán giữ nguyên. Không xoá được nếu số còn lại ≤ 0. Có lần bán xen giữa, hoặc danh sách đã bị cắt ở 50 dòng, thì giá vốn là ước tính. "Xoá cả mã" xoá toàn bộ vị thế.
- "Lãi/lỗ tạm tính" = SL × giá − SL × vốn × (1 + phí mua), cùng cách tính với TCBS. "Bán hết lúc này" trừ thêm phí và thuế bán. Mặc định mua 0,03%, bán 0,13% (gồm thuế 0,1%), sửa được từng chiều; mức đã lưu từ trước giữ nguyên tới khi đổi. % trong phiên so với giá trị hôm trước cộng vốn mua trong phiên.
- Nhãn "Hàng về" cho cổ phiếu vừa mua: bán được từ 13:00 ngày T+2, chỉ đếm ngày giao dịch (`pendingLots`). Ngày chưa có trong dữ liệu giá thì đoán theo thứ Hai đến thứ Sáu, chưa trừ ngày nghỉ lễ.
- "Bán hết trong N phiên": giá trị đang giữ / (20% giá trị khớp trung bình 20 phiên), làm tròn lên; quá 1 phiên thì có nhãn cảnh báo. 20% là quy ước.
- "Mua bao nhiêu thì vừa mức lỗ chịu được?" (`positionSize`): từ tổng vốn, % chịu lỗ (tối đa 10%), giá mua, giá cắt lỗ → số cp tròn lô 100, tiền cần, lỗ, tỉ trọng, đã gồm phí thuế. Phép tính, không phải khuyến nghị; không lưu số đã nhập.
- Dưới kết quả tính có dòng "Nếu kẹt sàn 3 phiên…" (`floorLoss`): lỗ ước tính theo biên độ HOSE 7%, HNX 10%, UPCoM 15%; không biết sàn thì tính 7% và ghi rõ.
- Tỉ trọng theo mã/ngành, nhãn "Tập trung" khi một mã > 30% hoặc một ngành > 50%; tổng lãi/lỗ nếu mọi cắt lỗ bị chạm (báo rõ số lô chưa đặt).
- Mỗi mã một dòng: "Mua thêm" tính giá vốn bình quân theo số lượng, "Các lần mua" giữ lịch sử. Lô cùng mã lưu từ bản cũ tự gộp khi đọc; cắt lỗ/chốt lời khác nhau thì lấy của lô mới nhất.
- Nhắc sao lưu (`src/dash/backup.js`): có từ 3 mục mà chưa xuất file lần nào, hoặc quá 30 ngày; "Để sau" thì im 14 ngày; đang bật đồng bộ thì không nhắc.
- Bán hết/một phần, thống kê lệnh đã bán theo tất cả, năm nay hoặc 90 ngày (tỉ lệ thắng, lãi/lỗ trung bình, kỳ vọng). Dưới 30 lệnh thì ghi mẫu còn nhỏ.
- Xuất/nhập file sao lưu (gồm cả Theo dõi). Dữ liệu nằm trên máy (`src/ui/personal.js`), muốn thì bật đồng bộ có mã hoá (`src/ui/personal-sync.js`, `docs/van-hanh.md` mục 11); mục bị hỏng được cất riêng ở `bo-loc:personal:bad…` và có nút tải về.

### Tab Ngành (`src/dash/sector.js`, `src/ui/dash-sector.js`)
- Hàng "Đi nhanh tới mục" trên đầu tab (`Thị trường`, `VN-Index`, `Khối ngoại`, `Sức mạnh`, `RRG`, `Danh sách`), bấm nhảy thẳng tới mục và hiện nút ngữ cảnh "‹ Lên đầu" để quay lại đầu trang. Thứ tự phần đầu: Thị trường chung → Biểu đồ VN-Index → Khối ngoại theo mã.
- Lời giải thích dài nằm trong "Cách đọc" ở từng thẻ (`howTo`), giữ trạng thái mở khi vẽ lại; số mã được tính và lưu ý quan trọng vẫn hiện.
- Thẻ "Thị trường chung" (`src/dash/market.js`): P/E gộp HOSE + HNX (tổng vốn hoá / tổng lợi nhuận, không tính UPCOM), P/E trung vị và biểu đồ Lịch sử P/E thị trường (đã bỏ mục % số mã trên đường trung bình 31/12/2026).
- Mỗi ngành: % 1/5/20/60 phiên, chọn cách tính "Mã điển hình" (trung vị) hoặc "Theo vốn hoá"; chênh VN-Index, % mã trên MA50, GTGD 5 phiên / 20 phiên, khối ngoại. Tiêu đề thẻ Sức mạnh so VN-Index, Biểu đồ RRG ngành, RRG Tab Mã và bảng Khối ngoại sàn/ngành đều ghi rõ ngày phiên.
- Nhóm theo chênh VN-Index ở khung đang chọn và khung dài hơn (1→5, 5→20, 20→60, 60→120 phiên): Dẫn dắt (hơn cả hai), Đang lên (chỉ hơn khung ngắn), Hạ nhiệt (chỉ hơn khung dài), Tụt lại (thua cả hai). Dưới 3 mã thì không xếp. Tính trên ~400 mã đang quét.
- % tính từ cùng một ngày theo lịch VN-Index; mã không có giá phiên này không tính vào số của ngành và được báo số lượng.

## 6. Telegram (`scanner/telegram.mjs`)

Chỉ báo sự cố vận hành: hỏng hoặc sắp hết hạn đăng nhập TCBS, thiếu secret, đổi mật khẩu gói, quét lỗi hoặc chưa đủ dữ liệu, chưa ghi được nhật ký. Danh sách: `docs/van-hanh.md` mục 2. Mọi thứ ổn thì không có tin nào.

## 7. Đã bỏ / hoãn

Đã bỏ: tin kết quả bộ lọc và cấu hình Telegram (`config/telegram.json`), backtest, tab "Hiệu quả", hệ thống theo dõi tín hiệu cũ (khác nhật ký `journal.bin` ở mục 1; `hist.bin`, `signals.bin`, `stats.bin` bị bỏ qua nếu còn), icon Telegram, `bp`.
Hoãn: 3c thử bộ lọc trên trình duyệt.
