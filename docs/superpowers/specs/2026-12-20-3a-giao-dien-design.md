# Bước 3a — Giao diện: tên và ngành, lọc theo ngành, cột số liệu của điều kiện, sửa bộ lọc đã lưu, nhóm "Kỹ thuật"

Ngày: 2026-12-20. Repo: `nadhnyuh/bo-loc-co-phieu` (công khai). Nền: `main` tại `e955119`.

Đây là phần đầu của bước 3 trong lộ trình sau góp ý (xem `docs/tien-do.md`). Bước 3 chia thành 3a (giao diện, bản này), 3b (điều kiện mới), 3c (nút thử bộ lọc trên trình duyệt) và 3d (đồng bộ Gist). Mỗi phần dùng được ngay khi xong.

## 1. Mục đích

Chủ dự án góp ý bằng văn bản (bản chuyển đổi nằm trong scratchpad của phiên, không ở trong repo):

- **Không biết mã lạ là công ty nào.** Chi tiết mã cần hiện tên công ty.
- **Muốn lọc theo ngành.** Đã chọn: ngành được lưu trong bộ lọc như sàn và GTGD, nên bộ lọc Telegram cũng lọc theo ngành.
- **Muốn thấy số liệu thật của từng điều kiện.** Ví dụ lọc nợ xấu, bao phủ nợ xấu thì danh sách mã có cột ghi số của từng mã. Điều kiện không cần cột thì không thêm, cho gọn.
- **Muốn sửa được bộ lọc đã lưu.** Hiện chỉ có "lưu mới", "đổi tên" và "xoá". Cách làm theo đúng mô tả của chủ dự án ở mục 4.4.
- **Muốn gom điều kiện.** Những điều kiện không phải chỉ số cơ bản gom vào nhóm lớn "Kỹ thuật".

**Thành công nghĩa là:**
- Mở chi tiết một mã lạ thì thấy tên và ngành.
- Chọn vài ngành, lưu bộ lọc, đưa vào Telegram, thì tin Telegram chỉ có mã thuộc các ngành đó.
- Bật điều kiện "Nợ xấu ≤ 2%" thì bảng có cột "Nợ xấu %" với số của từng mã, sắp xếp được.
- Mở bộ lọc "MA50", sửa một điều kiện, thì thấy "• chưa lưu". Từ đó cập nhật, lưu thành bộ lọc mới hoặc hoàn tác được.

**Thất bại nếu, kể cả khi chạy được:**
- Bộ lọc đã lưu hoặc `config/telegram.json` hiện có bị báo lỗi hay bị bỏ qua sau khi nâng cấp (phải tương thích ngược).
- Con số trong cột khác với con số dùng để lọc.
- Kết quả backtest của `scanner/backtest.mjs` thay đổi.
- Tên công ty hay ngành lọt vào nhật ký Actions công khai. Việc này không gây hại, nhưng sai nguyên tắc không in dữ liệu TCBS ra nhật ký.

## 2. Không làm trong 3a

- Điều kiện mới (RSI n, RS n, khoảng cách MA–MA, nền tích luỹ, % mua chủ động): để 3b.
- Nút thử bộ lọc (backtest trên trình duyệt) và bỏ tab Hiệu quả: để 3c.
- Đồng bộ bộ lọc qua Gist: để 3d.
- Tin Telegram hiện tên hoặc ngành: không đổi nội dung tin. Biểu tượng và lời bình để bước 5.
- Ngành chi tiết hơn ICB cấp 2. TCBS chỉ trả mã số cấp 4, không có tên; làm sau nếu chủ dự án cần.

## 3. Dữ kiện đã kiểm tra (20/12/2026, gọi thật `getTickerOverview`)

| Mã | shortName | industry | industryIdLevel2 | companyType |
|----|-----------|----------|------------------|-------------|
| FPT | FPT Corp | Công nghệ Thông tin | "9500" | CT |
| HPG | Hòa Phát | Tài nguyên Cơ bản | "1700" | CT |
| VCB | Vietcombank | Ngân hàng | "8300" | NH |

- `industry` là tên tiếng Việt của nhóm ICB cấp 2, mã của nhóm là `industryIdLevel2` (chuỗi 4 chữ số). ICB cấp 2 có khoảng 20 nhóm.
- `shortName` là tên viết tắt hoặc tên thương mại, không phải tên pháp lý đầy đủ. Đủ để nhận ra công ty.
- **Chưa kiểm tra:** mã UPCOM nhỏ có thể thiếu `industry` hoặc `shortName`. Code phải chịu được trường rỗng hoặc thiếu.

## 4. Thiết kế

### 4.1 Lấy tên và ngành: gộp vào lần quét cơ bản hằng tuần

Cách đã chọn là (a). Các cách đã cân nhắc nằm ở mục 5.

- Thêm `overview(t)` vào client ở `scanner/tcbs.mjs`, gọi `getTickerOverview { ticker }`.
- `scanner/fundscan.mjs` `runFund` gọi thêm `overview` cho mỗi mã và đưa kết quả cho `computeFund`.
- Bản ghi cơ bản (`FundRecord` trong `src/shared/fund.js`, lưu ở `f.bin`) có thêm 3 trường:
  - `name`: `shortName` đã cắt khoảng trắng, tối đa 80 ký tự, hoặc `null`;
  - `ind`: `industry`, tối đa 60 ký tự, hoặc `null`;
  - `indId`: `industryIdLevel2` nếu khớp `/^\d{4}$/`, không thì `null`.
- **Gọi `overview` lỗi:** lỗi thường (không phải lỗi đăng nhập hay lỗi làm dừng cả lượt quét theo `runQueue`) không được làm hỏng bản ghi của mã đó. Ba trường trên lấy lại từ `prev[t]`, còn chỉ số tài chính vẫn là số mới. Lỗi nghiêm trọng thì xử lý như các lệnh gọi khác.
- **Gọi `overview` lỗi mà `prev[t]` cũng không có** (mã mới, hoặc lần quét đầu): vẫn ghi bản ghi, với `name`, `ind` và `indId` bằng `null`. Bản ghi vẫn tính là "mới" trong ngưỡng 98% của `fundAt`. Lần quét tuần sau sẽ gọi lại `overview` cho mọi mã nên tự bù (quyết định của Claude). Thiếu tên không đáng để chặn cả số liệu tài chính.
- **Chi phí:** thêm 1 lệnh gọi cho mỗi mã, tức khoảng 400 lệnh mỗi tuần. Thời gian quét cơ bản tăng khoảng 25%. Lượt bù chủ nhật đã có sẵn nếu thứ Bảy hết giờ.
- **Không in ra nhật ký:** tên công ty và ngành không được in ra (giữ đúng quy tắc hiện tại).
- **Lần đầu:** tên và ngành chỉ có sau lần quét `fund` kế tiếp. Chủ dự án có thể chạy tay `mode=fund`. Trước đó giao diện phải chạy bình thường khi không có các trường này (xem 4.3 và 4.5).

### 4.2 Gom quy tắc kiểm tra bộ lọc về một chỗ

Hiện quy tắc của `base` bị chép ở 3 nơi: `src/ui/persist.js` (`validBase`), `src/ui/presets.js` (`validPreset`) và `scanner/telegram.mjs` (`validPreset`, giống hệt bản ở presets.js). Thêm ngành vào cả 3 nơi rất dễ làm chúng lệch nhau.

- Chuyển vào `src/screener/model.js`:
  - `validBase(b, { requireExchange })`;
  - `validPreset(p)` (dùng `validBase` với `requireExchange: true`).
- `persist.js` dùng `validBase` với `requireExchange: false`. Trạng thái trang được phép tạm thời không có sàn nào, như hiện nay.
- `presets.js` và `telegram.mjs` dùng chung `validPreset`. Thông điệp cảnh báo và cách xử lý của từng nơi giữ nguyên.

**Quy tắc mới cho `base.industries`:**
- Không bắt buộc.
- Nếu có: là mảng, tối đa 30 phần tử, mỗi phần tử là chuỗi khớp `/^\d{4}$/`, không trùng nhau.
- Không có, hoặc là mảng rỗng, nghĩa là **không lọc ngành** (mọi ngành). Lưu ý điểm này khác với sàn: không chọn sàn nào thì không ra mã nào.
- Khi phân tích và lưu (`parseState`/`serializeState`, `clean` trong presets), `industries` rỗng thì bỏ hẳn, không lưu mảng rỗng. Có nội dung thì giữ thứ tự đã sắp.
- Bộ lọc và `config/telegram.json` cũ không có `industries` vẫn hợp lệ, không đổi gì.

### 4.3 Lọc theo ngành

**Một hàm phạm vi dùng chung, trả 3 trạng thái:** `scopeOf(stock, base)` trong `src/screener/evaluate.js` trả về:
- `'out'`: không thuộc sàn đã chọn, hoặc có `indId` nhưng không thuộc ngành đã chọn;
- `'unknown'`: thuộc sàn, đang lọc ngành, nhưng mã chưa có `indId`;
- `'in'`: các trường hợp còn lại.

Thay mọi chỗ đang lọc sàn bằng hàm này:
- **`screen()`** (`evaluate.js:225`): bỏ qua `'out'` (như mã khác sàn hiện nay). `'unknown'` thì đếm vào `missing` rồi bỏ qua, và việc này phải nằm **trước** phần đếm `notLoaded`. Không có ngành thì không khẳng định được mã thuộc ngành đã chọn, nên không được nới rộng kết quả.
- **Phần đếm phạm vi trong `main.js`** (dòng 184) và **`universe` trong `telegram.mjs`** (dòng 108): đếm mã khác `'out'`, tức `'in'` cộng `'unknown'`. Nhờ vậy số "thiếu dữ liệu" không bao giờ lớn hơn mẫu số (quyết định của Claude, theo câu hỏi của người soát).
- **`scanner/backtest.mjs`** (dòng 193): chỉ cần biết `'in'`. Backtest dùng base của bộ lọc mặc định, vốn không có ngành, nên kết quả không đổi.

**Trước khi có dữ liệu ngành** (trước lần quét `fund` đầu tiên):
- Bộ lọc Telegram có `industries` sẽ ra 0 mã, kèm dòng "Thiếu dữ liệu N/N" sẵn có. Không cần thêm quy tắc riêng: dòng đó đã nói đúng sự thật (quyết định của Claude).
- Trên trang, ô ngành bị khoá khi chưa có dữ liệu (xem dưới), nên chỉ tạo được bộ lọc như vậy bằng cách nhập file.
- Sau khi gộp, chủ dự án nên chạy tay `mode=fund` một lần (ghi ở 4.7).

**Giao diện:** nằm trong khung chọn sàn và GTGD, dùng `<details>` cho gọn trên điện thoại.
```
Ngành: Tất cả ▾                      (đóng)
Ngành: Ngân hàng, Công nghệ… (3) ▾   (đóng, đang chọn 3)
┌──────────────────────────────┐
│ ☑ Tất cả ngành               │
│ ☐ Bán lẻ (12)                │   số trong ngoặc = số mã của ngành
│ ☑ Ngân hàng (27)             │   thuộc các sàn đang chọn
│ …                            │
└──────────────────────────────┘
```
- Danh sách ngành lấy từ dữ liệu đã tải (các cặp `indId` và `ind` khác nhau), xếp theo tên tiếng Việt (`localeCompare('vi')`).
- Số đếm mỗi ngành chỉ tính mã thuộc các sàn đang chọn. Mã chưa có ngành không chọn được. Cuối danh sách có một dòng ghi chú (không có ô tích) "Chưa rõ ngành: n mã", để chủ dự án biết bao nhiêu mã sẽ bị loại khi bật lọc ngành.
- Tích "Tất cả ngành" thì xoá lựa chọn. Bỏ tích ngành cuối cùng cũng quay về "Tất cả".
- **Ngành không còn trong dữ liệu:** bộ lọc đã lưu có thể chứa mã ngành không thấy trong dữ liệu. Vẫn hiện nó, đã tích, với tên "Ngành <mã> (không có mã nào)", để chủ dự án bỏ tích được.
- **Chưa có dữ liệu ngành:** khi không mã nào có `indId`, ô này bị khoá và ghi "Ngành: chưa có dữ liệu (cập nhật sau lần quét cơ bản)".
- Đổi ngành cũng là sửa bộ lọc: lưu trạng thái, lọc lại, và tính là "chưa lưu" (4.4).

### 4.4 Sửa bộ lọc đã lưu

**Trạng thái mới trong `main.js`:** `state.open = { id, builtIn, snapshot } | null`.
- `snapshot` là bản `{ base, conditions }` đã chuẩn hoá lúc mở hoặc lúc lưu gần nhất.
- `state.open` được lưu cùng trạng thái trang (`persist.js`), nên tải lại trang vẫn giữ "• chưa lưu".
- `open` lỗi hoặc trỏ tới bộ lọc không còn thì coi là `null`.

**Chưa lưu (dirty):** dirty khi dạng chuẩn của `{ base, conditions }` hiện tại khác `snapshot`.
- Dạng chuẩn tạo bằng `serializeState` rồi `JSON.stringify` theo thứ tự khoá cố định.
- So sánh cả `on`/`off`, sàn, GTGD và ngành.
- Sửa rồi sửa lại đúng như cũ thì hết dirty.

**Thanh bộ lọc:** chỉ hiện khi `open` khác `null`.
```
Bộ lọc: MA50                                       (sạch)
Bộ lọc: MA50 • chưa lưu  [Cập nhật bộ lọc này] [Lưu thành bộ lọc mới] [Hoàn tác]
Bộ lọc: Breakout T+ (có sẵn) • chưa lưu  [Lưu thành bộ lọc mới] [Hoàn tác]
```

**Các nút** (chỉ hiện khi dirty):
- **"Cập nhật bộ lọc này"** (chỉ với bộ lọc tự lưu):
  1. Hỏi `confirm("Ghi đè bộ lọc «<tên>»?")`.
  2. Gọi `updatePreset(store, id, { base, conditions })` (hàm mới trong `presets.js`), kiểm tra bằng `validPreset`.
  3. Cập nhật `snapshot`.
  4. Bộ lọc không hợp lệ (ví dụ đang gõ dở GTGD) thì nút bị khoá, kèm lý do như nút lưu hiện nay.
- **"Lưu thành bộ lọc mới":**
  1. `prompt` hỏi tên, điền sẵn tên cũ.
  2. Gọi `savePreset`.
  3. `open` chuyển sang bộ lọc mới (sạch). Bộ lọc cũ giữ nguyên.
- **"Hoàn tác":** trả `base` và `conditions` về `snapshot`, dựng lại giao diện, rồi lọc lại. Không hỏi xác nhận, theo đúng mô tả của chủ dự án.

**Bộ lọc có sẵn (9 cái trong `PRESETS`)** không bao giờ bị ghi đè. Tên ghi thêm "(có sẵn)".

**Liên quan tới các chức năng hiện có:**
- Nút "Lưu bộ lọc" hiện có (`#btn-save`) chỉ hiện khi `open = null`, và làm đúng việc của "Lưu thành bộ lọc mới".
- Đổi tên bộ lọc đang mở thì tên trên thanh đổi theo (thanh đọc tên theo `id`).
- Xoá bộ lọc đang mở thì `open = null`.
- Nhập bộ lọc từ file không đổi `open`.

### 4.5 Bảng kết quả: cột Ngành và cột số liệu của điều kiện

**Cột cố định mới:**
```
Mã | Ngành | Sàn | Giá | %ngày | RSI | %so MA… | RS | GTGD TB20 (tỷ) | <cột điều kiện…>
```
- **Ngành:** tối đa khoảng 10em, quá dài thì cắt bằng dấu "…". Tên đầy đủ để trong `title`. Không có thì hiện "—".
- **Bỏ `FUND_COLS`:** 3 cột P/E, ROE và TT LN 5 năm bỏ đi (`FUND_COLS` và tuỳ chọn `opts.fund`). Chỉ số cơ bản nào đang lọc thì đã có cột riêng.

**Cột điều kiện:**
- Mỗi điều kiện đang bật và hợp lệ có một cột, theo thứ tự trong danh sách điều kiện.
- Tắt hoặc xoá điều kiện thì cột mất.
- Hai điều kiện cùng loại khác tham số thì có hai cột. Nhãn phải phân biệt được hai cột.

**Nguồn số (cách 2a):** `evalCondition` trả thêm `value`, tức con số mà chính nó đã đem đi so.
- `screen()` gom các số này vào `row.cv = { [conditionId]: number | null }`. Không tính lại ở chỗ khác.
- **Ràng buộc:** `backtest.mjs` dùng `evalCondition` liên tục. Kết quả `pass`/`missing` phải giữ nguyên. Toàn bộ test backtest hiện có phải qua mà không sửa.
- Cách giữ hiệu năng (chẳng hạn chỉ tính `value` khi được yêu cầu) do người làm quyết định.

**Giá trị và nhãn từng loại:**

| Loại | `value` | Nhãn cột (ví dụ) |
|------|---------|------------------|
| priceMa, priceMaDist | (giá/MA − 1)×100 | Giá vs MA20 tuần % |
| maMa | (MAa/MAb − 1)×100 | MA50 vs MA200 % |
| maRising | (MA bây giờ/MA cách lookback thanh − 1)×100 | MA200 dốc 20 phiên % |
| volSpike | KL/TB n phiên (lần) | KL/TB20 (lần) |
| volHigh | KL/KL cao nhất n−1 phiên trước (lần) | KL/đỉnh KL 20 phiên |
| range52 | (giá/đỉnh 250 thanh − 1)×100 | So đỉnh 52 tuần % |
| breakHL | (giá/mốc − 1)×100. Mốc là đỉnh (hoặc đáy) cao nhất của n thanh trước, hoặc mốc lịch sử khi `scope=all` | So đỉnh 20 phiên % |
| priceChange | % thay đổi | Thay đổi 5 tuần % |
| closeNearHigh | vị trí đóng cửa trong biên phiên, % | Đóng cửa trong biên % |
| fund | giá trị chỉ số (capBn, divYield tính như hiện tại) | Nợ xấu %, P/E … (nhãn theo `FUND_INFO`) |
| rsiRange, rsiCrossUp, rs | không có cột riêng: trùng cột RSI và RS cố định | — |
| vnindexMa | không có cột: giống nhau cho mọi mã, đã hiện ở phần thị trường | — |

- **Trùng với cột %so MA:** điều kiện priceMa hoặc priceMaDist đầu tiên đã hiện qua cột cố định "%so MA…" (`maCond` trong `buildRow`), nên không thêm cột riêng cho nó nữa.
- **Thiếu số:** hiện "—" và luôn xếp cuối khi sắp xếp.
- **Định dạng:** số dùng `fmtNum`/`fmtPct` hiện có (kiểu vi-VN).
- **Sắp xếp theo cột điều kiện:** khoá sắp xếp là `c:<conditionId>`. Cột đang sắp mà biến mất thì quay về mặc định (RS giảm dần).
- **Chi tiết mã:** tiêu đề thành `FPT · HOSE · FPT Corp · Công nghệ Thông tin`. Phần nào thiếu thì bỏ phần đó, không để "null". Trong danh sách điều kiện của chi tiết mã, ghi thêm con số sau mỗi dòng nếu có.

### 4.6 Nhóm điều kiện trong ô "Thêm điều kiện"

Ô `#add-type` dùng `<optgroup>`:
```
Kỹ thuật
  Giá so với MA · MA so với MA · MA đang dốc lên · RSI trong khoảng · RSI vừa cắt lên mức ·
  Khối lượng so với TB · RS tối thiểu · Vị trí trong biên 52 tuần · Giá cách MA (%) ·
  KL cao nhất N phiên · Phá đỉnh/đáy · Tăng/giảm N phiên (%) · Đóng cửa gần đỉnh phiên
Cơ bản · Định giá       P/E · P/B · …        (mỗi nhóm của FUND_GROUPS là một optgroup,
Cơ bản · Hiệu quả       ROE · …               chọn thẳng chỉ số)
…
Thị trường
  VN-Index so với MA
```
- Chọn chỉ số cơ bản thì giá trị option là `fund:<metric>`. Lúc thêm sẽ gọi `newCondition('fund', { metric })`, cần mở rộng `newCondition` để nhận tham số ghi đè `metric`, có kiểm tra metric hợp lệ.
- Ô chọn chỉ số trong dòng điều kiện cơ bản vẫn giữ, để đổi chỉ số sau khi thêm.
- Không đổi kiểu `fund` hay dữ liệu đã lưu. Đây chỉ là cách trình bày.

### 4.7 Tài liệu

- `docs/tien-do.md`:
  - sửa bước 2 thành "đã gộp";
  - ghi việc chia bước 3 thành 3a–3d;
  - đánh dấu 3a khi xong.
- `docs/van-hanh.md`: thêm một dòng "tên và ngành có sau lần quét fund đầu tiên; có thể chạy tay `mode=fund`".

## 5. Các cách đã cân nhắc

**Nguồn tên và ngành:**
- **(a) Gộp vào quét cơ bản hằng tuần.** Đã chọn: ít việc nhất, và tên, ngành gần như không đổi.
- **(b) Quét riêng, file riêng.** Bỏ: thêm lịch, thêm file, mà không có lợi gì.
- **(c) Ghi sẵn danh sách vào repo.** Bỏ: mã mới lên sàn không có tên cho tới khi ai đó sửa tay.

**Nguồn số cho cột điều kiện:**
- **(a) Lấy số từ chính `evalCondition`.** Đã chọn: con số hiện ra chắc chắn khớp với kết quả lọc.
- **(b) Viết riêng hàm tính để hiển thị.** Bỏ: hai chỗ tính cho cùng một số, sửa một chỗ quên chỗ kia là lệch.

**Chỗ đặt lọc ngành:**
- **Trong `base` của bộ lọc.** Chủ dự án chọn: lưu cùng bộ lọc, áp cả Telegram.
- **Chỉ lọc tạm trên trang.** Bỏ: Telegram vẫn gửi mọi ngành.

**Lưu ngành bằng mã hay bằng tên:**
- **Mã `indId`.** Quyết định của Claude: TCBS đổi tên ngành thì bộ lọc vẫn đúng.

## 6. Kiểm thử

**Unit (`npm test`):**
- `validBase`/`validPreset` với `industries` hợp lệ, lỗi và không có. Bộ lọc cũ vẫn hợp lệ.
- `scopeOf` trả đủ `'in'`/`'out'`/`'unknown'`. Trong `screen()`, mã `'unknown'` bị loại và đếm vào `missing`. Trong tin Telegram, số thiếu dữ liệu không vượt `universe`.
- `value` của từng loại điều kiện ở bảng 4.5, khớp với ngưỡng đã lọc.
- `row.cv` trong `screen()`.
- `computeFund` với overview đầy đủ, thiếu trường, `null`.
- `runFund`: overview lỗi thì lấy `name`/`ind`/`indId` từ `prev`, chỉ số tài chính vẫn mới.
- `updatePreset`; tính dirty (sửa rồi sửa lại thì hết dirty); `open` trỏ tới bộ lọc đã xoá.
- `loadTelegramConfig` với bộ lọc có `industries`, và lọc đúng ngành khi soạn tin.
- Test backtest hiện có: qua mà không sửa.

**E2E (`npm run e2e`):** thêm kịch bản
- mở bộ lọc tự lưu, sửa, thấy "• chưa lưu", Hoàn tác, sửa lại, Cập nhật (xác nhận), tải lại trang vẫn sạch;
- bộ lọc có sẵn không có nút Cập nhật;
- chọn một ngành, bảng chỉ còn mã ngành đó, cột Ngành hiện tên;
- bật điều kiện cơ bản, cột của nó hiện số, sắp xếp được.

Dữ liệu mẫu (`test/e2e/make-fixture.mjs`) cần thêm `name`/`ind`/`indId` cho vài mã.

## 7. Để người làm tự quyết

- Cách để `evalCondition` trả `value` mà không làm chậm backtest đáng kể.
- Bố cục CSS cụ thể của thanh bộ lọc và ô chọn ngành. Giữ phong cách sẵn có trong `index.html`: nút cao tối thiểu 44px, chạy được trên điện thoại.
- Cách chia commit và task.
