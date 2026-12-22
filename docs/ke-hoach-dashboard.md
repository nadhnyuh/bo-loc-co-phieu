# Kế hoạch dashboard (5 tab) — đọc file này để làm tiếp

Bắt đầu 22/12/2026. Đọc `AGENTS.md`, `HANDOVER.md` trước. Đánh dấu `[x]` khi xong và có test.

## Việc

- [x] 1. Sửa/lưu chồng bộ lọc mẫu + tự chạy test khi đẩy code (nhánh `sua-bo-mau`)
- [x] 2. Khung 5 tab + giao diện mới (hiện đại, thoáng, nhấn xanh ngọc)
- [x] 3. Tab Danh mục
- [x] 4. Tab Theo dõi
- [x] 5. Tab Mã (phân tích 1 trang)
- [x] 6. Tab Ngành
- [x] 7. Tinh chỉnh, soát ảnh sáng/tối 390px và 1280px

Quyết định: không gọi thêm TCBS, không sửa máy quét. Danh mục và watchlist **chỉ lưu trên máy** + file sao lưu; không lên repo, Gist, file bộ lọc hay cấu hình Telegram. (Đổi ngày 22/12/2026 theo yêu cầu chủ dự án: có thể tự bật đồng bộ qua Gist, mã hoá trên máy trước khi gửi.) Tab chưa làm thì không hiện.

## Quy tắc code

- `src/dash/*.js` là hàm thuần (không DOM, chạy được trong Node test). `src/ui/dash-*.js` chỉ vẽ.
- Chữ vào DOM qua `h()` của `src/ui/view.js`; SVG qua `createElementNS`. Không `innerHTML`, không thư viện ngoài, không `console`.
- Không tính được thì `null`, hiện "—", không bao giờ là 0. Số kiểu vi-VN qua `fmtNum/fmtPct` (`src/shared/format.js`). Tăng `up` xanh, giảm `down` đỏ, luôn kèm dấu +/−.
- Comment trong code bằng tiếng Anh, ngắn, như file quanh đó. Chữ trên giao diện tiếng Việt, câu ngắn, xưng hô trung tính.
- Không đổi nghĩa của hàm có sẵn; bộ lọc đã lưu phải cho kết quả như cũ.

## Dữ liệu `dataset`

```
{ session: {date:'YYYY-MM-DD', closed}, universe, loaded, hasWM,
  market: { close, ma20, above, rising, vnindex: Series|null, foreign: {ex:{HOSE:[[ymd,tỉ]]}, ind:{'8300':[[ymd,tỉ]]}}|null },
  stocks: [{ t, ex, avgrs (RS), mc (vốn hoá, VND), fgn: [[ymd, tỉ]] tối đa 60, d: Series (tối đa 250 nến), f: Fund|undefined }] }
Series = { date:['YYYY-MM-DD'], open, high, low, close, volume }  // giá VND, cũ -> mới
Fund = { name, ind, indId, pe, pb, roe, peg, epsGrowth, ..., gq:{eps,profit,revenue,roe,gm,nm} (8 quý, mới trước), cagr, divByYear, stateOwn, foreign, at }
```

## Hợp đồng giữa các module

`src/dash/stats.js` (đã có): `fin, last, pctChange(close,n), median(list), maLast, overMa(close,n), vsIndex(close,indexClose,n), quoteOf(stock, session), quotesOf(dataset) -> Map`.

`src/ui/personal.js` — dữ liệu riêng, khoá `bo-loc:personal:v1`:
```
data = { v:1, watch:[{ t, note:'', above:null|số, below:null|số, addedAt:ms }],
         positions:[{ id, t, qty, cost, date:'YYYY-MM-DD', stop:null|số, target:null|số, note:'' }],
         trades:[{ id, t, qty, cost, sell, date, sellDate, feePct, note:'' }], settings:{ feePct:0.5 } }
emptyPersonal(), cleanPersonal(raw) -> { data, dropped }, newPid(),
readPersonal(store) -> data            // hỏng thì trả rỗng và cất bản hỏng sang khoá `bo-loc:personal:bad`
writePersonal(store, data)             // ném lỗi code 'storage' nếu không ghi được
hasWatch(data,t), toggleWatch(data,t) -> data mới, updateWatch(data,t,patch) -> data mới
exportPersonal(data) -> text, importPersonal(text) -> { data, dropped }  // ném code 'bad_format'
```
Mọi hàm đổi dữ liệu trả về bản mới, không sửa tại chỗ. Mã `t` khớp `/^[A-Z0-9]{2,10}$/`.

Tab: mỗi file `src/ui/dash-*.js` export `mount(el, ctx) -> { render(arg) }`. `render` vẽ lại từ đầu, giữ ô đang gõ nếu có thể.
```
ctx = { toggleWatch(t) -> true|false (hỏi lại nếu mất ghi chú/mức báo), dataset(): dataset|null, quotes(): Map ticker->quote,
        personal(): data, savePersonal(data) -> true|false (tự báo lỗi, tự vẽ lại tab đang mở),
        openTicker(t), filterIndustry(indId), message(text) }
```
`arg` là phần sau dấu `/` của địa chỉ (`#ma/FPT` -> 'FPT'), hoặc null. Chưa có dữ liệu thì tab hiện khối `.empty`.

`src/ui/charts.js`: `sparkline(values, {label}) `, `priceChart(series, {bars=250, mas=[20,50,200], label})`, `barChart([{label,value}], {unit, label})`, `areaChart([[ymd,value]], {label, unit})` -> phần tử SVG hoặc khối chứa SVG, co giãn theo bề ngang.

## Bộ lớp CSS dùng chung (nằm trong `styles.css`)

`.card` thẻ · `.card-h` tiêu đề thẻ · `.kpis` lưới số lớn, mỗi ô `.kpi` gồm `.k` (nhãn), `.v` (số), `.s` (phụ) · `.rows` danh sách, mỗi hàng `.rowi` (button hoặc div) gồm `.main` (mã đậm `.tkr`, dòng phụ `.sub`), `.mid` (sparkline), `.end` (số chính `.num`, dòng phụ `.sub`) · `.chip` nhãn nhỏ, biến thể `.chip.good/.bad/.warn` · `.seg` nhóm nút chọn, nút đang chọn có `aria-pressed="true"` · `.form` lưới ô nhập, mỗi ô `label.fld` (chữ rồi input) · `.empty` trạng thái trống (tiêu đề `h3`, câu `p`, nút) · `.up/.down` màu số · `.foot` ghi chú nhỏ · `.scroll > table` bảng rộng · nút `.btn`, `.btn.primary`, `.btn.ghost`.
Không viết CSS trong file JS, không `style=` trừ chiều rộng thanh/biến `--x`.

## Đặc tả từng tab

### Danh mục (`src/dash/portfolio.js`, `src/ui/dash-portfolio.js`, `#danh-muc`)
- `valuePosition(p, quote, feePct)`: `costNet = qty·cost·(1+fee)`, `exitNet = qty·price·(1−fee)`, `pnl = exitNet − costNet`, `pnlPct = pnl/costNet·100`, `dayPnl = qty·chg`, `value = qty·price`, `toStopPct = (price−stop)/price·100`, `toTargetPct = (target−price)/price·100`, `stopHit = price ≤ stop`, `targetHit = price ≥ target`, `pnlAtStop = qty·stop·(1−fee) − costNet`. Không có quote -> các số là null, `missing: true`. `fee = feePct/100`.
- `summarize(positions, quotes, feePct)`: tổng giá trị, vốn, lãi/lỗ, % , trong ngày; tỉ trọng theo mã (gộp nhiều lô) và theo ngành; `atStops` = tổng `pnlAtStop` của các lô có cắt lỗ; `noStop` = số lô chưa đặt cắt lỗ; `missing` = mã không có giá (không tính vào tổng, phải báo).
- `sellPosition(data, id, {qty, price, date, feePct})` -> data mới: bán một phần giữ lô còn lại; bán hết xoá lô; luôn thêm một dòng `trades`. Số lượng ≤ 0 hoặc vượt lô -> ném code 'qty'; giá sai -> 'price'.
- `tradeStats(trades)`: số lệnh, số thắng, tỉ lệ thắng, lãi TB lệnh thắng, lỗ TB lệnh thua, kỳ vọng mỗi lệnh (TB % lãi/lỗ), tổng tiền. Lệnh hoà không tính là thắng. 0 lệnh -> null.
- Ghi rõ trên trang: giá đóng cửa phiên gần nhất, không phải trực tiếp; sau ngày chia cổ tức/tách cổ phiếu cần tự chỉnh giá vốn; phí 0,5% mỗi chiều là ước tính, sửa được; lưu trên máy này, nên xuất file sao lưu.

### Theo dõi (`src/dash/watch.js`, `src/ui/dash-watch.js`, `#theo-doi`)
- `watchRows(watch, quotes, {sort})` -> hàng gồm quote + `note, above, below, hitAbove (price ≥ above), hitBelow (price ≤ below), missing`. Mã chạm mức báo lên đầu, rồi theo cách sắp xếp chọn (mã, % ngày, % 20 phiên, RSI).
- Hàng: mã, tên, sparkline 30 phiên, giá, % ngày; mở rộng thấy % 5/20 phiên, RSI, so MA20/MA50, khối ngoại 5 phiên, ô ghi chú, mức báo. Báo chỉ hiện trong trang.

### Mã (`src/ui/dash-ticker.js`, `src/dash/ticker.js`, `#ma/FPT`)
- Đầu trang: mã, tên, ngành, giá, % ngày, nút theo dõi. KPI % 5/20/60 phiên và so với VN-Index.
- Biểu đồ giá 250 phiên + MA20/50/200 + khối lượng. Tăng trưởng LNST/doanh thu/EPS 8 quý. Định giá so với trung vị cùng ngành (`peerMedians(dataset, indId, metrics)`, cần ≥ 3 mã có số). Khối ngoại 60 phiên cộng dồn. Chỉ số cơ bản, sở hữu, cổ tức, nhận xét (dùng lại hàm trong `view.js`, `comment.js`).

### Ngành (`src/dash/sector.js`, `src/ui/dash-sector.js`, `#nganh`)
- `sectorRows(dataset, {minStocks:3})` -> `{ id, name, count, c1, c5, c20, c60 (trung vị), rel20, rel60 (trừ VN-Index), breadth (% mã trên MA50), flow (GTGD TB 5 phiên / 20 phiên), f5, f20 (khối ngoại ngành, tỉ), group, tickers }`.
- `group`: rel60 ≥ 0 và rel20 ≥ 0 'lead' (Dẫn dắt); rel60 < 0, rel20 ≥ 0 'improve' (Đang lên); rel60 ≥ 0, rel20 < 0 'weaken' (Suy yếu); còn lại 'lag' (Tụt lại). Dưới 3 mã có số hoặc thiếu số -> null, không xếp nhóm.
- Ghi rõ: tính trên các mã đang quét (~400), không phải toàn thị trường.
