# Phase 3 — GitHub tự quét, trang lọc, Telegram — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GitHub Actions quét TCBS mỗi phiên, lưu gói dữ liệu mã hoá ở nhánh `data`, trang GitHub Pages lọc trên điện thoại bằng bộ lọc 2b, Telegram gửi kết quả, chủ nhật đo hiệu quả bộ lọc.

**Architecture:** Scanner Node 20 không phụ thuộc npm (`scanner/*.mjs`) dùng chung lõi lọc với trang (`src/**/*.js`, ES module thuần, không build). Dữ liệu là các file `.bin` (gzip JSON + AES-256-GCM, khoá PBKDF2 từ `DATA_PASSPHRASE`) đẩy force lên nhánh mồ côi `data`; trang tải qua `raw.githubusercontent.com`, giải mã bằng WebCrypto rồi gọi `screen()`. Mã TCBS xoay vòng được lưu mã hoá và đẩy lên `data` trước khi quét.

**Tech Stack:** Node 20 (`node:test`, `node:crypto` webcrypto, `CompressionStream`), GitHub Actions (`actions/checkout@v4`, `actions/setup-node@v4`), WebCrypto + IndexedDB trên trình duyệt, Playwright có sẵn trong máy (chỉ cho e2e, không vào `package.json` dependencies của scanner).

**Spec:** `docs/superpowers/specs/2026-12-16-phase3-github-scanner-design.md` (gọi tắt "spec §N"). Mã nguồn tham chiếu: repo `tcbs-dashboard` commit `f4bd16b` (gọi tắt "2b"), clone tại `/home/user/tcbs-dashboard`.

## Global Constraints

- Node 20 trên Actions; scanner không có dependency npm. Lệnh test: `node --test test/unit/*.test.js` (glob **không** để trong ngoặc kép — Node 20 không tự mở glob).
- Workflow chỉ dùng `actions/checkout@v4`, `actions/setup-node@v4`; `permissions: contents: write`; mọi job chạm mã TCBS dùng `concurrency: { group: tcbs-token, cancel-in-progress: false }`.
- Repo công khai, log Actions công khai: không in token, client secret, chat id, mật khẩu, dữ liệu cá nhân; mã truy cập phải qua `::add-mask::`. Log chỉ in số đếm và hình dạng.
- Không dùng mã Telegram cũ từng dán trong chat. Secrets: `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`, `TOKEN_KEY`, `DATA_PASSPHRASE` (≥12 ký tự), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.
- Mỗi lượt chạy thử đúng **một** refresh token; `/token` trả 502 cho mọi mã bị từ chối (spec §2, §7.2).
- Định dạng số vi-VN: giá `48.350`, phần trăm `+1,2%`. Ngày `16/12/2026`, giờ ICT (UTC+7).
- Giao diện không dùng logo/màu nhận diện TCBS; trang ghi rõ không phải sản phẩm của TCBS. Không nêu tên nhà đầu tư thật.
- File `.bin`: byte phiên bản `1` ‖ IV 12 byte ‖ AES-256-GCM(gzip(JSON)). Khoá: PBKDF2-SHA256, 600000 vòng, salt base64 trong manifest. `check` = mã hoá chuỗi `bo-loc-ok`.
- Không đưa tên model vào commit/mã/tài liệu. Commit kết thúc bằng hai dòng trailer của phiên (do controller cung cấp).
- Bộ lọc đã lưu ở 2b (localStorage `serializeState`) phải đọc được và giữ nguyên nghĩa.

## Review Focus

1. **Hai lượt chạy chồng nhau** (lượt chính 15:47 chưa xong khi lượt 19:07 hoặc chạy tay tới): lượt sau chờ nhờ concurrency, rồi thấy phiên đã đủ và đã gửi Telegram thì thoát nhanh, không gửi lại. Test: `planRun` trong Task 10.
2. **Mã thiếu một phần dữ liệu** (có nến D nhưng thiếu `f`, mã mới niêm yết <200 nến, VN-Index thiếu): điều kiện trả MISSING, không bao giờ PASS; trang và Telegram cùng loại mã đó ra và cùng đếm. Test: Task 5 và Task 12.
3. **Mật khẩu gõ trên điện thoại** có dấu tiếng Việt hoặc dấu cách thừa khi dán: Node và trình duyệt chuẩn hoá giống hệt (`normalize('NFC')` rồi `trim()`), nên khoá trùng nhau. Test: Task 3.
4. **Ghi gói dữ liệu làm mất mã TCBS**: mỗi commit force-push lên `data` phải mang theo `state/tcbs-token.enc` mới nhất. Test: Task 8.
5. **Trình duyệt nhận manifest mới nhưng `.bin` cũ** (CDN raw cache khoảng 5 phút): loader so số byte với manifest; lệch thì tải lại một lần với cache-buster mới, vẫn lệch thì báo "Dữ liệu đang cập nhật, thử lại sau ít phút" và giữ dữ liệu cũ. Test: Task 16.

---

## File Structure

```
.github/workflows/scan.yml        lịch + workflow_dispatch(mode), gọi scanner/run.mjs
.github/workflows/spike.yml       (xoá ở Task 21)
config/telegram.json              bộ lọc gửi Telegram ({v:1,presets})
config/backtest.json              {"feePct":0.5,"sensitivity":[0.3,0.8]}
index.html  manifest.webmanifest  icon.svg  login.html
package.json                      type module; scripts test, e2e
src/indicators/indicators.js      chép 2b
src/screener/model.js evaluate.js chép 2b rồi mở rộng (Task 5)
src/data/session.js queue.js parse.js   chép 2b (parse.js = parsePayload/toSeries/toUnixDay tách từ client.js)
src/shared/format.js crypto.js fund.js pack.js
src/ui/main.js view.js persist.js copy.js loader.js presets.js stats-view.js
scanner/run.mjs        điều phối một lượt chạy
scanner/schedule.mjs   planRun (thuần)
scanner/tcbs.mjs       client MCP HTTP + các hàm lấy dữ liệu
scanner/auth.mjs token-store.mjs gitdata.mjs package.mjs
scanner/daily.mjs fundscan.mjs hist.mjs telegram.mjs backtest.mjs signals.mjs keepalive.mjs
scanner/probe.mjs      (Task 1, xoá ở Task 21)
test/unit/*.test.js  test/fixtures/  test/helpers/fake-tcbs.mjs fake-git.mjs  test/e2e/*.mjs
```

---

### Task 1: Chạy thử thật để kiểm giả định spec §2

**Files:**
- Create: `scanner/probe.mjs`
- Modify: `spike/check.mjs` (gọi probe khi `PROBE=1`), `.github/workflows/spike.yml` (input `probe`, env `PROBE`)

**Interfaces:**
- Consumes: `mcpClient(token)` trong `spike/check.mjs` trả `{ call(name, args) }` (đọc file để biết đúng tên).
- Produces: `runProbes(call) -> Promise<string[]>` — mỗi dòng là một kết luận chỉ có số đếm/hình dạng. Kết quả ghi vào spec §2 bởi controller.

- [ ] **Step 1: Viết `runProbes(call)`** gồm đúng các câu hỏi spec §2 còn mở:
  1. `getFinancialRatioForNonBank {ticker:'FPT', yearly:0, fromYear: năm hiện tại − 1}` → số quý trả về (cần ≥5), có trường `roa, grossProfitMargin, postTaxMargin, debtOnEquity, earningPerShare` không.
  2. `getCashFlowForNonBank` cùng tham số cho FPT → số quý, độ lớn trung vị `|fromSale|` (để kết luận đơn vị tỉ đồng hay đồng), dấu của `investCost`.
  3. Cùng hai lời gọi cho `SSI` (chứng khoán) và `BVH` (bảo hiểm) → số dòng (0 = rỗng).
  4. `getFinancialRatioForBank` cho `VCB` → số quý, có `nonPerformingLoans, provisionOnNonPerformingLoans, netInterestMargin, costToIncome, loanOnDeposit, loanGrowth`.
  5. `getLongTermCandleChart {type:'stock', ticker:'FPT', resolution:'D', to: hôm nay, countBack: 750}` rồi 1000 → số nến trả về mỗi lần (ra `histMax`).
  6. `getMarketVolatility {exchange:'HOSE', industrys:'ALL'}` → min/max của `avgrs` (kiểm thang 0–100).
  7. `getDividendPaymentHistories {ticker:'FPT', size:10}` → số dòng, tập giá trị `issueMethod`, mẫu định dạng `exerciseDate` (chỉ in độ dài và vị trí dấu `/`).
  Mỗi lời gọi bọc try/catch; lỗi in mã lỗi, không in nội dung.
- [ ] **Step 2: Nối vào spike** — khi `process.env.PROBE === '1'`, sau bước liệt kê tool, `check.mjs` gọi `runProbes` và ghi từng dòng vào `$GITHUB_STEP_SUMMARY`. Không đổi logic chọn/lưu mã.
- [ ] **Step 3: Kiểm cục bộ** `node --check scanner/probe.mjs && node --check spike/check.mjs` → không lỗi; `node --test spike/token-store.test.mjs` → PASS.
- [ ] **Step 4: Commit, đẩy, nhờ chạy** — commit `scanner/probe.mjs spike/check.mjs .github/workflows/spike.yml`. Controller chạy workflow (`gh workflow run spike.yml -f probe=1` nếu `gh` có quyền, nếu không thì nhờ người dùng bấm), đọc summary, ghi kết luận vào spec §2 thành mục "Đã kiểm 2026-12-xx", commit spec. Nếu kết quả trái giả định (ví dụ CFO tính bằng đồng, `avgrs` thang 0–1, countBack tối đa 500) thì sửa các con số trong các Task 4, 11 trước khi giao.
  **T+2 và biên độ giá:** không kiểm được bằng API; giữ ghi chú "giả định" như spec §6.8.

---

### Task 2: Khung dự án, chép lõi 2b, `format.js`

**Files:**
- Create: `package.json`, `src/indicators/indicators.js`, `src/screener/model.js`, `src/screener/evaluate.js`, `src/data/session.js`, `src/data/queue.js`, `src/data/parse.js`, `src/shared/format.js`
- Test: `test/unit/{indicators,model,evaluate,session,queue,parse,format}.test.js`, `test/fixtures/*` (chép từ 2b)

**Interfaces:**
- Produces: mọi export của các file 2b giữ nguyên tên. `src/data/parse.js` export `parsePayload(result)`, `toSeries(apiData)`, `toUnixDay(date)` (copy nguyên từ `src/data/client.js` 2b). `src/shared/format.js` export:
  - `fmtPrice(n) -> string` (48350 → `"48.350"`, null → `"—"`)
  - `fmtPct(n, digits=1) -> string` có dấu (1.23 → `"+1,2%"`, −0.5 → `"−0,5%"` dùng dấu trừ U+2212 như 2b, 0 → `"0,0%"`)
  - `fmtNum(n, digits) -> string` vi-VN
  - `fmtDate(iso) -> "16/12/2026"`, `fmtTimeIct(ms) -> "16:12"`

- [ ] **Step 1: Chép** từ `/home/user/tcbs-dashboard` (đúng commit `f4bd16b`: `git -C /home/user/tcbs-dashboard show f4bd16b:<path>`) các file nguồn trên và test tương ứng; `parse.test.js` lấy phần test `parsePayload/toSeries` từ `client.test.js`. Sửa đường dẫn import. `package.json`: `{"name":"bo-loc-co-phieu","private":true,"type":"module","scripts":{"test":"node --test test/unit/*.test.js","e2e":"node test/e2e/run.mjs"}}`.
- [ ] **Step 2: Chạy** `npm test` → mọi test chép sang PASS (con số đúng bằng số test tương ứng ở 2b).
- [ ] **Step 3: Viết test format** trong `test/unit/format.test.js`: `fmtPrice(48350)==='48.350'`, `fmtPrice(1234567)==='1.234.567'`, `fmtPct(1.23)==='+1,2%'`, `fmtPct(-0.5)` bắt đầu bằng `'−'`, `fmtDate('2026-12-16')==='16/12/2026'`, `fmtTimeIct(Date.UTC(2026,11,16,9,12))==='16:12'`. Chạy → FAIL (chưa có module).
- [ ] **Step 4: Viết `format.js`** bằng `Intl.NumberFormat('vi-VN')`. Chạy `npm test` → PASS.
- [ ] **Step 5: Commit** các file trên.

---

### Task 3: `src/shared/crypto.js` (dùng chung Node và trình duyệt)

**Files:**
- Create: `src/shared/crypto.js`
- Test: `test/unit/crypto.test.js`

**Interfaces:**
- Produces (chỉ dùng `globalThis.crypto.subtle`, `CompressionStream`, `DecompressionStream`, `TextEncoder` — có sẵn trong Node 20 và trình duyệt):
  - `normalizePass(p: string) -> string` = `p.normalize('NFC').trim()`
  - `newSalt() -> string` (16 byte ngẫu nhiên, base64)
  - `deriveKey(pass, saltB64, iter=600000) -> Promise<CryptoKey>` (AES-GCM 256, `extractable:false`, usages encrypt+decrypt; gọi `normalizePass` bên trong)
  - `encryptJson(key, obj) -> Promise<Uint8Array>` (byte `1` ‖ IV 12 ‖ ciphertext của gzip(JSON))
  - `decryptJson(key, bytes) -> Promise<any>`; ném `Error` có `code: 'bad_version' | 'bad_key'`
  - `makeCheck(key) -> Promise<string>` (base64 của mã hoá `"bo-loc-ok"`, không gzip, cùng khung byte), `verifyCheck(key, b64) -> Promise<boolean>`
  - `b64(bytes)`, `unb64(str)`

- [ ] **Step 1: Viết test**: (a) round trip một object có tiếng Việt và mảng 10.000 số; (b) sai mật khẩu → `decryptJson` ném `code==='bad_key'`, `verifyCheck` trả `false`; (c) byte đầu `=== 1`, độ dài ≥ 1+12+16; byte đầu `2` → `bad_version`; (d) `deriveKey('  Mật khẩu-ABCD  ', s)` và `deriveKey('Mật khẩu-ABCD', s)` cho cùng kết quả giải mã (Review Focus 3), và chuỗi NFD của cùng mật khẩu cũng giải được; (e) vector cố định: một file `test/fixtures/crypto-vector.json` tạo bằng `node:crypto` thuần (`pbkdf2Sync` + `createCipheriv('aes-256-gcm')` + `zlib.gzipSync`) với salt/IV cố định, `decryptJson` của module phải đọc đúng — đây là kiểm chéo Node↔WebCrypto; (f) dùng `iter=1000` trong test để chạy nhanh, riêng một test giữ 600000 kiểm mặc định.
- [ ] **Step 2: Chạy** `node --test test/unit/crypto.test.js` → FAIL.
- [ ] **Step 3: Viết `crypto.js`.** Tag GCM nằm cuối ciphertext (mặc định của WebCrypto); script tạo vector ở Step 1 phải nối `cipher.getAuthTag()` vào cuối cho khớp.
- [ ] **Step 4: Chạy** → PASS.
- [ ] **Step 5: Commit.** *(Controller gọi một reviewer Opus kiểm chéo task này.)*

---

### Task 4: `src/shared/fund.js` — tính chỉ số cơ bản và cổ tức

**Files:**
- Create: `src/shared/fund.js`
- Test: `test/unit/fund.test.js`, `test/fixtures/fund/*.json` (dữ liệu tổng hợp tay, ghi rõ là tổng hợp)

**Interfaces:**
- Produces:
  - `isBank(ratio) -> boolean` (spec §2: `loanOnDeposit` hoặc `badDebtPercentage` khác null)
  - `computeFund({ ratio, fin, cash, div }, nowMs) -> FundRecord` trong đó `ratio` = object `getStockRatio`, `fin` = mảng quý mới nhất trước (Bank hoặc NonBank), `cash` = mảng quý CFO (null cho ngân hàng), `div` = mảng cổ tức thô.
  - `FundRecord = { pe, pb, roe, growth5y, de, ebitInt, evEbitda, roa, epsGrowth, debtEq, grossMargin, netMargin, cfo, fcf, cfoProfit, npl, coverage, nim, cir, ldr, loanGrowth, netProfit, div: [{date:'YYYY-MM-DD', pct}], at: nowMs }` — mọi trường số có thể null; trường không áp dụng (ví dụ `npl` cho FPT) là null.
  - `parseDivDate('15/06/26') -> '2026-06-15'` (năm 2 chữ số → 20yy)
  - `divYield(div, lastClose, sessionIso) -> number|null`
- Công thức đúng spec §6.1–6.5 (giữ nguyên hệ số ×100 như spec). Các mã cũ lấy như 2b `ratio()`: `pe=priceToEarning`, `pb=priceToBook`, `roe=roe×100`, `growth5y=profitGrowthAvarage×100`, `de=payableOnEquity`, `ebitInt=ebitOnInterest`.

- [ ] **Step 1: Viết test**:
  - `epsGrowth`: EPS 4 quý gần nhất 4000, cùng kỳ năm trước 3200 → 25; năm trước ≤0 → null; thiếu quý (ít hơn 5 quý) → null.
  - `cfo/fcf/cfoProfit`: 4 quý `fromSale` [100,200,150,50], `investCost` [−30,−20,−10,−40], `netProfit` 400 → `cfo 500`, `fcf 400`, `cfoProfit 1.25`; `netProfit` 0 → `cfoProfit` null; chỉ 3 quý → cả ba null.
  - Ngân hàng: `nonPerformingLoans 0.012` → `npl 1.2`; doanh nghiệp không phải ngân hàng → `npl` null; ngân hàng → `grossMargin`, `cfo` null.
  - `divYield`: div `[{date:'2026-06-20',pct:0.1},{date:'2025-12-10',pct:0.1}]`, giá 48350, phiên `2026-12-16` → `≈4.14` (`2000/48350×100`, sai số 0,01); ngày đúng 365 ngày trước phiên được tính, 366 ngày thì không; dòng `issueMethod` khác `cash` bị bỏ ngay ở `computeFund`; `div` rỗng → 0; `div` null → null; `lastClose` ≤0 → null.
  - `parseDivDate('01/01/99') === '2099-01-01'` (quy ước 20yy, ghi chú trong code).
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Viết `fund.js`.** Đơn vị CFO theo kết quả Task 1 (spec giả định tỉ đồng, cùng đơn vị `netProfit`).
- [ ] **Step 4: Chạy** → PASS.
- [ ] **Step 5: Commit.**

---

### Task 5: Mở rộng `model.js` và `evaluate.js`

**Files:**
- Modify: `src/screener/model.js`, `src/screener/evaluate.js`
- Test: `test/unit/model.test.js`, `test/unit/evaluate.test.js`, `test/unit/presets.test.js`, `test/unit/compat2b.test.js`

**Interfaces:**
- Consumes: `divYield` từ `src/shared/fund.js`.
- Produces:
  - `FUND_METRICS` = 8 mã cũ + `evEbitda, roa, epsGrowth, debtEq, grossMargin, netMargin, cfo, fcf, cfoProfit, npl, coverage, nim, cir, ldr, loanGrowth`.
  - `FUND_GROUPS: [{label, metrics:[...]}]` theo spec §6.6 (Định giá · Hiệu quả · Tăng trưởng · Sức khoẻ tài chính · Dòng tiền · Cổ tức · Ngân hàng); `FUND_DEFAULT_ENDS` thêm các mức mặc định spec §6.6.
  - Kiểu điều kiện mới `vnindexMa {op:'above'|'below', n, unit:'D'}`; `UNITS_BY_TYPE.vnindexMa = ['D']`; có trong `DEFAULTS`, `validateCondition`, `barsNeeded`.
  - `evalCondition(raw, stock, ctx = {})` với `ctx = { market, session }`; `market.vnindex` là Series. `screen(dataset, conditions, base)` truyền `{ market: dataset.market, session: dataset.session?.date ?? dataset.session }`. Gọi cũ không có `ctx` vẫn chạy như 2b.
  - `fund` với `metric:'divYield'` tính `divYield(stock.f?.div, close cuối của stock.d, ctx.session)`; các metric khác đọc `stock.f[metric]`.
  - `PRESETS`: giữ `minervini, cross50, rsiOversold, pullbackT`; thay `breakoutT` (tên "Breakout T+") và `quality` (tên "Tăng trưởng chất lượng") bằng định nghĩa spec §6.8; thêm `breakoutTA` ("Breakout T+ A+"), `bankQuality` ("Ngân hàng chất lượng"), `cashDividend` ("Cổ tức tiền mặt bền"). Mỗi preset mang `base` (sàn, `minValueBn`) và `note` (ghi chú giữ 6–12 tháng cho hai bộ đầu tư, quy tắc giao dịch cho hai bộ Breakout) đúng spec.
  - `TELEGRAM_DEFAULTS = ['breakoutT','quality']`.
  - `buildRow` thêm `key`: giá trị điều kiện `fund` bật đầu tiên `{label, value}`, nếu không có thì `{label:'KL', value: volSpike ratio}`.

- [ ] **Step 1: Viết test**:
  - `vnindexMa above 50`: VN-Index series tổng hợp đóng cửa trên MA50 → PASS, dưới → FAIL; `ctx.market` thiếu hoặc ít hơn 50 nến → MISSING.
  - divYield ở `screen`: cổ phiếu có `f.div` như Task 4, nến D đóng cửa cuối 48350 → `fund divYield min 4` PASS, `min 5` FAIL; `f` thiếu → MISSING (Review Focus 2).
  - Mã có `d` mà không có `f` với điều kiện `roe min 15` → nằm trong `missing`, không trong `rows`; mã 120 nến với `maMa 50>200` → MISSING.
  - `presets.test.js`: mỗi preset qua `validateCondition` không lỗi; với dataset tổng hợp, mỗi điều kiện của `breakoutT` có một mã đạt và một mã trượt đúng điều kiện đó (dựng mã "đạt tất cả" rồi làm hỏng từng điều kiện một).
  - `compat2b.test.js`: một state 2b thật (lấy từ test persist 2b hoặc dựng bằng `serializeState` của 2b có đủ 8 metric cũ) → `parseState` + `screen` trên fixture cho đúng tập mã như chạy bằng code 2b (`git show f4bd16b:src/screener/evaluate.js` lưu vào `test/fixtures/evaluate-2b.js`).
  - `validateCondition({type:'fund', metric:'npl', min:null, max:null})` trả thông báo lỗi; `metric:'abc'` lỗi.
- [ ] **Step 2: Chạy** → FAIL.
- [ ] **Step 3: Sửa `model.js`, `evaluate.js`.**
- [ ] **Step 4: Chạy** `npm test` → PASS toàn bộ (kể cả test chép từ 2b).
- [ ] **Step 5: Commit.**

---

### Task 6: `scanner/tcbs.mjs` — client MCP qua HTTP

**Files:**
- Create: `scanner/tcbs.mjs`, `test/helpers/fake-tcbs.mjs`
- Test: `test/unit/tcbs.test.js`

**Interfaces:**
- Consumes: `parsePayload`, `toSeries`, `toUnixDay` (Task 2).
- Produces:
  - `RESOURCE = 'https://mcp.tcbs.com.vn/mcp/tcinvest'`, `AS = 'https://mcp.tcbs.com.vn/tcinvest'`
  - `createMcp({ accessToken, endpoint = RESOURCE + '/', fetchImpl = fetch, timeoutMs = 60000 }) -> { call(tool, args) -> Promise<result> }` — JSON-RPC `initialize` một lần rồi `tools/call`; giữ `Mcp-Session-Id` nếu server trả; hết giờ ném `code:'timeout'` (retryable); HTTP 401 ném `code:'unauthorized'` (thuộc `FATAL_CODES`); 5xx ném `code:'http_5xx'` (retryable).
  - `createTcbsClient(mcp) -> { snapshot(ex), candles(ticker, res, toDate, countBack=250, type='stock'), ratio(t), finRatio(t, bank), cashFlow(t), dividends(t), calls }` — `snapshot/candles` trả đúng hình dạng 2b `createClient`; `ratio` trả object thô `getStockRatio` (fund.js tự tính); `finRatio` gọi `getFinancialRatioForBank|NonBank {ticker, yearly:0, fromYear: năm−1}`; `cashFlow` gọi `getCashFlowForNonBank` cùng tham số; `dividends` gọi `getDividendPaymentHistories {ticker, size:10}`.
  - `fake-tcbs.mjs`: `startFakeTcbs({ fixtures, failures }) -> { url, calls, close() }` — server `node:http` cục bộ giả cả `/token` (mỗi refresh token dùng một lần, mã đã dùng → 502, cấp mã mới dạng JWT có `exp`) và MCP; `failures` cho phép tiêm 500/timeout theo tên tool.

- [ ] **Step 1: Viết test** với fake server: `snapshot('HOSE')` trả `[{t,ex,val,avgrs,mc}]`; `candles` trả Series tăng dần; 0 nến → `code:'empty'`; timeout (fake treo, `timeoutMs:50`) → `code:'timeout'`; 401 → `code:'unauthorized'`; access token có trong header `Authorization: Bearer` nhưng không xuất hiện trong bất kỳ `Error.message` nào.
- [ ] **Step 2: Chạy** → FAIL. **Step 3: Viết.** **Step 4: Chạy** → PASS.
- [ ] **Step 5: Commit.**

---

### Task 7: `token-store.mjs` và `auth.mjs`

**Files:**
- Create: `scanner/token-store.mjs` (chuyển từ `spike/token-store.mjs`, thêm `fingerprint`), `scanner/auth.mjs`
- Test: `test/unit/token-store.test.js` (chuyển từ spike), `test/unit/auth.test.js`

**Interfaces:**
- Consumes: `startFakeTcbs` (Task 6).
- Produces:
  - `token-store.mjs`: `encrypt, decrypt, load(path, key) -> {rt, seed}|null, save(path, {rt, seed}, key), jwtExpiry(token) -> Date|null, fingerprint(secret) -> string` (sha256 hex 16 ký tự đầu).
  - `TOKEN_FILE = 'state/tcbs-token.enc'`
  - `renew({ env, tokenFile, tokenEndpoint = AS + '/token', fetchImpl, tmpDir }) -> Promise<{ accessPath, refreshExpiry: Date|null, source:'saved'|'secret' }>` — quy tắc chọn đúng spec §7.2 (`useSecret = !saved || saved.seed !== fingerprint(secret)`); gọi `/token` đúng một lần (`grant_type=refresh_token`, `client_secret_post`); thành công → `save` ngay `{rt: mới, seed: fingerprint(secret)}` rồi ghi access token vào `${tmpDir}/tcbs-access` (quyền 600) và in `::add-mask::<token>` trước mọi log khác; thất bại → ném `code:'renew_failed'` kèm `status`, không thử mã thứ hai.
  - Thiếu `TOKEN_KEY` → ném `code:'missing_secret'` **trước** khi gọi `/token`.

- [ ] **Step 1: Viết test**: lần 1 không có file → dùng secret, file được lưu, `source:'secret'`; lần 2 cùng secret → dùng mã đã lưu (fake nhận mã mới, mã secret đã chết); người dùng đổi secret (đăng nhập lại) → `fingerprint` khác → dùng secret mới; mã bị từ chối → `renew_failed`, fake ghi đúng 1 lần gọi `/token`; thiếu `TOKEN_KEY` → 0 lần gọi `/token`; stdout có `::add-mask::` đứng trước, và không chứa refresh token.
- [ ] **Step 2–4:** chạy FAIL → viết → PASS (`node --test test/unit/token-store.test.js test/unit/auth.test.js`).
- [ ] **Step 5: Commit.** *(Kiểm chéo Opus.)*

---

### Task 8: `scanner/gitdata.mjs` — đọc/ghi nhánh `data`

**Files:**
- Create: `scanner/gitdata.mjs`, `test/helpers/fake-git.mjs`
- Test: `test/unit/gitdata.test.js`

**Interfaces:**
- Produces:
  - `readDataBranch({ repoDir, dest }) -> Promise<boolean>` — `git fetch origin data` (không có nhánh → `false`) rồi chép các file vào `dest`.
  - `pushData({ repoDir, srcDir, message, retries = 4 }) -> Promise<void>` — tạo commit mồ côi từ toàn bộ `srcDir` (dùng `git worktree`/thư mục tạm, tác giả `github-actions[bot]`), `git push --force origin HEAD:data`, thử lại 4 lần cách 2/4/8/16 giây (cho phép tiêm `sleep`).
  - `srcDir` luôn là một thư mục làm việc chứa **cả** `state/tcbs-token.enc` lẫn các `.bin` và `manifest.json`.
  - `fake-git.mjs`: tạo repo bare tạm làm `origin` để test.

- [ ] **Step 1: Viết test** trên repo bare tạm: lần đẩy đầu tạo nhánh `data` có 1 commit; lần đẩy thứ hai vẫn 1 commit (mồ côi, force); sau khi `pushData` chỉ có token rồi `pushData` cả gói, nhánh vẫn có `state/tcbs-token.enc` bằng bản mới nhất (Review Focus 4); push lỗi 2 lần rồi được → thành công, 4 lần lỗi → ném lỗi.
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.**

---

### Task 9: `scanner/package.mjs` và `src/shared/pack.js` — gói dữ liệu, manifest, đổi mật khẩu

**Files:**
- Create: `src/shared/pack.js`, `scanner/package.mjs`
- Test: `test/unit/pack.test.js`, `test/unit/package.test.js`

**Interfaces:**
- Consumes: `crypto.js` (Task 3).
- Produces:
  - `pack.js` (dùng chung với trang): `packSeries(series) -> {date:[...], o,h,l,c,v}` dạng mảng cột với `date` là số ngày kể từ 1970 và giá số nguyên; `unpackSeries(p) -> Series` (đúng hình dạng `toSeries`). `packStocks(stocks, units)` / `unpackStocks(json)` cho `d.bin` (`{ market:{vnindex}, stocks:[{t,ex,avgrs,mc,d}] }`) và `wm.bin` (`{stocks:[{t,w,m}]}`).
  - `package.mjs`: `openPackage({ dir, passphrase }) -> Promise<{ manifest, key, files: {d,wm,f,hist,signals,stats}, rotated:boolean }>` — đọc `manifest.json`; `verifyCheck` sai hoặc không có manifest → salt mới, mọi file coi như rỗng, `rotated: true` (người gọi ép mode `all` và gửi tin "Đã đổi mật khẩu dữ liệu — mỗi máy cần nhập mật khẩu mới" — chỉ khi đã có manifest cũ); một `.bin` giải mã lỗi trong khi `check` đúng → file đó coi như rỗng, ghi `::warning::` chỉ tên file.
  - `writePackage({ dir, key, salt, manifest, files }) -> Promise<manifest>` — ghi các `.bin` có trong `files`, cập nhật `manifest.files[name].bytes`, `kdf`, `check`, `v:1`, giữ nguyên các khoá khác đúng spec §9.

- [ ] **Step 1: Viết test**: pack/unpack giữ nguyên Series fixture FPT-D; round trip gói với mật khẩu đúng; mở bằng mật khẩu khác → `rotated:true`, salt khác, files rỗng; hỏng 1 byte của `f.bin` → `files.f` rỗng, các file khác vẫn đọc được; `manifest.files.d.bytes` bằng kích thước file thật.
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.**

---

### Task 10: Lịch chạy và quét nến hằng ngày

**Files:**
- Create: `scanner/schedule.mjs`, `scanner/daily.mjs`
- Test: `test/unit/schedule.test.js`, `test/unit/daily.test.js`

**Interfaces:**
- Consumes: `resolveSession`, `runQueue`, `MAX_CONSECUTIVE_FAILURES` (Task 2); `createTcbsClient` (Task 6); `packStocks` (Task 9).
- Produces:
  - `planRun({ event, cron, mode, nowMs, manifest, sessionIso, today }) -> { renewOnly, doDaily, doFund, doMeasure, catchUp, late, reason }` — thuần, bám spec §7.1: cron `47 8 * * 1-5` chính, `7 12 * * 1-5` bù, `23 2 * * 6` cơ bản, `23 2 * * 0` bù cơ bản (thiếu hoặc `fundAt` cũ hơn 6 ngày) + đo hiệu quả; `workflow_dispatch` theo `mode` daily|fund|all. Ngày lễ (phiên VN-Index mới nhất ≠ hôm nay ở lượt ngày thường) → `renewOnly`. `late` = bắt đầu trễ hơn 30 phút so với giờ cron.
  - `runDaily({ client, prev, session, nowMs, deadlineMs, concurrency = 4 }) -> { stocks, market, universe, loaded, failed, complete }` — snapshot ba sàn; vũ trụ `val/22 ≥ 0.25e9`, bỏ trùng; D/W/M mỗi khung 250 nến; nếu `prev` cùng `session` thì chỉ tải mã còn thiếu (resume); dừng khi quá `deadlineMs` (giữ phần đã có, `complete:false`) hoặc 25 lỗi liên tiếp.

- [ ] **Step 1: Viết test `planRun`**: thứ hai cron chính, phiên = hôm nay → `doDaily`; cùng ngày cron bù khi `manifest.session===today && loaded/universe ≥ 0.98 && telegramSentFor===today` → không làm gì ngoài gia hạn (Review Focus 1); cron bù khi `loaded/universe < 0.98` → `doDaily, catchUp`; ngày lễ → `renewOnly`; thứ bảy → `doFund`; chủ nhật với `fundAt` 3 ngày trước → `doMeasure` không `doFund`, với 7 ngày trước → cả hai; dispatch `all` → daily+fund+measure.
- [ ] **Step 2: Viết test `runDaily`** với fake TCBS: 5 mã, một mã lỗi 500 hai lần → nằm trong `failed`, `complete:false`; chạy lại với `prev` → chỉ gọi nến cho mã lỗi; `deadlineMs` đã qua → dừng sớm; vũ trụ loại mã `val/22 < 0.25e9`.
- [ ] **Step 3–4:** viết → `node --test test/unit/schedule.test.js test/unit/daily.test.js` PASS.
- [ ] **Step 5: Commit.**

---

### Task 11: Lịch sử nến dài và quét cơ bản hằng tuần

**Files:**
- Create: `scanner/hist.mjs`, `scanner/fundscan.mjs`
- Test: `test/unit/hist.test.js`, `test/unit/fundscan.test.js`

**Interfaces:**
- Consumes: `computeFund`, `isBank` (Task 4); client (Task 6).
- Produces:
  - `HIST_MAX = 750` (hoặc số đo được ở Task 1, lưu `manifest.histMax`).
  - `mergeHist(old, today, max = HIST_MAX) -> HistStock` — gộp theo ngày (ngày trùng: bản mới thắng), cắt còn `max` nến mới nhất; `avgrs` lưu theo ngày ở mảng `rs` song song.
  - `fetchHistAll({ client, tickers, concurrency=4, deadlineMs }) -> Map<t, Series>` gọi `candles(t,'D',today,HIST_MAX)`.
  - `runFund({ client, tickers, prev, nowMs, deadlineMs, concurrency = 2 }) -> { f: {t: FundRecord}, loaded, failed }` — mỗi mã: `ratio` → `isBank` ? `finRatio(t,true)` : `finRatio(t,false)` + `cashFlow(t)` → `dividends(t)`; NonBank rỗng (chứng khoán/bảo hiểm) → các trường liên quan null, không tính là lỗi; giữ bản `prev` cho mã lỗi.

- [ ] **Step 1: Viết test**: `mergeHist` 750 nến cũ + 1 nến mới → 750, nến cũ nhất bị bỏ; trùng ngày → giá mới; `runFund` với fake: FPT (NonBank, đủ 4 lời gọi), VCB (Bank, không gọi cash flow), SSI (NonBank rỗng → `grossMargin` null, `loaded` vẫn tính), một mã lỗi → `failed` và giữ `prev`.
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.**

---

### Task 12: Telegram

**Files:**
- Create: `scanner/telegram.mjs`, `config/telegram.json`
- Test: `test/unit/telegram.test.js`

**Interfaces:**
- Consumes: `screen`, `normalizeCondition`, `validateCondition`, `PRESETS`, `TELEGRAM_DEFAULTS` (Task 5); `fmtPrice`, `fmtPct`, `fmtDate` (Task 2).
- Produces:
  - `loadTelegramConfig(text|null) -> { presets: [{name, base, conditions}], warnings: string[] }` — sai JSON/thiếu file → hai bộ mặc định; preset lỗi → bỏ, cảnh báo chỉ tên ("Bỏ qua bộ lọc «tên»: cấu hình lỗi").
  - `formatPresetMessage({ preset, result, dataset, session, pageUrl }) -> string` đúng mẫu spec §10: tiêu đề `📊 <tên> — <n> mã khớp (phiên dd/mm/yyyy)`, dòng `FPT  48.350  +1,2%  RSI 62  KL ×1,8` (chỉ số chính theo `buildRow().key`), tối đa 15 mã rồi `(+ N mã khác)`, link trang; 0 mã → `<tên> — không có mã nào khớp`, nếu `vnindexMa` là điều kiện làm rỗng → thêm `— VN-Index dưới MA50`; thiếu dữ liệu → dòng `⚠️ Thiếu dữ liệu 12/452 mã`. Thứ tự mã giống hệt thứ tự `screen().rows` mà trang dùng.
  - `shouldSend({ manifest, loaded, universe, catchUp, session }) -> boolean` (≥98% hoặc lượt bù chưa gửi; mỗi phiên một lần qua `telegramSentFor`).
  - `sendTelegram({ token, chatId, text, fetchImpl }) -> Promise<boolean>` — lỗi chỉ `::warning::` không kèm nội dung; `resolveChatId({token, fetchImpl})` qua `getUpdates` khi thiếu `TELEGRAM_CHAT_ID`, không in.
  - `alertText(kind, data)` cho: `renew_failed` (kèm link `login.html`), `refresh_expiring` (<2 ngày), `missing_secret`, `catchup_incomplete`, `pass_rotated`, `keepalive`.

- [ ] **Step 1: Viết test**: 20 mã khớp → đúng 15 dòng + `(+ 5 mã khác)`; 0 mã; thứ tự trùng `screen().rows`; key là `ROE 26,2%` khi preset có `fund roe`; config hỏng → hai bộ mặc định; một preset có điều kiện sai → bị bỏ, cảnh báo không chứa điều kiện; `shouldSend` false khi `telegramSentFor===session`; mã thiếu `f` không xuất hiện trong tin và được đếm ở dòng ⚠️ (Review Focus 2).
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit** (kèm `config/telegram.json` chứa hai bộ mặc định ở dạng `serializeState`).

---

### Task 13: Điều phối `run.mjs`, workflow, giữ lịch

**Files:**
- Create: `scanner/run.mjs`, `scanner/keepalive.mjs`, `.github/workflows/scan.yml`, `config/backtest.json`
- Test: `test/unit/run.test.js` (toàn bộ lượt chạy với fake TCBS + fake git)

**Interfaces:**
- Consumes: mọi module Task 6–12.
- Produces: `main({ env, nowMs, fetchImpl, repoDir, tmpDir, sleep }) -> Promise<exitCode>` theo thứ tự spec §7: `readDataBranch` (không có nhánh → đọc `state/tcbs-token.enc` từ main, migration) → `renew` → `pushData` chỉ với token → `planRun` → `openPackage` → daily/fund/hist/measure theo kế hoạch → `writePackage` → `pushData` → Telegram → ghi `$GITHUB_STEP_SUMMARY` (đúng giờ/trễ, số đếm). `keepalive({ repoDir, nowMs }) -> {emptyCommit:boolean, remind:boolean}`: commit cuối trên main cũ hơn 45 ngày → commit rỗng; commit cuối của người dùng (không phải bot) cũ hơn 50 ngày → nhắc Telegram.
- `scan.yml`: bốn cron spec §7.1, `workflow_dispatch` input `mode` (daily|fund|all); `timeout-minutes`: 180 cho lịch ngày thường, 300 cho cơ bản/all (dùng hai job có `if` theo `github.event.schedule`/`inputs.mode`, cùng concurrency `tcbs-token`); `node --test test/unit/*.test.js` chạy trước `node scanner/run.mjs`.

- [ ] **Step 1: Viết test `run.test.js`** (spec §13 "scanner giả"): lượt đầu (không có nhánh data) → nhánh data có token + gói, Telegram gửi 2 tin; lượt bù cùng phiên khi đã đủ → không gửi lại; đổi `DATA_PASSPHRASE` → `rotated`, mode thành `all`, tin "Đã đổi mật khẩu"; lượt bị ngắt (deadline giữa chừng) rồi chạy lại → chỉ tải phần thiếu; mã TCBS chết → exit ≠ 0, tin `renew_failed`, gói không bị ghi đè; thiếu `TOKEN_KEY` → không gọi `/token`, tin `missing_secret`. Kiểm stdout cả lượt không chứa refresh token, access token, passphrase, chat id.
- [ ] **Step 2: Chạy** → FAIL. **Step 3: Viết `run.mjs`, `keepalive.mjs`, `scan.yml`.** **Step 4:** `npm test` → PASS; `node --check scanner/run.mjs`.
- [ ] **Step 5: Commit.** *(Kiểm chéo Opus cho thứ tự gia hạn → lưu mã → quét.)*

---

### Task 14: Backtest bộ Breakout

**Files:**
- Create: `scanner/backtest.mjs`
- Test: `test/unit/backtest.test.js`

**Interfaces:**
- Consumes: `screen` (Task 5), `sma` (Task 2), hist (Task 11), `config/backtest.json`.
- Produces:
  - `simulateTrade({ series, t, feePct, limits }) -> { entered:boolean, reason?, buyIdx, exitIdx, net, w1, w2, w3, gapThroughStop, hold }` — đúng spec §12.2: mua mở cửa t+1, bỏ nếu open > close_t×1.03 hoặc open = giá trần (biên theo sàn: HOSE 7%, HNX 10%, UPCOM 15%); cắt lỗ = min(low ngày tín hiệu, giá mua×0.94); bán sớm nhất đóng cửa t+3; đóng cửa dưới cắt lỗ ở t+1/t+2 → bán đóng cửa t+3; từ t+3 đóng cửa dưới cắt lỗ → bán mở cửa phiên sau; chốt nửa ở đóng cửa phiên đầu tiên từ t+3 lãi ≥10%, nửa còn lại bán khi đóng cửa < MA10; hết 15 phiên giữ → bán đóng cửa phiên 15; phí mỗi chiều `feePct`.
  - `runBacktest({ hist, presets, feePct, sensitivity }) -> Report` — bỏ điều kiện `rs` và ghi `noRs:true`; tại mỗi t gọi `screen()` trên series cắt đến t (được phép tính trước chỉ báo nếu có test so khớp với cách cắt); nhóm đối chứng "mọi mã trên MA50" cùng luật; `Report` gồm số lệnh, tỉ lệ thắng W1/W2/W3, lãi TB, lỗ TB, tỉ số, kỳ vọng mỗi lệnh, profit factor, lỗ lớn nhất, tỉ lệ gap qua cắt lỗ, trung vị giữ, tách theo sàn và nửa đầu/nửa sau, cảnh báo (<30 lệnh, thiên lệch sống sót, giai đoạn thị trường).

- [ ] **Step 1: Viết test** trên chuỗi giá tổng hợp, mỗi luật một test: gap +3,5% → không vào; chạm trần → không vào; giảm dưới cắt lỗ ở t+1 → bán đóng cửa t+3; giảm dưới cắt lỗ ở t+5 → bán mở cửa t+6, `gapThroughStop` khi mở cửa dưới cắt lỗ; lãi 10% ở t+4 → chốt nửa, nửa sau bán khi đóng cửa dưới MA10; đi ngang 15 phiên → bán phiên 15; `net` trừ phí 0,5% hai chiều; W2/W3 đúng định nghĩa; kết quả tính trước chỉ báo = kết quả cắt series (nếu dùng tính trước).
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.** *(Kiểm chéo Opus cho luật giao dịch.)*

---

### Task 15: Theo dõi tín hiệu và thống kê

**Files:**
- Create: `scanner/signals.mjs`
- Modify: `scanner/run.mjs` (gọi ở lượt chủ nhật và mỗi lượt có Telegram)
- Test: `test/unit/signals.test.js`

**Interfaces:**
- Produces:
  - `recordSignals(signals, { session, presetName, rows }) -> signals` — thêm `{session, preset, t, price}`, không trùng.
  - `scoreSignals(signals, histMap, vnindex, sessionIso) -> { scored: [...], open: [...] }` — Breakout chấm sau 15 phiên bằng `simulateTrade`; bộ đầu tư chấm lợi nhuận 3/6/12 tháng so với VN-Index.
  - `buildStats({ backtest, scored }) -> stats` (ghi `stats.bin`, `manifest.statsAt`), `statsLines(stats) -> string[]` một dòng mỗi bộ cho tin chủ nhật, ví dụ `Breakout T+: 42 lệnh · thắng 52% · kỳ vọng +0,8%/lệnh (chưa tính RS)`.
- Log chỉ in số đếm.

- [ ] **Step 1: Viết test**: tín hiệu trùng không ghi hai lần; tín hiệu Breakout mới 10 phiên → còn `open`; 15 phiên → `scored`; bộ đầu tư 3 tháng so VN-Index ra hiệu số đúng; `statsLines` đúng định dạng vi-VN.
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.**

---

### Task 16: Trang lọc — chép UI 2b, loader, mật khẩu, nhãn độ mới

**Files:**
- Create: `index.html`, `src/ui/{main,view,persist,copy}.js` (chép 2b rồi sửa), `src/ui/loader.js`
- Test: `test/unit/loader.test.js`, `test/unit/view.test.js` (chép 2b, cập nhật), `test/unit/persist.test.js` (chép 2b)

**Interfaces:**
- Consumes: `crypto.js`, `pack.js`, `screen`, `unitsNeeded`, `FUND_GROUPS`.
- Produces:
  - `DATA_BASE = 'https://raw.githubusercontent.com/nadhnyuh/bo-loc-co-phieu/data/'`
  - `createLoader({ fetchImpl, idb, base = DATA_BASE }) -> { hasKey(), unlock(pass) -> Promise<boolean>, forget(), load({ needWM }) -> Promise<{ dataset, manifest, status }> }` — thứ tự IndexedDB → `manifest.json?t=<now>` → `d.bin`, `f.bin`, chỉ tải `wm.bin` khi `needWM`; khoá lưu IndexedDB dạng `CryptoKey` không trích xuất được; sai mật khẩu → `false`, không xoá dữ liệu đã lưu; số byte lệch manifest → tải lại một lần với cache-buster mới, vẫn lệch → `status:'updating'` và trả dữ liệu cũ (Review Focus 5). `dataset` cùng hình dạng 2b (`session, stocks[{t,ex,avgrs,mc,d,w,m,f}], market:{...marketOf, vnindex}, universe, loaded`).
  - `main.js`: bỏ `createClient/createScanner/createCache`; nút "Tải dữ liệu mới"; hộp mật khẩu; nút "Quên mật khẩu trên máy này"; nhãn `Dữ liệu phiên 16/12/2026 · cập nhật 16:12`; banner vàng khi chậm hơn 1 ngày làm việc (link trang Actions); ghi chú khi `fundAt` cũ hơn 9 ngày; bộ chọn chỉ số theo nhóm `FUND_GROUPS`; ghi chú không phải sản phẩm TCBS ở chân trang.

- [ ] **Step 1: Viết test loader** với `fetchImpl` giả và fake IndexedDB (chép `test/helpers/fake-idb.js` từ 2b): mở khoá đúng/sai; `needWM:false` không gọi `wm.bin`; byte lệch rồi khớp ở lần hai → OK; lệch cả hai lần → `status:'updating'` và dataset cũ; dataset dựng ra cho `screen()` cùng kết quả với dataset gốc trước khi đóng gói.
- [ ] **Step 2–4:** FAIL → viết → `npm test` PASS.
- [ ] **Step 5: Commit.**

---

### Task 17: Trang lọc — bộ lọc tự lưu, xuất/nhập, cấu hình Telegram, tab Hiệu quả, PWA

**Files:**
- Create: `src/ui/presets.js`, `src/ui/stats-view.js`, `manifest.webmanifest`, `icon.svg`
- Modify: `src/ui/main.js`, `index.html`
- Test: `test/unit/presets-ui.test.js`

**Interfaces:**
- Consumes: `PRESETS`, `normalizeCondition`, `validateCondition`, `serializeState`, `parseState`; `loadTelegramConfig` định dạng (Task 12).
- Produces:
  - `presets.js`: `listPresets(store) -> [{id, name, builtIn, base, conditions}]`; `savePreset(store, name, state)`, `renamePreset`, `deletePreset` (từ chối với `builtIn`); `exportPresets(store) -> string` (chỉ bộ riêng); `importPresets(store, text) -> { added, dropped }` (mỗi bộ qua `normalizeCondition`+`validateCondition`); `telegramConfig(selected) -> string` (JSON `{v:1,presets}` giống `config/telegram.json`); `GITHUB_EDIT_URL = 'https://github.com/nadhnyuh/bo-loc-co-phieu/edit/main/config/telegram.json'`.
  - `stats-view.js`: `renderStats(stats) -> HTMLElement` cho tab "Hiệu quả" (đọc `stats.bin` qua loader), ghi rõ "chưa tính RS", số lệnh <30 thì cảnh báo.
  - PWA: `manifest.webmanifest` (`name`, `short_name`, `start_url: "./"`, `display: "standalone"`, icon SVG chung chung).

- [ ] **Step 1: Viết test**: xoá/đổi tên bộ mẫu bị từ chối; xuất rồi nhập lại ra cùng bộ; nhập 3 bộ trong đó 1 hỏng → `{added:2, dropped:1}`; `telegramConfig` đọc lại được bằng `loadTelegramConfig` không cảnh báo.
- [ ] **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.**

---

### Task 18: E2E Playwright với dữ liệu giả

**Files:**
- Create: `test/e2e/run.mjs`, `test/e2e/make-fixture.mjs`
- Test: chính các file trên

**Interfaces:**
- Consumes: `writePackage` (Task 9) để tạo gói giả bằng Node; trang tĩnh phục vụ bằng `node:http` cục bộ; Playwright `require('playwright')` có sẵn, `chromium.launch()`.
- `DATA_BASE` được ghi đè qua query `?data=<url cục bộ>` chỉ khi host là `localhost`/`127.0.0.1`.

- [ ] **Step 1: Viết kịch bản**: (1) gói do Node mã hoá, trình duyệt giải được (kiểm chéo Node↔WebCrypto thật); (2) nhập sai mật khẩu → báo lỗi, nhập đúng → bảng có mã; tải lại trang không hỏi lại mật khẩu; (3) áp preset Breakout T+ ra đúng tập mã mong đợi của fixture; (4) điều kiện tuần → `wm.bin` chỉ được tải lúc đó (đếm request); (5) lưu bộ lọc, xuất, xoá, nhập lại; (6) viewport 390 px: `document.documentElement.scrollWidth <= 390`; (7) "Quên mật khẩu" → hỏi lại.
- [ ] **Step 2: Chạy** `npm run e2e` → ban đầu FAIL ở chỗ chưa có, sửa đến khi in `e2e: 7/7 ok`.
- [ ] **Step 3: Commit.**

---

### Task 19: `login.html` tạo mật khẩu dữ liệu

**Files:**
- Modify: `login.html`
- Test: `test/unit/passgen.test.js` (hàm tách ra `src/shared/passgen.js`)

**Interfaces:**
- Produces: `genPassphrase(rand = crypto.getRandomValues) -> string` dạng `xxxx-xxxx-xxxx-xxxx`, bảng chữ không có ký tự dễ nhầm (bỏ `0 O 1 l I`), ~80 bit (bảng ≥32 ký tự × 16 ký tự); `login.html` thêm mục 11 của spec: nút tạo, nút chép, hướng dẫn dán vào secret `DATA_PASSPHRASE`, cảnh báo chia sẻ mật khẩu là rủi ro của người dùng.

- [ ] **Step 1: Test**: khớp `/^[a-km-z2-9]{4}(-[a-km-z2-9]{4}){3}$/` (hoặc bảng đã chọn), 1000 lần không trùng, không chứa ký tự cấm. **Step 2–4:** FAIL → viết → PASS.
- [ ] **Step 5: Commit.**

---

### Task 20: Chuyển nhà mã TCBS, dọn spike, chạy nghiệm thu

**Files:**
- Delete: `.github/workflows/spike.yml`, `spike/`, `scanner/probe.mjs`, `state/tcbs-token.enc` (trên main, **chỉ sau** khi nhánh `data` đã có token)
- Modify: `README.md` (cách cài secrets, cách đăng nhập lại, cách đổi mật khẩu, ghi chú điều khoản TCBS chưa kiểm, không phải sản phẩm TCBS)

- [ ] **Step 1:** Controller chạy tay `scan.yml` với `mode=all` (hoặc nhờ người dùng bấm). Kiểm: nhánh `data` có `state/tcbs-token.enc` + 6 `.bin` + manifest; summary chỉ có số đếm; Telegram nhận tin; trang mở được bằng mật khẩu trên điện thoại.
- [ ] **Step 2:** Khi Step 1 đạt: xoá các file trên trên main, `npm test` PASS, commit, đẩy. Chạy `scan.yml mode=daily` một lần nữa để chắc lượt chạy không còn cần file trên main.
- [ ] **Step 3:** Ghi checklist nghiệm thu vào README: 3 phiên giao dịch liên tiếp và một cuối tuần (spec §13), người dùng đánh dấu.
