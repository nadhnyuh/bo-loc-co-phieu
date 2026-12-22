# FEATURES — danh sách tính năng

Ngắn gọn: tính năng gì, tính thế nào, nằm ở đâu. Chi tiết và lý do ở `docs/tien-do.md`. Quy tắc sửa ở `HANDOVER.md`.
Cập nhật khi thêm/đổi tính năng. Cập nhật lần cuối: 22/12/2026.

## 1. Dữ liệu (máy quét, `scanner/`)

| Dữ liệu | Khi nào | Ghi chú |
|---|---|---|
| Nến Ngày/Tuần/Tháng, 750 phiên (3 × 250) | 15:47 thứ 2–6, bù 19:07 | ~400 mã HOSE/HNX/UPCOM |
| Chỉ số cơ bản, ~24 quý tỷ số + KQKD, cổ đông lớn, cổ tức 40 dòng, tên/ngành | thứ 7 9:23, bù chủ nhật | chỉ số mới chỉ có sau lượt `fund` kế tiếp |
| Khối ngoại từng mã (`fgn`, tối đa 60 phiên) và theo sàn/ngành | lượt ngày | ước tính = KL ròng × giá đóng cửa |
| Gói dữ liệu | mỗi lượt | `*.bin` AES-GCM (PBKDF2 600k) trên nhánh `data`; mật khẩu sai → dừng, không ghi đè |
| Nhật ký tín hiệu | mỗi phiên đã đóng | `journal.bin` (mã hoá): mã lọt từng bộ mẫu và bộ Telegram, nhóm đối chứng, giá đóng cửa. Chỉ ghi, chưa có chỗ xem (`journal.mjs`) |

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

Đã gỡ: `bp` (% mua chủ động, không khớp app TCBS). Bộ lọc cũ có `bp` vẫn nạp được, điều kiện đó bị bỏ.

## 3. Chỉ số cơ bản (`type: 'fund'`, `FUND_METRICS`; nhãn ở `FUND_INFO` trong `src/ui/view.js`; tính ở `src/shared/fund.js`)

| Nhóm | Chỉ số (metric) |
|---|---|
| Định giá | pe, pb, evEbitda, capBn (tỉ), peg |
| Hiệu quả | roe, roa, grossMargin, netMargin |
| Tăng trưởng | growth5y, epsGrowth; epsQ/profitQ/revenueQ (cùng kỳ, n quý liên tiếp, n 1–8); roeQ/gmQ/nmQ (n quý); epsCagr/profitCagr/revenueCagr (kép n năm, n 1–5) |
| Chất lượng lợi nhuận | coreProfit, coreShare, corePe, profitYears |
| Sức khoẻ tài chính | de, debtEq, ebitInt |
| Dòng tiền | cfo, fcf (4 quý, tỉ), cfoProfit |
| Cổ tức | divYield, cashDivYears, stockDivYears (stockDiv3y ẩn, vẫn tính cho bộ lọc cũ) |
| Sở hữu | stateOwn (ước tính theo tên cổ đông lớn, `src/shared/state-own.js`) |
| Ngân hàng | npl, coverage, nim, cir, ldr, loanGrowth |

Công thức đáng nhớ:
- **PEG** = P/E ÷ `cagr.eps[2]` (tăng trưởng kép EPS 3 năm), chỉ tính khi cả hai > 0. Khác "TT EPS %" (EPS quý mới nhất so cùng kỳ).
- **Tỷ suất cổ tức** = tổng cổ tức tiền mặt 365 ngày gần nhất ÷ giá đóng cửa (bỏ dòng trước ngày niêm yết).
- **LN cốt lõi** (phi ngân hàng) = tổng 4 quý (LN từ HĐKD − |chi phí lãi vay|); `coreShare` = core / LN trước thuế × 100; `corePe` = P/E × LN trước thuế / core.
- **profitYears**: LNST công ty mẹ mỗi cửa sổ 4 quý trong n năm đều ≥ ngưỡng (mặc định 0).
- **Quý liên tiếp**: đạt khi cả n quý gần nhất trong [min, max]; cột kết quả hiện giá trị thấp nhất.
- **cashDivYears/stockDivYears**: mọi năm Y−1…Y−n trong [min, max]; năm không chia tính 0; năm hiện tại không tính.
- Thiếu số liệu → "thiếu dữ liệu", không tính là đạt.

## 4. Bộ lọc mẫu (`PRESETS`, không sửa nếu chưa được duyệt)

minervini (Xu hướng mạnh), cross50 (Vừa cắt MA50), rsiOversold (RSI quá bán trên MA200), breakoutT (Breakout T+), pullbackT (Pullback T+), quality (Tăng trưởng chất lượng), breakoutTA (Breakout T+ A+), bankQuality (Ngân hàng chất lượng), cashDividend (Cổ tức tiền mặt bền), profitAccel (Lợi nhuận tăng tốc), garp (Tăng trưởng giá hợp lý), foreignBuy (Khối ngoại gom), tightBase (Nền chặt gần đỉnh). Bốn bộ cuối chưa kiểm chứng bằng dữ liệu quá khứ, ghi rõ trong mục «Cách dùng và điểm yếu» khi mở bộ. Bộ có sẵn đổi tên được (tên nằm ở `label`, `name` gốc giữ nguyên) và khôi phục được. Telegram mặc định: breakoutT, quality.

## 5. Giao diện (`index.html`, `styles.css`, `src/ui/`)

Năm tab: Lọc, Mã, Theo dõi, Danh mục, Ngành. Điện thoại: thanh tab ở đáy; máy tính: ở đầu trang, tab Lọc chia 2 cột. Giá trong mọi tab là giá đóng cửa phiên gần nhất, không phải trực tiếp.

### Tab Lọc

- Nhập mật khẩu → tải và giải mã gói; banner "dữ liệu cũ" (biết ngày lễ).
- Lọc theo sàn, GTGD tối thiểu, ngành (tối đa 30); thêm điều kiện chia nhóm Kỹ thuật / Cơ bản / Thị trường.
- Bảng kết quả: cột giá trị từng điều kiện, cột Mã cố định khi kéo ngang, ghi chú dòng (PEG, khối ngoại…).
- Bộ lọc đã lưu: chưa lưu / Cập nhật / Lưu mới / Hoàn tác; sửa được cả bộ mẫu (có dấu •, "Khôi phục bản gốc"); điều kiện hỏng chỉ bỏ riêng nó; xoá nhanh (tất cả / đang tắt / theo nhóm).
- Nút ± đổi dấu cho ô % (bàn phím iPhone không có dấu trừ); ô tiền hiểu kiểu vi-VN "1.500".
- Tra mã: mở chi tiết bất kỳ mã đã quét (chỉ số cơ bản, sở hữu, cổ tức theo năm, khối ngoại 5/20/60 phiên).
- Bảng khối ngoại theo sàn/ngành dưới dải VN-Index, chọn n phiên.
- Nhận xét theo luật từng mã (`src/screener/comment.js`): kéo căng, quá mua, thanh khoản thấp, cắt lỗ tham khảo.
- Điện thoại: khối điều kiện và khối công cụ gập lại (nhớ trạng thái), mỗi điều kiện là một dòng chữ, bấm "Sửa" mới hiện ô nhập.
- Đồng bộ danh sách bộ lọc qua Gist bí mật (PAT chỉ quyền Gist; `docs/van-hanh.md` mục 11).
- Chế độ sáng/tối theo máy; `aria-modal` cho chi tiết mã.

### Tab Mã (`src/dash/ticker.js`, `src/ui/dash-ticker.js`)
- Giá, % 5/20/60 phiên và chênh so với VN-Index (điểm %, tính trên đúng các ngày của mã).
- Biểu đồ 250 phiên + MA20/50/200 + khối lượng, chạm hoặc rê để xem từng phiên. Gói chỉ có 250 nến nên MA200 chỉ vẽ được khoảng 51 phiên cuối.
- Ngân hàng có thẻ riêng: nợ xấu, bao phủ nợ xấu, NIM, CIR, LDR, tăng trưởng tín dụng, so với trung vị ngành. TCBS không cung cấp CASA, CAR; vốn chủ/tổng tài sản không phải CAR.
- Tăng trưởng LNST/doanh thu/EPS và mức ROE 8 quý; P/E, P/B, EV/EBITDA, PEG, ROE so với trung vị các mã khác cùng ngành (cần ≥ 3 mã có số; bỏ hệ số không dương); khối ngoại cộng dồn; cơ bản, sở hữu, cổ tức, nhận xét.

### Tab Theo dõi (`src/dash/watch.js`, `src/ui/dash-watch.js`)
- Giá, % ngày, sparkline 30 phiên; mở ra thấy % 5/20 phiên, RSI, so MA20/MA50, khối ngoại 5 phiên, ghi chú.
- Mức báo trên/dưới so với giá đóng cửa; mã chạm mức lên đầu. Chỉ báo trong trang.
- Xếp theo mã, % ngày, % 20 phiên hoặc RSI; mỗi dòng hiện đúng số đang xếp, bấm lại thì đảo chiều.

### Tab Danh mục (`src/dash/portfolio.js`, `src/ui/dash-portfolio.js`)
- Lãi/lỗ = SL × giá × (1 − phí) − SL × vốn × (1 + phí), phí mặc định 0,5% mỗi chiều, sửa được. % trong phiên so với giá trị hôm trước cộng vốn mua trong phiên.
- Tỉ trọng theo mã/ngành, nhãn "Tập trung" khi một mã > 30% hoặc một ngành > 50%; tổng lãi/lỗ nếu mọi cắt lỗ bị chạm (báo rõ số lô chưa đặt).
- Mỗi mã một dòng: "Mua thêm" tính giá vốn bình quân theo số lượng, "Các lần mua" giữ lịch sử. Lô cùng mã lưu từ bản cũ tự gộp khi đọc; cắt lỗ/chốt lời khác nhau thì lấy của lô mới nhất.
- Bán hết/một phần, thống kê lệnh đã bán (tỉ lệ thắng, lãi/lỗ trung bình, kỳ vọng). Dưới 30 lệnh thì ghi mẫu còn nhỏ.
- Xuất/nhập file sao lưu (gồm cả Theo dõi). Dữ liệu nằm trên máy (`src/ui/personal.js`), muốn thì bật đồng bộ có mã hoá (`src/ui/personal-sync.js`, `docs/van-hanh.md` mục 11); mục bị hỏng được cất riêng ở `bo-loc:personal:bad…` và có nút tải về.

### Tab Ngành (`src/dash/sector.js`, `src/ui/dash-sector.js`)
- Mỗi ngành: % 1/5/20/60 phiên, chọn cách tính "Mã điển hình" (trung vị) hoặc "Theo vốn hoá"; chênh VN-Index, % mã trên MA50, GTGD 5 phiên / 20 phiên, khối ngoại.
- Nhóm theo chênh VN-Index ở khung đang chọn và khung dài hơn (1→5, 5→20, 20→60, 60→120 phiên): Dẫn dắt (hơn cả hai), Đang lên (chỉ hơn khung ngắn), Suy yếu (chỉ hơn khung dài), Tụt lại (thua cả hai). Dưới 3 mã thì không xếp. Tính trên ~400 mã đang quét.
- % tính từ cùng một ngày theo lịch VN-Index; mã không có giá phiên này không tính vào số của ngành và được báo số lượng.

## 6. Telegram (`scanner/telegram.mjs`)

Tin sau lượt quét: bảng mã của bộ lọc Telegram, 3 mã đầu × 2 dòng nhận xét, ≤ 4.000 ký tự. Báo lỗi gia hạn mã TCBS, mật khẩu gói sai.

## 7. Đã bỏ / hoãn

Đã bỏ: backtest, tab "Hiệu quả", hệ thống theo dõi tín hiệu cũ (khác nhật ký `journal.bin` ở mục 1; `hist.bin`, `signals.bin`, `stats.bin` bị bỏ qua nếu còn), icon Telegram, `bp`.
Hoãn: 3c thử bộ lọc trên trình duyệt.
