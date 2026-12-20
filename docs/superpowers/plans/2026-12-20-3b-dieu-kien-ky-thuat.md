# Bước 3b — Điều kiện kỹ thuật mới: kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chọn loại MA (SMA/EMA/WMA/VWMA) cho các điều kiện MA, `maMa` trộn khung và so theo khoảng %, chu kỳ RSI tuỳ chỉnh, thêm ba điều kiện mới: RS n phiên (hạng %), Nền tích luỹ, % mua chủ động.

**Architecture:** Hàm MA mới nằm trong `indicators.js` và được chọn qua `maSeries`. `model.js` lo mặc định, kiểm tra hợp lệ và số nến cần. `evaluate.js` tính kết quả và có khoá đệm theo loại MA. Hạng RS n là phép xếp hạng cắt ngang mọi mã (`src/screener/rank.js`): `screen()` tính một lần, đặt vào `ctx.rsn`; backtest tính sẵn theo ngày và gắn vào `stock.rsn`. `bp` đi từ snapshot TCBS qua daily, pack và loader.

**Tech Stack:** JavaScript ES modules chạy cả trên trình duyệt lẫn Node 24, không thư viện ngoài. Unit test bằng `node --test` (`npm test`), e2e bằng Playwright có sẵn (`npm run e2e -- --trace off`).

**Spec:** `docs/superpowers/specs/2026-12-20-3b-dieu-kien-ky-thuat-design.md`. Người làm đọc các mục spec mà task mình chạm tới. Nếu spec mâu thuẫn với plan thì spec thắng.

## Global Constraints

- Làm trên nhánh `ky-thuat-3b`. Không đẩy lên `main`, không merge.
- Commit theo đường dẫn: `git add -- <paths> && git -c user.email=noreply@anthropic.com -c user.name=Claude commit -m "<msg>" -- <paths>`. Thông điệp kết thúc bằng hai dòng ghi công mà phiên giao cho. Không ghi tên model vào commit hay code.
- Không in tên công ty, ngành hay bất kỳ dữ liệu TCBS nào ra `console`/nhật ký (repo công khai).
- Dữ liệu TCBS chỉ vào DOM qua `textContent`/`title` (helper `h()`), không bao giờ qua `innerHTML`.
- Tương thích ngược:
  - Mọi `PRESETS` và bộ lọc cũ đã lưu (không có `ma`, `period`, `maA`…) phải cho kết quả giống hệt bản cũ.
  - `sma()` giữ nguyên, khoá đệm SMA giữ `sma:close:${n}`.
  - Không tự viết thêm trường mới vào điều kiện cũ khi người dùng chưa sửa điều kiện đó.
- Hai giá trị cũ phải giữ nguyên để test hiện có và tin Telegram không đổi:
  - nhãn MA khi loại là sma (hoặc thiếu `ma`) vẫn là `MA{n}`;
  - `row.key` của `buildRow` không đổi.
- Giá trị lấy từ spec:
  - `MAX_BARS = 250`; `need(ma,n)` = `3n` nếu `ema`, ngược lại `n`.
  - Loại MA hợp lệ: `['sma','ema','wma','vwma']`.
  - `period` là số nguyên 2..50, mặc định 14.
  - `rsN`: n nguyên ≥ 1, min 1..99. `base`: n nguyên ≥ 2, maxPct > 0. `bp`: 0 ≤ min ≤ max ≤ 100.
- Chữ trên giao diện và thông báo, đúng nguyên văn:
  - `EMA {n} cần {3n} nến, tối đa 250 — dùng khung tuần hoặc giảm n`
  - "RS (TCBS) tối thiểu", "RS n phiên (hạng %)", "Nền tích luỹ", "% mua chủ động trong ngày (TCBS, lúc quét)"
  - "Bỏ qua % mua chủ động (không có lịch sử)", "Chưa backtest được điều kiện khung tuần/tháng"
- Chạy `npm test` trước mỗi commit. Task 7 chạy thêm `npm run e2e -- --trace off`.

## Review Focus

1. **Bộ lọc cũ lưu trong máy** (maMa chỉ có `unit`, rsiRange không có `period`): đánh giá, mô tả và nhãn cột như cũ, không báo lỗi mới. Test ở Task 2 (normalize/validate điều kiện cũ) và Task 3 (bộ lọc cũ gắn cứng cho kết quả y hệt).
2. **EMA ngày n lớn** (ví dụ EMA100 ngày): chặn bằng thông báo EMA, không trả "thiếu dữ liệu" âm thầm cho mọi mã. Test ở Task 2.
3. **maMa trộn khung khi một khung chưa nạp** (mã có `d` nhưng chưa có `w`): kết quả là thiếu dữ liệu, không ném lỗi. `unitsNeeded` phải đòi nạp cả hai khung. Test ở Task 3.
4. **RS n khi chỉ một mã có đủ nến, hoặc nhiều mã có lợi suất bằng nhau:** N=1 thì hạng null (thiếu); các mã bằng nhau cùng hạng. Test ở Task 4.
5. **Backtest với bộ lọc có rsN hoặc bp hoặc điều kiện tuần:** không ném lỗi. rsN dùng hạng theo ngày, bp bị bỏ kèm ghi chú, W/M có ghi chú. Test ở Task 6.

---

### Task 1: Hàm EMA, WMA, VWMA và `maSeries`

**Files:**
- Modify: `src/indicators/indicators.js`
- Test: `test/unit/indicators.test.js`

**Interfaces:**
- Produces:
  - `ema(values: number[], n: int) -> (number|null)[]`
  - `wma(values, n) -> (number|null)[]`
  - `vwma(close, volume, n) -> (number|null)[]`
  - `maSeries(kind: 'sma'|'ema'|'wma'|'vwma', series: {close, volume}, n) -> (number|null)[]`
  - Cả bốn trả mảng song song với đầu vào. `maSeries('sma', s, n)` trả đúng `sma(s.close, n)`.

- [ ] **Step 1: Viết test hỏng**

Các assertion cần có:
- `ema([1,2,3,4,5], 3)` → `[null, null, 2, 3, 4]`. Lý do: seed là SMA(1,2,3)=2 tại chỉ số 2; α=0,5; 2+0,5·(4−2)=3; 3+0,5·(5−3)=4.
- `ema([1,2,NaN,4,5,6], 2)` → `[null, 1.5, null, null, null, null]`. Từ nến hỏng trở đi đều null.
- `ema([1,2],3)` → `[null,null]`.
- `wma([1,2,3,4], 3)` → `[null, null, (1+4+9)/6, (2+6+12)/6]`.
- `wma([1,null,3,4],2)` → `[null, null, null, (3+8)/3]`. Chỉ cửa sổ chứa nến hỏng mới thành null.
- `vwma([10,20,30],[1,1,2],2)` → `[null, 15, (20+60)/3]`.
- `vwma([10,20],[0,0],2)[1] === null`.
- `maSeries('sma', s, n)` deepEqual `sma(s.close, n)`; `maSeries('vwma', s, 2)` dùng `s.volume`.
- `maSeries('bogus', s, 2)` ném lỗi.

So số thực bằng sai số 1e-9.

- [ ] **Step 2:** `node --test test/unit/indicators.test.js` → FAIL (chưa export).
- [ ] **Step 3: Cài đặt** trong `indicators.js`, theo spec mục 5.1:
  - EMA: α = 2/(n+1), seed bằng SMA n nến đầu ở chỉ số n−1. Có giá trị không hữu hạn thì từ đó trở đi là null. Nếu nến hỏng nằm trong n nến seed thì toàn bộ là null.
  - WMA và VWMA: tính lại từng cửa sổ (O(n·len) chấp nhận được với len ≤ 250).
- [ ] **Step 4:** Chạy lại test file → PASS. Chạy `npm test` → mọi test qua.
- [ ] **Step 5:** Commit `indicators: ema, wma, vwma, maSeries`.

---

### Task 2: Mô hình điều kiện (`model.js`)

**Files:**
- Modify: `src/screener/model.js`
- Test: `test/unit/model.test.js`

**Interfaces:**
- Consumes: không dùng gì từ Task 1.
- Produces (export từ `model.js`):
  - `MA_KINDS = ['sma','ema','wma','vwma']`
  - `maNeed(kind, n) -> int`: bằng `3n` nếu `ema`, ngược lại `n`.
  - `maLabel({ ma, n, unit }) -> string`:
    - tiền tố `MA` khi `ma` là `sma` hoặc thiếu, ngược lại là chữ hoa của loại (`EMA`, `WMA`, `VWMA`);
    - hậu tố `' tuần'`/`' tháng'` theo `unit`;
    - ví dụ `maLabel({ma:'ema',n:20,unit:'D'}) === 'EMA20'`, `maLabel({n:10,unit:'W'}) === 'MA10 tuần'`, `maLabel({ma:'wma',n:10,unit:'W'}) === 'WMA10 tuần'`.
  - `maLines(c) -> [{ ma, n, unit }, { ma, n, unit }]` cho maMa đã normalize: A = `{ma:c.maA, n:c.a, unit:c.unitA}`, B = `{ma:c.maB, n:c.b, unit:c.unitB}`.
  - Kiểu mới `rsN`, `base` trong `UNITS_BY_TYPE` (`[]`, `['W','M']`) và trong `DEFAULTS` (`{n:63,min:80}`, `{n:6,unit:'W',maxPct:15}`). **`bp` chưa thêm ở task này** (Task 8).

**Ruling của controller:** nhãn sma giữ `MA{n}` thay vì `SMA{n}` như ví dụ trong spec. Mục đích là giữ nguyên nhãn cột, tin Telegram và các test hiện có. Nếu sai thì chỉ lệch về hiển thị.

- [ ] **Step 1: Viết test hỏng**

normalizeCondition:
- `normalizeCondition({type:'priceMa',op:'above',n:20,unit:'D'}).ma === 'sma'`; tương tự với maRising và priceMaDist.
- `normalizeCondition({type:'rsiRange',min:30,max:70}).period === 14`; tương tự rsiCrossUp.
- maMa cũ `{type:'maMa',a:20,op:'>',b:50,unit:'W'}` → `maA:'sma', maB:'sma', unitA:'W', unitB:'W'`.
- maMa có `unitA:'D', unitB:'W', unit:'D'` thì giữ nguyên unitA/unitB.
- Đối tượng đầu vào không bị sửa: deepEqual với bản chụp trước khi gọi.

validateCondition:
- `ma:'hma'` → có lỗi.
- `period` = 1, 51, 14.5 → có lỗi; 2 và 50 → null.
- priceMa `{op:'above',n:83,unit:'D',ma:'ema'}` → null; n:84 → đúng chuỗi `EMA 84 cần 252 nến, tối đa 250 — dùng khung tuần hoặc giảm n`.
- maMa op `'range'` thiếu min/max hoặc min > max → có lỗi; `{op:'range',min:0,max:5,...}` → null.
- maMa `maA:'ema', a:100, unitA:'W'` → lỗi EMA (300 > 250).
- rsN: n 0 / 1,5 → lỗi; min 0 / 100 → lỗi; `{n:63,min:80}` → null.
- base: n 1 → lỗi; maxPct 0 → lỗi; unit 'D' → lỗi.
- Mọi điều kiện trong `PRESETS` vẫn validate null.

barsNeeded:
- priceMa ema n=20 → 60; priceMa ema crossUp n=20 k=3 → 63.
- maRising `{ma:'ema',n:20,lookback:5}` → 65.
- rsiRange period 21 → 22 (cũ không có period → 15, như cũ).
- rsiCrossUp period 14, k 3 → 18. Bản cũ tính 15+k, nên test hiện có giữ nguyên.
- rsN n=63 → 64; base n=6 → 6.

unitsNeeded:
- `[{type:'maMa',a:20,b:10,op:'>',unit:'D',unitA:'D',unitB:'W'}]` → `['W']`.
- base unit M → `['M']`.

newCondition:
- `newCondition('rsN')` có `n:63,min:80`.
- `newCondition('maMa')` vẫn tạo hình cũ (không bắt buộc có maA).

maLabel/maLines: các ví dụ ở Interfaces.

- [ ] **Step 2:** `node --test test/unit/model.test.js` → FAIL.
- [ ] **Step 3: Cài đặt** theo spec mục 5.2:
  - `barsNeeded` dùng `maNeed`.
  - Với EMA, kiểm tra vượt 250 cho ra thông báo EMA ở trên. Kiểm tra 250 chung (thông báo cũ) vẫn giữ cho các trường hợp khác.
  - Với maMa, kiểm tra 250 cho từng đường theo khung riêng. Vì MAX như nhau ở mọi khung nên lấy max của hai đường là đủ.
  - maMa op `'>'`, `'<'` không đòi min/max.
- [ ] **Step 4:** Test file PASS; `npm test` xanh.
- [ ] **Step 5:** Commit `model: ma kinds, rsi period, maMa mixed units and range, rsN, base`.

---

### Task 3: Đánh giá MA theo loại, RSI chu kỳ, maMa trộn khung, nhãn

**Files:**
- Modify: `src/screener/evaluate.js`
- Test: `test/unit/evaluate.test.js`, mới `test/unit/compat3b.test.js`

**Interfaces:**
- Consumes:
  - `maSeries` (Task 1);
  - `normalizeCondition`, `maNeed`, `maLabel`, `maLines`, `barsNeeded` (Task 2).
- Produces:
  - `evalCondition` cho priceMa, maRising, priceMaDist dùng đúng loại MA:
    - khoá đệm là `${kind}:close:${n}`; riêng SMA giữ `sma:close:${n}`;
    - với vwma, khoá đệm vẫn theo dạng đó vì luôn đi kèm volume của cùng series.
  - RSI dùng `rsiOf(s, period)` với khoá `rsi:${period}`.
  - maMa:
    - đường A tính trên `seriesOf(stock, unitA)`, đường B trên `seriesOf(stock, unitB)`;
    - so giá trị cuối của mỗi chuỗi;
    - `value = (A/B − 1)·100`;
    - op `'>'`/`'<'` như cũ; `'range'` đạt khi `min ≤ value ≤ max`;
    - thiếu chuỗi hoặc chuỗi ngắn hơn `maNeed` → thiếu dữ liệu.
  - `buildRow(...).maLabel === maLabel(maCond)` (fallback `'MA50'` như cũ). `maPct` tính bằng đúng loại MA của maCond.

- [ ] **Step 1: Viết test hỏng (evaluate.test.js)**

Dùng fixture nến tổng hợp kiểu đang có trong file:
- priceMa `ma:'ema'` n=3: kết quả và `value` khớp tính tay từ `ema()`. Cùng điều kiện với `ma` bỏ trống thì cho kết quả SMA như cũ.
- rsiRange `period:7` dùng `rsiWilder(close,7)`; `period` thiếu → như cũ (14).
- maMa trộn khung:
  - stock có `d` và `w`; `{a:5,unitA:'D',b:3,unitB:'W',op:'range',min:-100,max:100,maA:'sma',maB:'ema'}`;
  - value = (SMA5 ngày cuối / EMA3 tuần cuối − 1)·100.
- maMa có `unitB:'W'` nhưng stock không có `w` → `missing: true`, không ném lỗi.
- `buildRow` với priceMa `ma:'ema', n:20, unit:'D'` → `maLabel === 'EMA20'`, và `maPct` tính từ EMA20.

- [ ] **Step 2: Viết test tương thích ngược (compat3b.test.js)**

- Tạo dataset từ fixture có sẵn (`test/fixtures/candles-FPT-D.json`, `-W`, `-M`, HPG, VCB, VNINDEX; xem cách `compat2b.test.js` dựng dataset).
- Chạy `screen()` của bản hiện tại với từng preset trong `PRESETS`. Chạy thêm với một bộ lọc cũ gắn cứng dạng JSON gồm:
  - `priceMa{op:'crossUp',n:20,unit:'D',k:3}`
  - `maMa{a:20,op:'>',b:50,unit:'D'}`
  - `maRising{n:50,lookback:10,unit:'W'}`
  - `rsiRange{min:40,max:70}`
  - `rsiCrossUp{level:50,k:3}`
  - `priceMaDist{n:20,unit:'D',min:-3,max:3}`
- So với kết quả kỳ vọng ghi cứng trong test: danh sách mã đạt, `missing`, cv làm tròn 6 chữ số, `maLabel`. Kỳ vọng sinh từ `git show d102471:src/screener/evaluate.js`, tức bản trước thay đổi; cách làm như `compat2b` (bản cũ để trong `test/fixtures/3a/` nếu cần, chép kèm các module nó import).
- Kết quả phải giống hệt.

- [ ] **Step 3:** Test → FAIL ở phần mới; compat có thể đã PASS (đó là chốt chặn).
- [ ] **Step 4: Cài đặt** trong `evaluate.js`. Điều kiện chưa có độ dài cần thì kiểm tra bằng `barsNeeded`; maMa kiểm tra từng chuỗi bằng `maNeed` của đường tương ứng.
- [ ] **Step 5:** `npm test` xanh, kể cả compat2b, compat3b, backtest và telegram.
- [ ] **Step 6:** Commit `evaluate: ma kinds, rsi period, maMa mixed units/range, maLabel`.

---

### Task 4: RS n phiên (hạng %)

**Files:**
- Create: `src/screener/rank.js`
- Modify: `src/screener/evaluate.js`
- Test: mới `test/unit/rank.test.js`, `test/unit/evaluate.test.js`

**Interfaces:**
- Produces:
  - `rankReturns(stocks: {t, d}[], n: int) -> Map<ticker, int>` theo spec mục 5.3.
    - Bỏ qua mã thiếu `d`, mã có `close.length < n+1`, mã có `close[last]` hoặc `close[last−n]` không hữu hạn hay ≤ 0.
    - Hạng = `round(1 + 98·(lower + 0.5·ties)/(N−1))`, kẹp 1..99. `ties` là số mã *khác* có cùng lợi suất. N=1 → Map rỗng.
  - `rankFromReturns(entries: [ticker, r][]) -> Map<ticker,int>`: lõi xếp hạng, export để Task 6 dùng lại.
  - `screen()`:
    - gom các n khác nhau từ điều kiện `rsN` đang bật và hợp lệ;
    - với mỗi n, nếu có mã không có sẵn trường riêng `n` trong `stock.rsn` thì `ctx.rsn.set(n, rankReturns(dataset.stocks, n))`.
  - `evalCondition` cho `rsN`:
    - nếu `stock.rsn` có trường riêng `n` (`Object.hasOwn`) thì dùng giá trị đó, kể cả null;
    - nếu không thì dùng `ctx.rsn?.get(n)?.get(stock.t)`;
    - không phải số → thiếu dữ liệu;
    - đạt khi hạng ≥ min; `value` = hạng.

- [ ] **Step 1: Viết test hỏng (rank.test.js)**

- 3 mã có lợi suất −10%, 0%, +10% → hạng 1, 50, 99.
- 2 mã bằng nhau cộng 1 mã thấp hơn: hạng của hai mã bằng nhau là `round(1+98·(1+0.5)/2)` = 75.
- Có đúng 1 mã đủ nến → Map rỗng.
- Mã có `close.length === n` (thiếu 1 nến) không có trong Map và không tính vào N.
- Mã có nến hỏng ở `last−n` bị bỏ.

Thêm vào evaluate.test.js:
- `screen()` với 3 mã và điều kiện `{type:'rsN',n:5,min:60}` → chỉ mã mạnh nhất đạt; cv của nó là 99.
- Stock mang `rsn:{5:70}` → dùng 70, không xếp hạng lại.
- Stock mang `rsn:{5:null}` → thiếu dữ liệu.

- [ ] **Step 2:** Test → FAIL.
- [ ] **Step 3:** Cài đặt.
- [ ] **Step 4:** `npm test` xanh.
- [ ] **Step 5:** Commit `screener: rsN cross-sectional rank`.

---

### Task 5: Nền tích luỹ

**Files:**
- Modify: `src/screener/evaluate.js`
- Test: `test/unit/evaluate.test.js`

**Interfaces:**
- Produces: `evalCondition` cho `base {n, unit, maxPct}` trên `seriesOf(stock, unit)`.
  - `value = (max(high) − min(low))/min(low)·100` trên n nến cuối, tính cả nến cuối.
  - Đạt khi `value ≤ maxPct`.
  - Thiếu dữ liệu khi chuỗi ngắn hơn n, trong cửa sổ có high/low không hữu hạn, hoặc min(low) ≤ 0.

- [ ] **Step 1: Viết test hỏng**

- Chuỗi tuần có high `[12,11,10.5]`, low `[10,9.8,10]`, n=3 → value = (12−9.8)/9.8·100. maxPct 23 → đạt; maxPct 20 → không đạt.
- Stock không có `w` → thiếu dữ liệu.
- `unitsNeeded([base W])` đã là `['W']` (từ Task 2); `screen()` báo `notLoaded` như các điều kiện tuần khác.

- [ ] **Step 2:** FAIL → **Step 3:** cài đặt → **Step 4:** `npm test` xanh.
- [ ] **Step 5:** Commit `screener: base (consolidation range) condition`.

---

### Task 6: Backtest

**Files:**
- Modify: `scanner/backtest.mjs`, `src/screener/rank.js`
- Test: `test/unit/backtest.test.js` (chỉ thêm test, không sửa test cũ)

**Interfaces:**
- Consumes: `rankFromReturns` (Task 4).
- Produces:
  - `rankReturnsByDate(stocks: {t, d}[], n) -> Map<ticker, (int|null)[]>`, export từ `rank.js`. Mảng song song với `stock.d.date`.
    - Tại chỉ số i ≥ n có lợi suất hợp lệ `close[i]/close[i−n]−1`, gom theo `d.date[i]`.
    - Mỗi ngày xếp hạng bằng `rankFromReturns`. Phần tử không xếp hạng được thì là null.
  - `scanSignals(stock, marketAt, preset, minT = 0, fromDate = null, ranks = null)`:
    - `ranks` có dạng `Map<n, Map<ticker, array>>`;
    - stock trong dataset một mã mang `rsn: { [n]: ranks.get(n)?.get(stock.t)?.[t] ?? null }` cho mọi n của điều kiện rsN.
  - `runBacktest`:
    - tính `ranks` một lần cho mọi n xuất hiện trong các preset;
    - bỏ điều kiện `bp` khỏi danh sách điều kiện, và thêm vào `desc.warnings` của preset đó chuỗi "Bỏ qua % mua chủ động (không có lịch sử)";
    - preset có điều kiện bật dùng khung W/M: thêm "Chưa backtest được điều kiện khung tuần/tháng". Điều kiện W/M gồm `unitsNeeded` chứa W hoặc M (breakHL all thì đòi M, nên cũng tính), hoặc `unit`/`unitA`/`unitB` là W/M;
    - `gateConds` chỉ nhận priceMa có `ma` thiếu hoặc `'sma'`.
  - Cảnh báo thiên lệch sống sót **đã có** ("chỉ có mã còn niêm yết hiện nay…"); giữ nguyên.

- [ ] **Step 1: Viết test hỏng**

- `rankReturnsByDate`:
  - 3 mã cùng 4 ngày, n=1 → ngày đầu mọi mã null;
  - các ngày sau có hạng đúng công thức;
  - mã thiếu một ngày (ngày lệch) chỉ được xếp với những mã có cùng ngày đó.
- `scanSignals` với preset `{type:'rsN',n:1,min:90}`: tín hiệu chỉ ở các phiên mã có hạng ≥ 90 (dựng ranks bằng tay).
- `ranks = null` → mọi phiên thiếu dữ liệu → 0 tín hiệu, không ném lỗi.
- `runBacktest` với preset có bp:
  - không ném lỗi;
  - số tín hiệu bằng số tín hiệu của cùng preset khi bỏ bp;
  - warnings của preset chứa chuỗi bp.
- Preset có `priceMa unit:'W'` → warnings chứa chuỗi W/M.
- `gateConds` không lấy priceMa `ma:'ema'`: preset chỉ có priceMa ema above n=5 vẫn cho tín hiệu đúng như `screen()` từng phiên. So với vòng lặp tham chiếu nhỏ trong test.

- [ ] **Step 2:** FAIL → **Step 3:** cài đặt → **Step 4:** `npm test` xanh. Toàn bộ test backtest cũ qua mà không sửa.
- [ ] **Step 5:** Commit `backtest: rsN by date, skip bp, note W/M, sma-only gate`.

---

### Task 7: Giao diện

**Files:**
- Modify: `src/ui/view.js` (có thể cả `src/ui/main.js` nếu `applySelect` cần)
- Test: `test/unit/view.test.js`, `test/e2e/run.mjs` (fixture ở `test/e2e/make-fixture.mjs` nếu cần)

**Interfaces:**
- Consumes: `MA_KINDS`, `maLabel`, `maLines`, `normalizeCondition`, `UNITS_BY_TYPE` (Task 2).
- Produces:
  - `TYPE_LABELS`:
    - `rs` → "RS (TCBS) tối thiểu"
    - mới `rsN` → "RS n phiên (hạng %)"
    - mới `base` → "Nền tích luỹ"
    - đặt trong nhóm Kỹ thuật
  - `SCHEMA`:
    - priceMa, maRising, priceMaDist: ô chọn `{key:'ma', sel:[['sma','SMA'],['ema','EMA'],['wma','WMA'],['vwma','VWMA']]}` thay nhãn chữ "MA" trước ô n. Ô chọn đọc giá trị đã normalize, nên thiếu `ma` thì hiện SMA.
    - maMa: `[maA][a][unitA] [op: '>','<','khoảng %'] [maB][b][unitB]`; khi op `'range'` thêm `từ [min] % đến [max] %`.
    - rsiRange/rsiCrossUp: thêm `chu kỳ [period]` ở đầu.
    - rsN: `[n] phiên, hạng ≥ [min]`.
    - base: `[n] [unit W/M], biên độ ≤ [maxPct] %`.
  - `applySelect`:
    - đổi `unitA` thì ghi `unit = unitA`;
    - chọn op `'range'` mà chưa có min/max thì đặt `min:0, max:5`;
    - điều kiện maMa được sửa lần đầu thì ghi `maA`/`maB`/`unitA`/`unitB` (từ normalize).
  - `describeCondition`:
    - priceMa: `Giá trên EMA20 (ngày)`; sma vẫn `MA20` như cũ.
    - maMa: `EMA20 (ngày) > MA10 (tuần)`; range: `EMA20 (ngày) cách MA10 (tuần) từ 0% đến 5%`. Bộ lọc cũ cùng khung vẫn ra `MA20 > MA50 (ngày)` như test cũ.
    - rsiRange có period ≠ 14: `RSI(21) từ 30 đến 70`; period 14 hoặc thiếu → như cũ.
    - rsN: `RS 63 phiên ≥ 80`.
    - base: `Nền 6 tuần biên độ ≤ 15%`.
  - `condLabel`:
    - priceMa/priceMaDist: `Giá vs ${maLabel(c)} %`;
    - maMa: `${maLabel(A)} vs ${maLabel(B)} %`;
    - maRising: dùng `maLabel`;
    - rsN: `RS ${n} phiên (hạng)`;
    - base: `Nền ${n}${ub} %`.
    - Với sma, các nhãn hiện có giữ nguyên.
  - `NO_COL` không chứa rsN và base. rsN thuộc nhóm hiển thị số nguyên, không có `%`.

- [ ] **Step 1: Viết test hỏng (view.test.js)**

- `editorFields` của priceMa có field `key:'ma'` với 4 lựa chọn.
- `editorFields` của maMa op range có các key min/max; rsiRange có key `period`.
- Các chuỗi `describeCondition` và `condLabel` ở trên.
- `applySelect(maMaCũ, 'unitA', 'W')` → `unit === 'W'`, `unitB` giữ khung cũ.
- Test cũ trong view.test.js không sửa.

- [ ] **Step 2:** FAIL → **Step 3:** cài đặt → **Step 4:** `npm test` xanh.
- [ ] **Step 5: e2e**, thêm vào `test/e2e/run.mjs` theo cách các luồng cũ đang viết:
  - (a) thêm "Giá so với MA", chọn EMA, n=5, ngày → mô tả có "EMA5", bảng ra kết quả không lỗi;
  - (b) thêm "RS n phiên (hạng %)", n=5, min=50 → có cột "RS 5 phiên (hạng)", số trong cột là số nguyên 1..99.
  - Chạy `npm run e2e -- --trace off` → mọi luồng ok.
- [ ] **Step 6:** Commit `ui: ma kind selects, maMa range/mixed units, rsi period, rsN, base`.

---

### Task 8: `bp` — % mua chủ động (task cuối, commit riêng)

**Files:**
- Modify:
  - `scanner/tcbs.mjs` (snapshot), `scanner/daily.mjs`, `src/shared/pack.js`, `src/ui/loader.js` (nếu loader cần ánh xạ trường);
  - `src/screener/model.js`, `src/screener/evaluate.js`, `scanner/backtest.mjs` (bỏ điều kiện bp: Task 6 đã viết theo `type === 'bp'`, kiểm tra lại);
  - `src/ui/view.js`.
- Test: `tcbs.test.js`, `daily.test.js`, `pack.test.js`, `model.test.js`, `evaluate.test.js`, `view.test.js`

**Interfaces:**
- Produces:
  - Dòng snapshot có `bp: Number.isFinite(r.bp) ? r.bp : null`.
  - Stock của daily có `bp` (mặc định null). Pack ghi và đọc `bp` cùng nhóm với `avgrs`, `mc`. Gói cũ không có `bp` → `bp: null`.
  - model:
    - `UNITS_BY_TYPE.bp = []`, `DEFAULTS.bp = {min:55,max:100}`;
    - validate `0 ≤ min ≤ max ≤ 100`; `barsNeeded` = 0.
  - evaluate: `value = stock.bp·100`; không phải số → thiếu dữ liệu; đạt khi `min ≤ value ≤ max`.
  - view:
    - `TYPE_LABELS.bp` = "% mua chủ động trong ngày (TCBS, lúc quét)";
    - SCHEMA `từ [min] % đến [max] %`;
    - mô tả `% mua chủ động từ 55% đến 100%`;
    - condLabel `% mua chủ động`.

- [ ] **Step 1: Viết test hỏng**

- tcbs: snapshot giả có `bp:0.4935` → dòng có `bp:0.4935`; thiếu `bp` → null.
- pack:
  - round-trip giữ `bp` (sai số theo cách pack làm tròn `avgrs`; đọc pack.js để biết);
  - giải gói cũ (dựng bằng bản pack hiện tại trước khi sửa, hoặc dữ liệu không có trường) → `bp === null`.
- evaluate: `bp:0.6` với `{min:55,max:100}` → đạt, value 60; `bp:null` → thiếu dữ liệu.
- model: validate min 60 > max 50 → lỗi; max 101 → lỗi.
- Không in `bp` ra console.

- [ ] **Step 2:** FAIL → **Step 3:** cài đặt → **Step 4:** `npm test` xanh, `npm run e2e -- --trace off` ok.
- [ ] **Step 5:** Commit **riêng** `bp: active-buy share from TCBS snapshot (pending owner check)`, để có thể revert một mình commit này.

---

### Việc của controller (không giao subagent)

- **Đối chiếu EMA với TCBS:**
  - Gọi `getTechnicalIndicator` cho FPT. Nếu có trường EMA20 ngày thì so với `ema()` trên nến ngày lấy bằng `getLongTermCandleChart`.
  - Lệch > 0,5% giá → xem lại cách seed trước khi đề nghị gộp. Không có trường EMA → ghi "chưa đối chiếu được".
  - Ghi kết quả vào `docs/tien-do.md`.
- **Cập nhật `docs/tien-do.md`:**
  - trạng thái 3b;
  - giới hạn EMA ngày ≤ 83;
  - RS n tính trên ~400 mã đang quét;
  - `bp` chỉ có số phiên gần nhất và cần chủ dự án so với app;
  - backtest W/M chuyển sang 3c.
- **Đẩy nhánh** `ky-thuat-3b` (không phải `main`), rồi xác minh bằng `git ls-remote`.
