# Bộ lọc cổ phiếu — Phase 3: GitHub tự quét, trang lọc trên điện thoại, tin Telegram

Ngày: 2026-12-16. Repo: `nadhnyuh/bo-loc-co-phieu` (công khai).

Phase 3 tiếp nối bộ lọc đợt 2b ở repo riêng `tcbs-dashboard`, commit `f4bd16b`. Bản artifact trên claude.ai giữ nguyên làm bản dự phòng và không sửa nữa.

## 1. Mục đích

Chủ dự án là nhà đầu tư cá nhân, khách hàng TCBS. Gói Claude Pro hết hạn cuối tháng 12/2026. Sau đó bộ lọc phải tiếp tục chạy:
- không cần laptop;
- không tốn lượt Claude;
- xem được trên điện thoại.

Hiện tại bộ lọc chỉ chạy trong artifact. Muốn có kết quả phải mở trình duyệt, bấm quét, rồi chờ khoảng 10 phút. Thoát trình duyệt là việc quét dừng.

**Cách làm mới:**
- GitHub Actions tự quét mỗi ngày bằng tài khoản TCBS của chủ dự án.
- Kết quả được mã hoá rồi đưa lên repo.
- Một trang web tĩnh (GitHub Pages) tải về, giải mã và lọc ngay trên máy. Không phải chờ quét.
- Bot Telegram gửi danh sách mã khớp của các bộ lọc đã đánh dấu.

**Thành công nghĩa là:**
- Vào ngày giao dịch, khoảng 16h–17h, Telegram nhận danh sách mã khớp.
- Mở trang trên điện thoại thì vài giây sau đã lọc được, kể cả điều kiện MA tuần/tháng và chỉ số cơ bản.
- Không ai phải mở laptop.
- Mã gia hạn TCBS tự kéo dài. Khi hỏng, Telegram báo đăng nhập lại.

**Thất bại nếu, kể cả khi chạy được:**
- Mã bí mật, mã TCBS, chat id hay dữ liệu cá nhân lộ ra nhật ký Actions hoặc repo. Repo và nhật ký đều công khai.
- Dữ liệu TCBS đọc được khi không có mật khẩu.
- Mã gia hạn bị đốt mà không lưu được mã mới, khiến chuỗi gia hạn đứt.
- Hệ thống ngừng chạy mà không ai biết.
- Kết quả trên trang khác kết quả gửi Telegram cho cùng một bộ lọc và cùng phiên.
- Bộ lọc người dùng đã lưu ở bản cũ bị đổi nghĩa.

## 2. Dữ kiện đã kiểm chứng (15–16/12/2026)

**Đăng nhập TCBS qua OAuth đã chạy được từ GitHub.**
- Mã gia hạn **đổi mới sau mỗi lần dùng**; mã cũ chết ngay.
- Hạn của mã gia hạn luôn là khoảng 7 ngày kể từ lần gia hạn gần nhất. Hai lần chạy cho thấy hạn trượt từ 11:05:08 sang 11:07:17 ngày 23/12/2026.
- Mã truy cập sống 480 phút. Phạm vi `mcp:tcanalysis`, chỉ phân tích, không giao dịch.
- Cơ chế lưu mã gia hạn đã mã hoá trong repo (`spike/token-store.mjs`) đã chạy thật hai lần liên tiếp.
- **Chưa biết:** TCBS có giới hạn tổng thời gian đăng nhập (bắt đăng nhập lại sau N ngày dù vẫn gia hạn) hay không.

**`/token` trả HTTP 502 cho mọi mã bị từ chối**, nên không phân biệt được "mã chết" với "máy chủ lỗi". Vì vậy mỗi lần chạy chỉ thử **đúng một** mã, như spike đang làm.

**Độ trễ từ GitHub rất thất thường:**
- `getStockRatio`: 865 ms, 2.007 ms và 25.200 ms ở ba lần khác nhau.
- Nến: 444 ms, 11.356 ms và 13.675 ms.
- Gọi `getStockRatio` song song hai mã thì cả hai trả lỗi 500 (đã thấy trong đợt 2b).

**Quy mô:**
- Lọc thô theo giá trị giao dịch ≥ 0,5 tỉ/ngày (giá trị 22 phiên chia 22, lấy từ snapshot) còn khoảng 317 mã: HOSE 212, HNX 46, UPCOM 59.
- Toàn thị trường khoảng 1.600 mã.

**Trường dữ liệu TCBS** (mẫu FPT và VCB, 15/12):

| Công cụ | Trường dùng | Ghi chú |
|---|---|---|
| `getStockRatio` | `priceToEarning`, `priceToBook`, `valueBeforeEbitda`, `roe`, `profitGrowthAvarage`, `payableOnEquity` (tổng nợ/vốn chủ: FPT 31290/44039 = 0,71), `ebitOnInterest`, `netProfit` (lợi nhuận 4 quý gần nhất, tỉ đồng), `earningPerShare`, `revenue` | Có `loanOnDeposit` hoặc `badDebtPercentage` khác null nghĩa là ngân hàng |
| `getFinancialRatioForNonBank({ticker, yearly:0, fromYear})` | `roa`, `grossProfitMargin`, `postTaxMargin`, `debtOnEquity` (nợ vay/vốn chủ: FPT 0,4), `earningPerShare` (EPS 4 quý) | Mỗi phần tử là một quý, mới nhất đứng đầu |
| `getFinancialRatioForBank({ticker, yearly:0, fromYear})` | `roa`, `netInterestMargin`, `costToIncome`, `nonPerformingLoans`, `provisionOnNonPerformingLoans`, `loanOnDeposit`, `loanGrowth`, `earningPerShare` | Như trên |
| `getCashFlowForNonBank({ticker, yearly:0, fromYear})` | `fromSale` (dòng tiền kinh doanh, CFO), `investCost` (chi mua tài sản cố định, capex, số âm) | **Không dùng `freeCashFlow`**: số của FPT (10.142) lớn hơn cả CFO (2.098), nghĩa của trường này chưa rõ |
| `getDividendPaymentHistories({ticker, size})` | `exerciseDate` (dd/mm/yy), `cashDividendPercentage` (0,1 = 10% mệnh giá), `issueMethod` | Chỉ tính dòng `cash` |

**Giả định chưa kiểm chứng.** Task đầu tiên của kế hoạch là gọi thử thật từ GitHub để kiểm tra:
- `fromYear = năm nay − 1` trả đủ ít nhất 5 quý.
- `fromSale` và `investCost` tính bằng tỉ đồng.
- Công ty chứng khoán và bảo hiểm gọi `ForNonBank` có thể trả rỗng.

## 3. Phạm vi

**Có:**
1. GitHub Actions tự quét theo lịch: nến ngày, tuần và tháng mỗi phiên; chỉ số cơ bản mỗi tuần.
2. Dữ liệu mã hoá bằng mật khẩu và nằm ở nhánh `data`.
3. Trang lọc tĩnh trên GitHub Pages:
   - dùng lại bộ chỉ báo và bộ lọc của đợt 2b;
   - thêm được vào màn hình chính điện thoại;
   - nhớ dữ liệu lần trước.
4. Nhóm chỉ số cơ bản mở rộng (mục 6), lấy hoàn toàn từ TCBS.
5. Bộ lọc tự lưu (preset riêng), kèm xuất và nhập để chuyển giữa các máy.
6. Tin Telegram gửi kết quả của các bộ lọc được chọn, cùng các cảnh báo vận hành.
7. Định dạng số kiểu Việt Nam ở mọi nơi: giá 48.350; phần trăm +1,2%.

**Không làm (non-goals):**
- Nguồn ngoài TCBS (Vietcap và các nguồn khác).
- Các chỉ số TCBS không có hoặc khó lấy: CASA, CAR, ROIC, DCF.
- Tài khoản người dùng, đăng nhập trên trang, máy chủ riêng.
- Quét trong phiên, theo thời gian thực.
- Service worker và chạy offline hoàn toàn. Chỉ nhớ dữ liệu lần trước trong IndexedDB.
- 4 dashboard khác: để sau.

**Phản mục tiêu (anti-goals):**
- Không giả dạng TCBS. Trang ghi rõ đây là dự án cá nhân, không phải sản phẩm của TCBS.
- Không thêm thư viện npm vào phần chạy trên GitHub. Chỉ dùng Node 20 có sẵn: `fetch`, `crypto`, `zlib`.

## 4. Các cách đã cân nhắc

| Cách | Ưu | Nhược | Chọn |
|---|---|---|---|
| A. GitHub Actions quét + trang tĩnh + Telegram | Không cần laptop, không tốn lượt Claude, repo công khai được miễn phí phút chạy | Phụ thuộc lịch chạy của GitHub (trễ 10–30 phút, có thể bị tắt sau 60 ngày repo không hoạt động) | **Chọn** |
| B. Claude Desktop trên laptop chạy theo lịch | Không cần đăng nhập OAuth | Laptop phải bật lúc 16–19h, mà chủ dự án thường không bật | Loại |
| C. Giữ artifact, quét trong trình duyệt | Đã có sẵn | Phải mở trang và chờ; gắn với claude.ai, trong khi gói Pro sắp hết | Loại; giữ làm dự phòng |

**Chỗ đặt dữ liệu cho trang tải:**

| Cách | Chọn |
|---|---|
| Commit vào `main` | Loại: mỗi lần commit lại dựng lại Pages; lịch sử phình thêm vài MB mỗi ngày |
| GitHub Release, artifact của Actions | Loại: tải artifact cần đăng nhập; file của Release chuyển hướng sang máy chủ khác, chưa chắc cho phép trình duyệt tải (CORS) |
| **Nhánh `data`, mỗi lần chạy ghi đè thành đúng một commit, trang tải qua `raw.githubusercontent.com`** (máy chủ này cho phép CORS) | **Chọn**: không làm phình lịch sử, không dựng lại Pages |

## 5. Kiến trúc

```
GitHub Actions (theo lịch)                          Điện thoại / laptop
┌──────────────────────────────────┐                ┌───────────────────────────────┐
│ auth.mjs: gia hạn TCBS (1 mã)    │                │ Pages: index.html (tĩnh)      │
│  → đẩy ngay mã gia hạn mới       │                │  nhập mật khẩu (1 lần/máy)    │
│ scan.mjs: snapshot → lọc thô     │  nhánh data    │  tải manifest + gói dữ liệu   │
│  → nến D/W/M (+ cơ bản T7)       │ ─────────────▶ │  giải mã → screen() trên máy  │
│  → gói gzip + AES-GCM            │  raw.github…   │  preset riêng (localStorage)  │
│  → screen() các bộ lọc Telegram  │                └───────────────────────────────┘
│  → Telegram                      │ ─────────────▶ Telegram (chat riêng)
└──────────────────────────────────┘
```

**Bố cục repo** (mình chọn):
- `src/indicators/`, `src/screener/`: chép từ `tcbs-dashboard@f4bd16b`. Code thuần JS, chạy được cả trong Node lẫn trình duyệt. Từ nay chỉ phát triển tiếp ở repo này.
- `src/ui/`: chép từ 2b. Bỏ phần gọi MCP, thay bằng bộ tải dữ liệu (mục 8).
- `src/shared/`:
  - `crypto.js`: mã hoá và giải mã, dùng WebCrypto, chạy được ở cả Node lẫn trình duyệt.
  - `format.js`: định dạng số kiểu Việt Nam.
  - `fund.js`: tính chỉ số cơ bản từ dữ liệu thô TCBS.
- `scanner/`: phần chạy trên GitHub, gồm `auth.mjs`, `tcbs.mjs` (client MCP qua HTTP), `scan.mjs`, `telegram.mjs`, `token-store.mjs` (lấy từ spike).
- `config/telegram.json`: các bộ lọc gửi Telegram. File này công khai, chỉ chứa điều kiện lọc, không có dữ liệu cá nhân.
- `index.html`: trang lọc. `login.html` giữ nguyên, bổ sung mục 11.
- `test/`: dùng `node:test`. Kiểm thử đầu-cuối trên trình duyệt dùng Playwright có sẵn, kèm dữ liệu giả.
- Trang chạy thẳng bằng ES module. **Không cần bước build** cho Pages.

## 6. Chỉ số cơ bản

Mọi chỉ số đều thành **điều kiện `fund` có `metric`, `min`, `max`**, giống đợt 2b. Quy tắc giữ nguyên: null là không đạt; phải có ít nhất một đầu (min hoặc max).

**8 chỉ số cũ giữ nguyên mã `metric`**, để bộ lọc đã lưu không đổi nghĩa. Hai thay đổi:
- `de` đổi nhãn thành "Tổng nợ/Vốn chủ" cho đúng nghĩa. Nguồn và giá trị không đổi.
- `divYield` đổi **nguồn** sang tỉ suất tự tính trên thị giá (mục 6.4).
  - Ở 2b, `divYield` lấy từ trường `dividend` của `getStockRatio` (`client.js`, dòng 99). Chủ dự án đã nhận xét con số này không phản ánh cổ tức trên thị giá. Đổi nguồn là sửa lỗi, không phải đổi nghĩa.
  - Không bộ lọc mẫu nào của 2b dùng `divYield`; nó chỉ có ngưỡng mặc định ≥ 3.
  - Mã chưa có dữ liệu cổ tức thì `divYield` là null, tức không đạt, như mọi chỉ số khác. Mã đã tải đủ mà 365 ngày qua không trả cổ tức tiền mặt thì `divYield` = 0.

### 6.1 Định giá, hiệu quả, tăng trưởng (mọi doanh nghiệp)

| metric | Nhãn | Nguồn | Đơn vị |
|---|---|---|---|
| `pe`, `pb`, `roe`, `growth5y`, `ebitInt`, `capBn` | như 2b | như 2b | như 2b |
| `evEbitda` *(mới)* | EV/EBITDA | `getStockRatio.valueBeforeEbitda` | lần |
| `roa` *(mới)* | ROA | quý mới nhất, `roa`×100 (bank và non-bank) | % |
| `epsGrowth` *(mới)* | Tăng trưởng EPS cùng kỳ | `EPS4Q(quý mới nhất) / EPS4Q(cùng quý năm trước) − 1`, ×100; null nếu EPS năm trước ≤ 0 hoặc thiếu quý | % |

`epsGrowth` khác `growth5y`:
- `growth5y` là tăng trưởng lợi nhuận bình quân 5 năm.
- `epsGrowth` là tăng trưởng EPS của 4 quý gần nhất so với cùng kỳ năm trước.

### 6.2 Sức khoẻ tài chính và biên lợi nhuận (không áp dụng cho ngân hàng)

| metric | Nhãn | Nguồn | Đơn vị |
|---|---|---|---|
| `de` | Tổng nợ/Vốn chủ | `payableOnEquity` | lần |
| `debtEq` *(mới)* | Nợ vay/Vốn chủ | quý mới nhất, `debtOnEquity` | lần |
| `grossMargin` *(mới)* | Biên lợi nhuận gộp | `grossProfitMargin`×100 | % |
| `netMargin` *(mới)* | Biên lợi nhuận ròng | `postTaxMargin`×100 | % |

### 6.3 Dòng tiền (không áp dụng cho ngân hàng), tính trên 4 quý gần nhất

| metric | Nhãn | Công thức | Đơn vị |
|---|---|---|---|
| `cfo` | CFO 4 quý | Σ `fromSale` | tỉ đồng |
| `fcf` | FCF 4 quý | Σ (`fromSale` + `investCost`) | tỉ đồng |
| `cfoProfit` | CFO/Lợi nhuận | `cfo` / `getStockRatio.netProfit`; null nếu lợi nhuận ≤ 0 | lần |

Nếu thiếu bất kỳ quý nào trong 4 quý thì cả ba chỉ số là null. Không ngoại suy.

### 6.4 Cổ tức

`divYield` = (tổng `cashDividendPercentage` của các dòng `cash` có `exerciseDate` trong 365 ngày gần nhất) × 10.000 ÷ giá đóng cửa mới nhất × 100.
- Tính **trên trang và trong scanner lúc lọc**, lấy giá của phiên mới nhất. Nhờ vậy tỉ suất luôn theo thị giá hiện tại, dù lịch sử cổ tức chỉ tải mỗi tuần.
- Ví dụ FPT ngày 16/12/2026: hai lần 10% trong 365 ngày, tức 2.000 đ ÷ 48.350 = **4,1%**.

### 6.5 Ngân hàng

Doanh nghiệp không phải ngân hàng có các chỉ số này là null, nên điều kiện ngân hàng tự loại họ.

| metric | Nhãn | Nguồn | Đơn vị |
|---|---|---|---|
| `npl` | Nợ xấu (NPL) | `nonPerformingLoans`×100 | % |
| `coverage` | Bao phủ nợ xấu | `provisionOnNonPerformingLoans`×100 | % |
| `nim` | NIM | `netInterestMargin`×100 | % |
| `cir` | Chi phí/Thu nhập (CIR) | `costToIncome`×100 | % |
| `ldr` | Cho vay/Huy động (LDR) | `loanOnDeposit`×100 | % |
| `loanGrowth` | Tăng trưởng tín dụng | `loanGrowth`×100 | % |

### 6.6 Giao diện chỉ số

- Ô chọn chỉ số chia nhóm: Định giá · Hiệu quả · Tăng trưởng · Sức khoẻ tài chính · Dòng tiền · Cổ tức · Ngân hàng.
- Mỗi chỉ số có sẵn một ngưỡng mặc định hợp lý (mình chọn), ví dụ NPL ≤ 2, bao phủ ≥ 100, biên gộp ≥ 20, nợ vay/vốn chủ ≤ 1, CFO/lợi nhuận ≥ 0,8, FCF ≥ 0.
- Bảng chi tiết của mỗi mã hiện đủ nhóm chỉ số. Ngân hàng hiện nhóm ngân hàng; doanh nghiệp khác hiện nhóm biên lợi nhuận và dòng tiền.

**Hai bộ lọc mẫu mới** (mình đề xuất):
- **Ngân hàng chất lượng:** NPL ≤ 2; bao phủ ≥ 100; ROE ≥ 15; P/B ≤ 2; giá trên MA50.
- **Cổ tức tiền mặt bền:** tỉ suất cổ tức ≥ 5; CFO/lợi nhuận ≥ 0,8; FCF ≥ 0; nợ vay/vốn chủ ≤ 1.

## 7. Scanner trên GitHub

### 7.1 Lịch chạy

Giờ cron tính theo UTC, đã đổi sang giờ Việt Nam. Phút được lệch khỏi :00 vì GitHub hay trễ vào giờ chẵn.

| Lượt | Cron (UTC) | Giờ VN | Việc |
|---|---|---|---|
| Chính | `47 8 * * 1-5` | 15:47, thứ 2–6 | Quét nến D/W/M, gửi Telegram nếu dữ liệu đủ |
| Bù | `7 12 * * 1-5` | 19:07, thứ 2–6 | Nếu phiên hôm nay đã đủ và đã gửi Telegram: chỉ gia hạn mã rồi dừng. Nếu chưa: quét phần còn thiếu và gửi Telegram (ghi rõ số mã thiếu nếu vẫn chưa đủ) |
| Cơ bản | `23 2 * * 6` | 9:23 thứ 7 | Tải chỉ số cơ bản và lịch sử cổ tức cho mọi mã |
| Cơ bản bù | `23 2 * * 0` | 9:23 chủ nhật | Chỉ tải các mã còn thiếu hoặc có dữ liệu cũ hơn 6 ngày |

- Có thêm nút chạy tay (`workflow_dispatch`) với lựa chọn `daily`, `fund` hoặc `all`.
- Mọi lượt chạy dùng chung `concurrency: tcbs-token` và không huỷ lượt đang chạy, vì hai lượt chạy cùng lúc sẽ cùng tiêu một mã gia hạn.
- **Giới hạn của cơ chế chờ (mình chọn cách xử lý):** GitHub chỉ giữ **một** lượt đang chờ cho mỗi nhóm `concurrency`. Lượt chờ cũ hơn bị huỷ, kể cả khi đã đặt `cancel-in-progress: false`. Vì vậy:
  - Lượt `daily` dừng gọi thêm sau **3 tiếng** (15:47 + 3 tiếng = 18:47), để xong trước lượt bù 19:07.
  - Lượt `fund` và `all` dừng sau 5 tiếng. Lượt thứ 7 bắt đầu 9:23 nên xong muộn nhất 14:23, không chạm lượt nào khác.
  - Bấm chạy tay trong lúc một lượt đang chạy có thể thay chỗ lượt bù đang chờ. Chấp nhận được: lượt bù chỉ để vá chỗ thiếu, và ngày hôm sau lại quét đầy đủ.
  - Mỗi lượt ghi vào tóm tắt chạy là lượt bắt đầu đúng giờ hay bị trễ.
- **Ngày nghỉ lễ:** nếu phiên mới nhất của VNINDEX không phải hôm nay, lượt chính và lượt bù chỉ gia hạn mã, không quét, không gửi tin.
- **Thứ 7 và chủ nhật vẫn gia hạn mã.** Như vậy không có khoảng hở nào quá 7 ngày, kể cả khi nghỉ lễ dài.

### 7.2 Gia hạn mã và lưu mã: bước riêng, đẩy lên ngay

**Bước 1: `auth.mjs`**, giữ nguyên logic chọn mã của spike:
- `useSecret = !saved || saved.seed !== fingerprint(secret)`;
- thử đúng một mã;
- thiếu `TOKEN_KEY` thì dừng trước khi gia hạn, để không đốt mã.

Sau khi gia hạn xong:
- Mã gia hạn mới được ghi vào `state/tcbs-token.enc`.
- Mã truy cập được ghi vào một file trong `$RUNNER_TEMP`. File này không vào repo, không in ra nhật ký, và được che bằng `::add-mask::`.

**Bước 2:** đẩy ngay `state/tcbs-token.enc` lên nhánh `data`, **trước khi quét**. Quét có hỏng hay bị huỷ thì mã mới vẫn đã được lưu.

**Bước 3: `scan.mjs`** đọc mã truy cập từ file. Mã sống 480 phút, dài hơn giới hạn 6 tiếng của một lượt chạy.

**Chuyển mã từ chỗ cũ (một lần):** lần đầu nhánh `data` chưa có file mã, `auth.mjs` đọc `state/tcbs-token.enc` trên `main`. Sau khi chạy ổn, xoá file đó khỏi `main` và xoá workflow spike.

### 7.3 Nhánh `data`

- **Mỗi lần đẩy:** lấy cây file hiện tại của nhánh, sửa các file cần sửa, tạo **một commit không có cha**, rồi `push --force` lên nhánh. Thử lại tối đa 4 lần.
- **Nội dung nhánh:**
  - `state/tcbs-token.enc`;
  - `manifest.json`: không mã hoá, xem mục 9;
  - `d.bin`: nến ngày;
  - `wm.bin`: nến tuần và tháng;
  - `f.bin`: chỉ số cơ bản và cổ tức.
- Dù chỉ quét được một phần, tiến độ vẫn được lưu. Lượt sau tiếp tục từ chỗ dừng (mục 7.4).

### 7.4 Quét nến hằng ngày

1. Lấy nến ngày VNINDEX để xác định phiên. Dùng `resolveSession` của 2b.
2. Lấy snapshot của HOSE, HNX và UPCOM.
3. **Tập mã quét:** cổ phiếu có giá trị thô `val/22 ≥ 0,25 tỉ/ngày`. Ngưỡng này ứng với mức "giá trị GD tối thiểu" 0,5 tỉ trên trang, nên ô đó trên trang không cho nhập dưới 0,5. Số mã ước khoảng 400–500; con số thật được ghi vào manifest và tóm tắt lượt chạy.
4. Với mỗi mã, tải nến D, W và M, mỗi khung 250 nến. Chạy **4 luồng song song**, giống tham số của 2b.
   - Lỗi có thể thử lại thì dùng lại `runQueue` của 2b.
   - Gặp 25 lỗi liên tiếp thì dừng sớm.
5. **Chạy tiếp:**
   - Lượt bù lấy dữ liệu đã có của phiên hôm nay từ gói cũ trên nhánh `data`.
   - Mã đã có đủ D/W/M của phiên hôm nay thì không tải lại.
6. **Giới hạn thời gian:** hết hạn mức (3 tiếng với `daily`, 5 tiếng với `fund` và `all`, xem 7.1) thì ngừng gọi thêm, đóng gói phần đã có, rồi đẩy lên.
7. **Ước tính khoảng 1.400 lời gọi mỗi phiên.**
   - Lúc TCBS trả lời nhanh (1–2 giây mỗi lời gọi): khoảng 10–15 phút.
   - Lúc chậm như lần đo 25 giây: có thể tới 2–3 tiếng.
   - Cả hai trường hợp đều trong giới hạn 6 tiếng. Nếu thực tế hay quá 1 tiếng, phase sau sẽ chỉ tải W/M mỗi tuần và tự cập nhật nến cuối từ nến ngày (ghi lại, chưa làm).

### 7.5 Quét chỉ số cơ bản hằng tuần

Với mỗi mã trong tập quét, chạy **2 luồng song song** vì `getStockRatio` nhạy với gọi đồng thời:
1. `getStockRatio`: từ kết quả biết mã đó có phải ngân hàng không.
2. Ngân hàng gọi `getFinancialRatioForBank`; doanh nghiệp khác gọi `getFinancialRatioForNonBank` và `getCashFlowForNonBank`.
   - Cả hai đều truyền `yearly: 0` và `fromYear = năm nay − 1`.
3. `getDividendPaymentHistories` với `size: 10`.

Ghi chú:
- Khoảng 4 lời gọi mỗi mã, tổng khoảng 1.600–2.000 lời gọi.
- Lượt này chạy cuối tuần, không bị ép giờ.
- `f.bin` chỉ lưu **giá trị đã tính sẵn** của các metric ở mục 6, kèm danh sách cổ tức tiền mặt dạng `{date, pct}` và thời điểm tải. Không lưu toàn bộ JSON thô.

### 7.6 Client MCP trên Node (`scanner/tcbs.mjs`)

- Gửi JSON-RPC qua HTTP tới `https://mcp.tcbs.com.vn/mcp/tcinvest/`, kèm `Authorization: Bearer`: `initialize`, rồi `tools/call`. Spike đã chạy cách này.
- Trả về dữ liệu đúng **hình dạng như client 2b** (`snapshot`, `candles`, `ratio`, cùng các hàm mới), để `scan` và `screen` dùng lại không phải sửa.
- Mỗi lời gọi có thời hạn chờ 60 giây; quá hạn tính là lỗi có thể thử lại.

## 8. Trang lọc (GitHub Pages)

### 8.1 Mở trang

1. Hiện ngay dữ liệu lần trước đã nhớ trong IndexedDB, nếu có, kèm nhãn phiên.
2. Tải `manifest.json` từ `https://raw.githubusercontent.com/nadhnyuh/bo-loc-co-phieu/data/manifest.json`, thêm tham số chống cache.
3. Nếu manifest mới hơn dữ liệu đang có, tải `d.bin` và `f.bin`. Chỉ tải `wm.bin` khi có điều kiện đang bật dùng khung tuần/tháng (theo `unitsNeeded`).
4. Giải mã, dựng đối tượng `Dataset` **cùng hình dạng như 2b**, rồi gọi `screen()` của 2b như cũ.
5. Nút "Quét" và "Quét lại" đổi thành **"Tải dữ liệu mới"**. Trang không gọi TCBS.

### 8.2 Mật khẩu

- Lần đầu trên mỗi máy, trang hỏi mật khẩu dữ liệu.
- Trang tạo khoá bằng PBKDF2-SHA256, 600.000 vòng, với `salt` lấy từ manifest. Khoá được lưu vào IndexedDB dưới dạng **CryptoKey không xuất được**: trang không lưu mật khẩu, chỉ lưu khoá.
- Sai mật khẩu, hoặc mật khẩu đã đổi, thì giải mã báo lỗi. Trang hỏi lại mật khẩu, không xoá dữ liệu cũ.
- Có nút "Quên mật khẩu trên máy này".

### 8.3 Nhãn độ mới và cảnh báo

- Nhãn phiên: "Dữ liệu phiên 16/12/2026 · cập nhật 16:12".
- Dữ liệu cũ hơn phiên giao dịch gần nhất quá 1 ngày làm việc thì hiện băng cảnh báo vàng: "Dữ liệu chưa được cập nhật — có thể GitHub đã dừng lịch chạy hoặc mất kết nối TCBS", kèm link tới trang Actions.
- Dữ liệu cơ bản cũ hơn 9 ngày thì ghi chú ở các cột cơ bản.

### 8.4 Bộ lọc tự lưu

- Nút "Lưu bộ lọc": đặt tên, lưu điều kiện và mức lọc cơ bản (sàn, giá trị tối thiểu) vào `localStorage`.
- Danh sách bộ lọc gồm bộ lọc mẫu (đánh dấu "mẫu") và bộ lọc riêng. Bộ lọc riêng đổi tên và xoá được; bộ lọc mẫu thì không.
- **Xuất:** chép một đoạn JSON các bộ lọc riêng. **Nhập:** dán đoạn JSON đó vào, kiểm tra từng bộ lọc bằng `validateCondition` của 2b, bỏ bộ lọc hỏng và báo số đã bỏ.
- **Gửi Telegram:** đánh dấu những bộ lọc muốn nhận tin. Trang tạo nội dung cho `config/telegram.json`, kèm nút "Chép" và nút "Mở GitHub để dán" (mở link sửa file trên github.com, dùng được trên điện thoại). Lý do: GitHub không đọc được `localStorage` trên điện thoại.

### 8.5 Thêm vào màn hình chính

- Có `manifest.webmanifest` và icon chung chung, không dùng logo TCBS.
- Giao diện điện thoại rộng 390 px không bị tràn ngang, như 2b đã kiểm.

## 9. Định dạng gói dữ liệu

**`manifest.json`** (không mã hoá, không có gì nhạy cảm):

```json
{ "v": 1, "session": "2026-12-16", "closed": true, "scannedAt": 1797360000000,
  "universe": 452, "loaded": 450, "fundAt": 1797000000000, "fundLoaded": 447,
  "kdf": { "salt": "<base64>", "iter": 600000 }, "check": "<base64>",
  "files": { "d": { "bytes": 1200000 }, "wm": { "bytes": 1500000 }, "f": { "bytes": 90000 } },
  "telegramSentFor": "2026-12-16" }
```

**Mỗi file `.bin`:** byte phiên bản (1), 12 byte IV ngẫu nhiên, rồi phần mã hoá AES-256-GCM của `gzip(JSON)`.
- Nén trước, mã hoá sau. Dữ liệu đã mã hoá thì không nén được nữa.
- Chuỗi nén dùng chung cho cả hai bên: Node dùng `zlib`, trình duyệt dùng `DecompressionStream('gzip')`.

**`check`:** bản mã hoá của chuỗi cố định `"bo-loc-ok"`.
- Trang dùng nó để thử mật khẩu trước khi tải gói lớn.
- Scanner dùng nó để biết mật khẩu có đổi không.

**`salt`:** giữ nguyên chừng nào mật khẩu không đổi, nhờ đó khoá đã nhớ trên điện thoại vẫn dùng được. Mỗi lượt chạy, scanner thử `check` với mật khẩu hiện tại:
- giải được thì giữ `salt`;
- không giải được (người dùng đã đổi mật khẩu) thì scanner **không đọc được dữ liệu cũ**, vì không có mật khẩu cũ. Cách xử lý (mình chọn):
  - Tạo `salt` mới và coi gói cũ là rỗng.
  - Lượt chạy đó tự chuyển sang chế độ `all`: quét lại nến rồi đến chỉ số cơ bản. Phần nào chưa kịp xong thì lượt sau chạy tiếp như mục 7.4.
  - Gửi Telegram: "Đã đổi mật khẩu dữ liệu — mỗi máy cần nhập mật khẩu mới".
  - Không thêm secret mật khẩu cũ: thêm việc cho người dùng mà chỉ đỡ được một lần quét lại.
- Gói `.bin` không giải được dù `check` giải được (file hỏng) cũng coi là rỗng và quét lại phần đó.

**JSON bên trong `d.bin`:** `{ market, stocks: [{ t, ex, avgrs, mc, d: Series }] }`.
- `Series` giống 2b, nhưng lưu dạng mảng cột gọn: ngày là chuỗi `YYYY-MM-DD`, các cột còn lại là mảng số.
- `wm.bin` có dạng tương tự, với `w` và `m`.
- `f.bin` có dạng `{ t: { metric: value, …, div: [{date, pct}], at } }`.

**Dung lượng ước tính:** khoảng 450 mã × 250 nến × 3 khung. Sau khi nén, mỗi phiên khoảng 2–4 MB, phần lớn nằm ở `wm.bin`, file chỉ tải khi cần.

## 10. Telegram

**Gửi khi:**
- lượt chính có dữ liệu đủ: `loaded / universe ≥ 98%`; hoặc
- lượt bù, nếu hôm đó chưa gửi.

Mỗi phiên chỉ gửi một lần; `telegramSentFor` trong manifest dùng để ghi nhớ việc này.

**Cấu trúc `config/telegram.json`** (mình chọn): mỗi bộ lọc được **chép nguyên** vào file, không tham chiếu theo tên. Nhờ vậy bộ lọc riêng của người dùng cũng gửi được, và tên bộ lọc mẫu có đổi về sau cũng không làm hỏng file.

```json
{ "v": 1, "presets": [
  { "name": "Breakout T+", "base": { "exchanges": ["HOSE","HNX","UPCOM"], "minValueBn": 0.5 },
    "conditions": [ { "type": "breakHL", "...": "..." } ] } ] }
```

- `base` và `conditions` có đúng dạng `serializeState` của 2b (`persist.js`), tức dạng trang lưu trong `localStorage`.
- Scanner kiểm từng bộ lọc bằng `normalizeCondition` và `validateCondition`. Bộ lọc hỏng bị bỏ qua, ghi `::warning::` (không in nội dung) và thêm một dòng vào tin Telegram: "Bỏ qua bộ lọc «tên»: cấu hình lỗi".
- File thiếu hoặc JSON hỏng thì dùng hai bộ lọc mặc định có sẵn trong code.

**Nội dung:** mỗi bộ lọc trong `config/telegram.json` là một tin. Scanner chạy chính `screen()` mà trang dùng, trên đúng gói vừa đóng.

```
📊 Breakout T+ — 7 mã khớp (phiên 16/12/2026)
FPT  48.350  +1,2%  RSI 62  KL ×1,8
HPG  27.100  +3,4%  RSI 68  KL ×2,3
…
(+ 3 mã khác)
Mở bộ lọc: https://nadhnyuh.github.io/bo-loc-co-phieu/
```

- Tối đa 15 mã, xếp theo thứ tự của bảng kết quả trên trang.
- **Chỉ số chính** ở cuối mỗi dòng (mình chọn):
  - bộ lọc có điều kiện cơ bản: giá trị của điều kiện cơ bản đầu tiên, ví dụ `ROE 26,2%`;
  - không có: tỉ lệ khối lượng so với trung bình 20 phiên (`KL ×1,8`).
- Không có mã nào khớp thì gửi một dòng: "Breakout T+ — không có mã nào khớp".
- Định dạng số theo `vi-VN`: giá có dấu chấm ngăn hàng nghìn, phần thập phân dùng dấu phẩy.
- Dữ liệu chưa đủ thì thêm dòng "⚠️ Thiếu dữ liệu 12/452 mã".

**Mặc định của `config/telegram.json`:** Breakout T+ và Tăng trưởng chất lượng. Người dùng đổi được qua trang (mục 8.4).

**Cảnh báo vận hành** (gửi vào cùng chat):
- Gia hạn TCBS thất bại: "Mất kết nối TCBS — mở login.html đăng nhập lại, rồi cập nhật secret TCBS_REFRESH_TOKEN", kèm link.
- Hạn mã gia hạn còn dưới 2 ngày. Điều này chỉ xảy ra nếu TCBS có giới hạn tổng thời gian đăng nhập; cảnh báo này để phát hiện giới hạn đó.
- Thiếu secret `DATA_PASSPHRASE` hoặc `TOKEN_KEY`.
- Lượt bù kết thúc mà dữ liệu vẫn chưa đủ.
- Không gửi được tin Telegram thì chỉ ghi `::warning::`, không làm hỏng lượt chạy.

Chat id lấy từ secret `TELEGRAM_CHAT_ID`. Nếu thiếu, dò bằng `getUpdates` như spike và không in id ra nhật ký.

## 11. Bí mật và an toàn

**Secrets trên GitHub:**

| Secret | Trạng thái |
|---|---|
| `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`, `TOKEN_KEY` | Đã có |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Đã có. Bot token phải là **mã mới sau `/revoke`**: mã cũ đã lộ trong cuộc trò chuyện |
| `DATA_PASSPHRASE` | **Mới** |

**`DATA_PASSPHRASE`:**
- `login.html` tạo gợi ý ngẫu nhiên dạng `xxxx-xxxx-xxxx-xxxx`, khoảng 80 bit, dùng bảng chữ cái không có ký tự dễ nhầm.
- Mật khẩu dưới 12 ký tự thì scanner từ chối chạy.

**Nhật ký Actions công khai:**
- Mọi secret, mã truy cập và mã gia hạn đều được `::add-mask::` trước khi dùng.
- Không in chat id, nội dung JSON của TCBS hay danh sách mã khớp ra nhật ký.
- Tóm tắt lượt chạy chỉ có số đếm, thời gian, và tình trạng OK hoặc lỗi.

**Dữ liệu:**
- Trên repo chỉ có bản đã mã hoá.
- `manifest.json` chỉ có số đếm, ngày và thông số tạo khoá.
- `config/telegram.json` công khai, chỉ chứa điều kiện lọc.

**Lưu ý cho chủ dự án:**
- Mã hoá là cách giảm rủi ro so với điều khoản của TCBS, chứ không phải bản xác nhận là được phép. Mình **chưa đọc được điều khoản TCBS**.
- Đưa mật khẩu cho bạn bè nghĩa là chia sẻ dữ liệu TCBS cho họ. Việc đó do chủ dự án quyết định.

**Quy tắc 60 ngày của GitHub:** repo công khai không có hoạt động trong 60 ngày thì lịch chạy bị tắt ([tài liệu GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)). Chưa rõ commit của bot trên nhánh khác `main` có được tính là hoạt động không. Biện pháp:
- Khi commit cuối trên `main` đã quá 45 ngày, workflow tự tạo một commit rỗng "giữ lịch chạy" trên `main` bằng `GITHUB_TOKEN`.
  - **Chưa chắc** commit do `GITHUB_TOKEN` tạo có được tính là hoạt động hay không. Đây là cách rẻ, không cần thêm secret, nên vẫn làm.
- **Lớp bảo đảm là người dùng:** commit cuối của người dùng trên `main` đã quá 50 ngày thì Telegram nhắc: "Mở bộ lọc, bấm Gửi Telegram rồi lưu file cấu hình (hoặc sửa một dòng README) để GitHub không tắt lịch chạy".
  - Một lần sửa tay trên điện thoại chắc chắn được tính là hoạt động.
  - Không dùng PAT: thêm một secret có quyền rộng chỉ để giữ lịch thì không đáng.
- Băng cảnh báo trên trang (mục 8.3) là lớp báo cuối, khi lịch chạy đã bị tắt và không còn lượt nào gửi được Telegram.

**Quyền của workflow:** chỉ `contents: write`. Không dùng action bên thứ ba nào ngoài `actions/checkout` và `actions/setup-node`.

## 12. Kiểm thử

**Kiểm thử đơn vị, chạy bằng `node --test`:**
- `fund.js`: mỗi metric ở mục 6 có ca bình thường, ca thiếu quý cho kết quả null, ca lợi nhuận ≤ 0 cho kết quả null, và ca ngân hàng/không phải ngân hàng. Dùng số thật của FPT/VCB ở mục 2.
- Cổ tức: ví dụ FPT phải ra 4,1%. Thêm ca ngày đúng ranh giới 365 ngày và ca có dòng không phải tiền mặt.
- `crypto.js`: mã hoá rồi giải mã ra đúng; sai khoá phải báo lỗi; nén cộng mã hoá ra đúng định dạng byte; bản mã do Node tạo phải giải được bằng WebCrypto.
- Định dạng số: 48350 → "48.350"; 1,23 → "+1,2%".
- Đọc tham số lịch chạy: ngày nghỉ lễ, lượt bù khi đã đủ, chạy tiếp từ gói cũ.
- Bộ lọc đã lưu ở bản 2b vẫn đọc được và giữ nguyên nghĩa.
- Telegram: định dạng tin, giới hạn 15 mã, ca không có mã nào khớp, thứ tự giống trang.

**Scanner với TCBS giả:** dựng lại mô hình mock của spike.
- Mỗi mã gia hạn chỉ dùng được một lần, bị từ chối thì trả 502.
- Kiểm: lượt đầu chạy; lượt bù; đổi mật khẩu; quét bị dừng giữa chừng rồi lượt sau chạy tiếp; quá giới hạn thời gian; mã chết thì gửi cảnh báo.

**Đầu-cuối trên trình duyệt (Playwright):**
- mở trang với gói giả, nhập mật khẩu, lọc;
- tải `wm.bin` theo nhu cầu;
- lưu, xuất và nhập bộ lọc;
- màn hình 390 px.

**Chạy thật trên GitHub:** đây là bước nghiệm thu, không phải kiểm thử tự động.
- Một lượt `all` chạy tay.
- Theo dõi 3 ngày giao dịch liên tiếp và một cuối tuần.

## 13. Phần để người làm tự quyết

- Cách chia file trong `src/ui/` khi thay phần dữ liệu.
- Cách gọn nhất để lưu `Series` trong gói.
- Chọn icon.
- Câu chữ chi tiết của các thông báo, miễn đúng tinh thần ở trên.
- Thứ tự cột của các chỉ số mới trong bảng.
