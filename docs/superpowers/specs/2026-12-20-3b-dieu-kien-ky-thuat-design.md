# Bước 3b — Điều kiện kỹ thuật mới: thiết kế

Ngày: 20/12/2026 · Nhánh: `ky-thuat-3b` · Trạng thái: chờ chủ dự án duyệt

## 1. Mục đích

Người dùng (chủ dự án và một người bạn) lọc cổ phiếu trên trang Pages, rồi nhận kết quả qua Telegram. Bộ lọc kỹ thuật hiện tại còn cứng:
- MA chỉ có loại SMA.
- Hai đường MA phải cùng khung thời gian và chỉ so được trên/dưới.
- RSI cố định chu kỳ 14.
- RS chỉ là con số TCBS chấm sẵn (`avgrs`).

Bước 3b mở rộng các điều kiện này để lọc theo đúng cách người dùng đọc biểu đồ. Không đổi luồng quét và không gọi thêm API ngoài trường `bp` có sẵn trong snapshot.

## 2. Phạm vi đã chốt

1. **Loại MA:** SMA (mặc định), EMA, WMA, VWMA. Áp dụng cho Giá so với MA, MA so với MA, MA đang dốc lên và Giá cách MA (%). Trong MA so với MA, mỗi đường chọn loại riêng. Không làm HMA, DEMA hay TEMA.
2. **MA so với MA:** thêm chế độ khoảng % và cho trộn khung ngày/tuần/tháng giữa hai đường.
3. **RSI chu kỳ n** cho RSI trong khoảng và RSI vừa cắt lên mức. Mặc định 14.
4. **RS n phiên (phương án A):** hạng phần trăm 1–99 của % tăng giá n phiên, so với toàn bộ mã đang quét (~400 mã). Đây là điều kiện mới; điều kiện RS (TCBS avgrs) cũ vẫn giữ.
5. **Nền tích luỹ:** (đỉnh cao nhất − đáy thấp nhất) / đáy thấp nhất ≤ x%, trong n tuần **hoặc** n tháng.
6. **% mua chủ động trong ngày:** trường `bp` trong getMarketVolatility. Ý nghĩa trường này chưa được kiểm chứng (xem mục 7).

**Không làm:**
- HMA, DEMA, TEMA.
- Lịch sử `bp` cho backtest.
- Bộ lọc có sẵn mới.
- Thay đổi Telegram ngoài phần hiển thị tên điều kiện.

**Phản mục tiêu (dù chạy được vẫn coi là hỏng):**
- Bộ lọc đã lưu, kể cả trong Telegram và URL chia sẻ, đổi kết quả sau khi nâng cấp.
- EMA lệch rõ so với TCBS mà không báo.
- RS n cho số khác nhau giữa trang web và Telegram trong cùng một phiên.

## 3. Ràng buộc

- Nến D/W/M của bản quét hằng ngày có tối đa 250 nến mỗi khung (`MAX_BARS`). hist.bin có 750 nến ngày (`HIST_MAX`).
- Tương thích ngược: một trường mới bị thiếu thì hành xử y như bản cũ. Không cần migration dữ liệu.
- Thiếu dữ liệu thì không tính là đạt mà cũng không tính là trượt (`missing`), như hiện nay.
- Dữ liệu TCBS chỉ đưa vào DOM qua `textContent`, không in ra console hay log Actions.
- Repo công khai: không thêm bí mật.

## 4. Các phương án đã cân nhắc

### 4.1 Loại MA
- **(A, chọn)** Thêm trường `ma` vào các điều kiện đang có. Thiếu trường thì coi là `'sma'`. Ít mã nhất, bộ lọc cũ giữ nguyên, giao diện chỉ thêm một ô chọn.
- (B) Tạo kiểu điều kiện riêng cho từng loại, ví dụ `emaPrice`. Bị loại vì số kiểu điều kiện nhân lên 4 lần, preset và Telegram phải biết thêm nhiều kiểu.

### 4.2 RS n phiên
- **(A, chọn)** Tính hạng trong `screen()` lúc lọc, trên toàn bộ `dataset.stocks` (toàn bộ vũ trụ mã, không phải phạm vi sàn/ngành đang chọn). n do người dùng chọn tự do, không phải đổi gói dữ liệu.
- (B) Tính sẵn trong scanner rồi ghi vào gói dữ liệu. Bị loại vì chỉ dùng được vài giá trị n cố định và gói dữ liệu to thêm.

### 4.3 % mua chủ động trong backtest
- **(A, chọn)** Backtest bỏ qua điều kiện này và ghi chú rõ, giống cách đang xử lý RS khi thiếu lịch sử.
- (B) Lưu `bp` theo ngày vào hist.bin như `rs`. Để sau, vì phải đổi định dạng hist và chỉ có số liệu từ ngày bắt đầu lưu.

## 5. Thiết kế chi tiết

### 5.1 Hàm MA dùng chung (`src/indicators/indicators.js`)

Thêm `ema(values, n)`, `wma(values, n)` và `vwma(close, volume, n)`. Cả ba trả mảng song song với đầu vào; vị trí chưa đủ dữ liệu là `null`, giống `sma`. Thêm `maSeries(kind, series, n)` để chọn hàm theo loại.

- **EMA:** α = 2/(n+1). Khởi tạo bằng SMA của n nến đầu, nên phần tử đầu tiên có giá trị nằm ở chỉ số n−1.
- **WMA:** trọng số tuyến tính 1..n, nến mới nhất có trọng số n.
- **VWMA:** Σ(close·volume)/Σvolume trên n nến. Nếu tổng khối lượng bằng 0 thì trả `null`, tính là thiếu dữ liệu.
- Nến hỏng (giá trị không phải số hữu hạn) trong cửa sổ → `null` (với EMA: mọi giá trị sau đó thành `null`). *Quyết định của người viết:* `sma` hiện dùng tổng chạy và **không đổi** (giữ tương thích ngược); quy tắc `null` chỉ áp cho ba hàm mới. Trên thực tế giá trong gói đã được làm tròn nên nến hỏng hầu như không xuất hiện.
- Bộ nhớ đệm trong evaluate đổi khoá thành `${kind}:close:${n}`. Khoá của SMA giữ nguyên dạng cũ.

**Độ dài nến cần cho EMA.** Phải có 250 nến thì EMA mới hội tụ đủ, nên `barsNeeded` của EMA là **3n** (n nến khởi tạo và 2n nến hội tụ; phần sai lệch khởi tạo còn lại khoảng e⁻⁴ ≈ 2%).
- Trường hợp vượt 250 nến bị chặn bằng thông báo: "EMA {n} cần {3n} nến, tối đa 250 — dùng khung tuần hoặc giảm n".
- Hệ quả: EMA ngày dùng được tới EMA83. EMA200 ngày nên thay bằng khoảng EMA40 tuần. Người dùng cần biết giới hạn này (xem mục 8).
- SMA, WMA và VWMA cần đúng n nến.

### 5.2 Mô hình điều kiện (`src/screener/model.js`)

| Kiểu | Trường mới | Mặc định khi thiếu |
|---|---|---|
| `priceMa` | `ma` | `'sma'` |
| `maRising` | `ma` | `'sma'` |
| `priceMaDist` | `ma` | `'sma'` |
| `maMa` | `maA`, `maB`, `unitA`, `unitB`, `min`, `max`; `op` thêm `'range'` | `maA`/`maB` là `'sma'`; `unitA`/`unitB` lấy theo `unit`; `min`/`max` không dùng nếu op khác `'range'` |
| `rsiRange` | `period` | 14 |
| `rsiCrossUp` | `period` | 14 |
| `rsN` (mới) | `n`, `min` | — |
| `base` (mới) | `n`, `unit` (W/M), `maxPct` | — |
| `bp` (mới) | `min`, `max` (%) | — |

Quy tắc chi tiết:
- **`normalizeCondition`** điền các mặc định ở bảng trên. Khi lưu, giữ nguyên các trường người dùng đã có; không tự viết thêm trường vào bộ lọc cũ trừ khi người dùng sửa điều kiện đó.
- **`maMa` với op `'range'`:** điều kiện đạt khi `min ≤ (MA_A / MA_B − 1)·100 ≤ max`, so giá trị cuối của từng chuỗi theo khung riêng của nó. Với op `'>'` hoặc `'<'`, cách so như cũ nhưng mỗi đường dùng khung của mình.
- **`unitsNeeded`** gộp cả `unitA` và `unitB`.
- *Quyết định của người viết:* `unitA`/`unitB` ưu tiên hơn `unit`. Điều kiện `maMa` tạo hoặc sửa từ bản mới ghi `unitA`, `unitB` và vẫn ghi `unit = unitA`, để trang bản cũ còn đọc được.
- **`barsNeeded`:**
  - Với mỗi đường MA, số nến cần là `need(ma, n)`, bằng 3n nếu là EMA và n nếu là loại khác. `maMa` lấy giá trị lớn hơn của hai đường, mỗi đường tính theo khung riêng; kiểm tra 250 nến áp cho từng khung.
  - `maRising` cần `need(ma, n) + lookback`.
  - RSI cần `period + 1` (cộng thêm k nếu là RSI cắt lên).
  - `rsN` cần `n + 1`.
  - `base` cần n.
  - `bp` cần 0.
- **Kiểm tra hợp lệ (`validateCondition`):**
  - `ma` phải thuộc {sma, ema, wma, vwma}.
  - `period` là số nguyên từ 2 đến 50 (trên 50 thì RSI Wilder không đủ nến để hội tụ).
  - `rsN.n` là số nguyên ≥ 1; `rsN.min` từ 1 đến 99.
  - `base.n` là số nguyên ≥ 2; `base.maxPct` > 0.
  - `bp.min ≤ bp.max`, cả hai trong [0, 100].
- **`UNITS_BY_TYPE`:**
  - `rsN`: không có khung (luôn tính trên nến ngày).
  - `base`: W, M.
  - `bp`: không có khung.
- **`DEFAULTS`** (lựa chọn của người viết):
  - `rsN {n: 63, min: 80}` (63 phiên ≈ 3 tháng);
  - `base {n: 6, unit: 'W', maxPct: 15}`;
  - `bp {min: 55, max: 100}`.
- **PRESETS** giữ nguyên.

### 5.3 Đánh giá điều kiện (`src/screener/evaluate.js`)

**RSI:** `rsiOf(s, period)` có khoá đệm `rsi:${period}`.

**RS n.** Thêm `rankReturns(stocks, n)` trong module dùng chung mới `src/screener/rank.js`:
- Lợi suất của mỗi mã là `close[last]/close[last−n] − 1` trên nến ngày. Mã thiếu nến hoặc có nến hỏng thì không xếp hạng.
- Hạng của một mã = `round(1 + 98 · (số mã có lợi suất thấp hơn + 0,5 · số mã khác có lợi suất bằng) / (N − 1))`, kẹp trong khoảng 1..99. Nếu N = 1 thì hạng là null (thiếu dữ liệu).
- Trả về `Map<ticker, hạng>`.

Cách `screen()` dùng hàm này:
- Trước vòng lặp, `screen()` gom các giá trị n khác nhau của các điều kiện `rsN` đang bật. Với mỗi n, nếu mã chưa mang sẵn `stock.rsn?.[n]` thì tính trên toàn bộ `dataset.stocks`.
- Kết quả đặt vào `ctx.rsn` (n → Map). `evalCondition` đọc `stock.rsn?.[n]` trước, rồi đến `ctx.rsn`.
- Giá trị hiển thị ở cột cv là hạng.

**Nền tích luỹ:** `(max(high) − min(low)) / min(low) · 100` trên n nến cuối, tính cả nến hiện tại (nến tuần/tháng có thể chưa đóng, giống các điều kiện tuần/tháng khác). Điều kiện đạt khi giá trị ≤ `maxPct`; cv là giá trị đó.

**% mua chủ động:** `stock.bp · 100`. Nếu `bp` không phải số thì tính là thiếu dữ liệu.

**`buildRow` / `maCondOf`:** nhãn cột lấy từ hàm `maLabel(c)` (ví dụ `EMA20`, `WMA10 tuần`), và chuỗi tính `maPct` dùng đúng loại MA.

### 5.4 Dữ liệu `bp` (scanner)

- `scanner/tcbs.mjs` (hàm snapshot) thêm `bp: Number.isFinite(r.bp) ? r.bp : null`.
- `daily.mjs` đưa `bp` vào từng stock.
- `pack.js` (nhóm trường cạnh `avgrs`, `mc`) và loader đọc/ghi `bp`. Gói dữ liệu cũ không có `bp` thì giá trị là null, tức thiếu dữ liệu.
- Không thêm lời gọi API nào.

### 5.5 Backtest (`scanner/backtest.mjs`, sau này dùng lại cho 3c)

- **RS n:** trước khi quét từng mã, tính hạng theo từng ngày trên toàn bộ mã trong hist bằng `rankReturnsByDate(stocks, n)`, căn theo ngày, cùng công thức với mục 5.3. Hạng gắn vào `stock.rsn[n]` của chuỗi đã cắt tới phiên t, nên `screen()` dùng sẵn số này mà không xếp hạng lại trên một mã.
- **Điều kiện `bp`:** bỏ khỏi điều kiện backtest. Kết quả ghi chú: "Bỏ qua % mua chủ động (không có lịch sử)".
- **Điều kiện khung tuần/tháng** (có sẵn từ trước, nay thêm `base` và `maMa` trộn khung): hist chỉ có nến ngày nên hiện backtest âm thầm cho 0 tín hiệu. *Quyết định của người viết:* trong 3b, backtest phát hiện và ghi chú "Chưa backtest được điều kiện khung tuần/tháng" thay vì im lặng; việc dựng nến tuần/tháng từ nến ngày để backtest được thật chuyển sang 3c.
- **`rsN` thiếu hạng** ở một phiên → tính là thiếu dữ liệu (không ra tín hiệu), không gỡ điều kiện như `rs` cũ.
- **Cổng lọc nhanh `gateConds`:** chỉ áp cho `priceMa` có `ma` là sma (hoặc thiếu trường `ma`).
- **Hạn chế đã biết:** vũ trụ mã trong backtest là danh sách hiện tại (thiên lệch sống sót). Ghi chú này đi cùng kết quả.

### 5.6 Giao diện (`src/ui/view.js`)

Ô chọn loại MA `{key:'ma', sel: [['sma','SMA'],['ema','EMA'],['wma','WMA'],['vwma','VWMA']]}` thay cho nhãn chữ "MA" trước ô n.

```
Giá so với MA : [trên ▾] [SMA ▾] [20] [Ngày ▾]
MA so với MA  : [EMA ▾][20][Ngày ▾]  [khoảng % ▾]  [SMA ▾][10][Tuần ▾]  từ [0] % đến [5] %
RSI khoảng    : chu kỳ [14]  Từ [30] đến [70]
RS n phiên    : [63] phiên, hạng ≥ [80]
Nền tích luỹ  : [6] [Tuần ▾], biên độ ≤ [15] %
% mua chủ động: từ [55] % đến [100] %
```

- Phần mô tả bằng chữ và nhãn cột lấy từ `maLabel(c)`. Ví dụ: `EMA20 (ngày) > SMA10 (tuần)`, `RS 63 phiên ≥ 80`.
- Điều kiện RS cũ đổi nhãn thành "RS (TCBS) tối thiểu" để phân biệt với RS n.
- Danh sách điều kiện thêm "RS n phiên (hạng %)", "Nền tích luỹ" và "% mua chủ động trong ngày". Nhãn của mục cuối ghi nguồn: "(TCBS, lúc quét)".

### 5.7 Telegram

Không cần sửa logic, vì Telegram dùng chung `screen()` và `evalCondition`. Chỉ cần kiểm tra chỗ hiển thị tên điều kiện, nếu có, cũng đi qua `maLabel` và mô tả chung.

## 6. Kiểm thử

**Đơn vị (unit):**
- ema, wma, vwma khớp số tính tay trên chuỗi nhỏ, kể cả trường hợp nến hỏng và tổng khối lượng bằng 0.
- normalize, validate và barsNeeded cho từng trường mới (EMA 3n, chặn khi vượt 250 nến).
- maMa trộn khung và op `'range'`.
- rankReturns: số mã bằng nhau, N = 1, mã thiếu nến.
- base và bp.
- Backtest bỏ qua bp và dùng hạng theo ngày.

**Tương thích ngược:** mọi PRESETS và một bộ lọc cũ đã lưu (JSON gắn cứng trong test) cho kết quả giống hệt trước khi nâng cấp.

**Đối chiếu TCBS** (một lần, ghi vào docs/tien-do.md):
- EMA20 ngày của FPT so với getTechnicalIndicator, nếu API có trường EMA. Nếu không có thì ghi "chưa đối chiếu được".
- So `bp` của 2–3 mã với màn hình % mua chủ động trên app TCBS. Việc này cần chủ dự án nhìn app (xem mục 7).

**Ngưỡng EMA:** nếu EMA20 ngày của FPT lệch TCBS quá 0,5% giá thì thử lại cách khởi tạo trước khi gộp; lệch ít hơn thì chỉ ghi chú.

**Thứ tự làm:** `bp` là task cuối, commit riêng. Nhánh chỉ được đề nghị gộp khi chủ dự án đã so `bp` với app TCBS; nếu không khớp thì revert riêng commit đó.

**e2e:** thêm một luồng chọn EMA trong Giá so với MA và một luồng RS n.

## 7. Giả định chưa kiểm chứng

- **`bp`:** giá trị trong snapshot trông như tỷ lệ 0–1. Ví dụ đã thấy: 0,4935, và với mã ít giao dịch thì 0, 1, 0,667. Có thể đây là tỷ lệ khối lượng mua chủ động trên tổng khối lượng khớp chủ động, nhưng **chưa xác nhận**. Nếu chủ dự án so với app và thấy lệch, điều kiện này sẽ bị gỡ trước khi gộp.
- **`bp` lấy lúc quét** (15h40 hoặc 19h00, sau khi đóng cửa) nên được giả định là số của cả ngày.
- **EMA khởi tạo bằng SMA:** TCBS có thể dùng cách khởi tạo khác, nên sai lệch nhỏ vẫn có thể có.

## 8. Việc để lại cho người làm

Người làm tự chọn:
- tên hàm nội bộ;
- vị trí đặt ô chọn trong hàng;
- cách gom khoá đệm;
- thứ tự hiển thị kiểu điều kiện mới trong danh sách (đặt cạnh nhóm tương ứng).

**Cần báo người dùng khi bàn giao:**
- giới hạn EMA ngày ≤ 83;
- RS n tính trên ~400 mã đang quét, không phải toàn thị trường;
- `bp` chỉ có số của phiên gần nhất.
