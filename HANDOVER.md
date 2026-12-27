# HANDOVER — phần chi tiết (đọc `AGENTS.md` trước)

Dành cho bất kỳ trợ lý AI hay người nào tiếp quản. **Đọc `AGENTS.md` trước**; file này là phần chi tiết, tra mục nào cần mục đó. Tính năng: `FEATURES.md`. Vì sao quyết như vậy: `docs/quyet-dinh.md`. **Bản đồ "thấy gì trên trang → mở file nào", việc còn lại và câu lệnh giao việc: `docs/ban-giao.md`.** Lịch sử chi tiết ở `docs/tien-do.md`, vận hành ở `docs/van-hanh.md`, **khi có gì hỏng: `docs/cuu-ho.md`**.

Cập nhật lần cuối: 24/12/2026.

## 1. Dự án là gì

Bộ lọc cổ phiếu Việt Nam cho nhà đầu tư cá nhân, chạy trên điện thoại.

- Máy quét (`scanner/*.mjs`) chạy trên GitHub Actions, lấy dữ liệu **chỉ từ TCBS**, mã hoá rồi ghi vào nhánh `data`.
- Trang lọc tĩnh (GitHub Pages: https://nadhnyuh.github.io/bo-loc-co-phieu/) tải gói đã mã hoá, giải mã bằng mật khẩu người dùng nhập, lọc ngay trên trình duyệt.
- Telegram chỉ dùng để báo sự cố vận hành (hỏng đăng nhập, quét lỗi…), không gửi kết quả bộ lọc.

```
TCBS API → scanner (Actions) → nhánh data (*.bin AES-GCM) → index.html (Pages, giải mã trên máy) 
                                  └→ Telegram (chỉ báo sự cố)
```

## 2. Lệnh

```bash
npm test                      # node --test test/unit/*.test.js (24/12/2026: 1129 pass / 0 fail)
npm run e2e -- --trace off    # Playwright, test/e2e/run.mjs (24/12/2026: 87/87)
E2E_SHARD=1/4 npm run e2e     # chỉ chạy 1/4 số kịch bản; mở 4 tiến trình 1/4…4/4 cùng lúc cho nhanh
```

Không có bước build. Node ES modules thuần, không framework.

## 3. Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `scanner/` | auth, tcbs (gọi API), daily (nến), fundscan (cơ bản), package (đóng gói + mã hoá), gitdata (đọc/ghi nhánh data), telegram, token-store, schedule, run (điểm vào) |
| `src/data/` | parse, queue, session (tải và giải mã gói trên trang) |
| `src/indicators/indicators.js` | SMA/EMA/WMA/VWMA, RSI, MACD… |
| `src/screener/` | `model.js` (loại điều kiện, mặc định, kiểm hợp lệ, bộ lọc mẫu), `evaluate.js` (chấm từng mã), `rank.js`, `comment.js` (nhận xét) |
| `src/shared/` | crypto, fund (chỉ số cơ bản), foreign (khối ngoại), state-own (sở hữu nhà nước ước tính), format, pack, passgen |
| `src/ui/` | `main.js`, `view.js` (giao diện, nhãn, ghi chú), `persist.js` (lưu bộ lọc), presets, merge/sync/sync-ui (đồng bộ Gist), copy, loader |
| `src/dash/` | hàm tính thuần: stats, ticker, watch, portfolio, sector, `score.js` (chấm 3 điểm), `flags.js` (cờ rủi ro), `score-filter.js` (lọc theo điểm), `market.js` (P/E thị trường, độ rộng, dòng tiền phiên), `journal.js` (đọc nhật ký) |
| `src/ui/journal-ui.js`, `viewport-shift.js` | mục Nhật ký tín hiệu trong tab Lọc; bù khung trang bị lệch khi đóng bàn phím iPhone |
| `src/ui/scroller.js`, `number-input.js` | chỗ cuộn của trang (điện thoại là `#page`, máy tính là cả trang); tự chấm hàng nghìn khi gõ số (`groupTyped` trong `portfolio.js`) |
| `src/ui/shell.js`, `tabs.js` | khung 5 tab, địa chỉ `#loc #ma/FPT #theo-doi #danh-muc #nganh`, `ctx` dùng chung cho các tab |
| `src/ui/dash-*.js`, `charts.js`, `personal.js`, `personal-sync.js` | vẽ từng tab, biểu đồ SVG, dữ liệu riêng trên máy và đồng bộ mã hoá của nó |
| `styles.css`, `fonts/` | toàn bộ CSS (biến màu ở đầu file), font Be Vietnam Pro (giấy phép OFL) |
| `test/unit/` | 72 file test; `test/helpers/fake-git.mjs` |
| `test/e2e/` | `run.mjs`, `make-fixture.mjs` (dữ liệu giả) |
| `.github/workflows/scan.yml` | workflow "Quet co phieu" |
| `.github/workflows/test.yml` | workflow "Kiem tra code": unit + e2e khi đẩy code, không dùng secret |

## 4. Workflow và secret

- Lịch (giờ VN): 15:05 thứ 2–6 quét nến (cron đặt 14:07 vì GitHub hay trễ 35–50 phút, bước chờ trong `scan.yml` giữ tới 15:05); 19:07 quét bù; 9:23 thứ 7 quét cơ bản; 9:23 chủ nhật bù cơ bản nếu thiếu.
- Chạy tay: Actions → "Quet co phieu" → `mode` = `daily` / `fund` / `all`; `rotate_data` = đổi mật khẩu gói.
- Secret (chỉ tên, **không bao giờ** ghi giá trị vào repo/log/chat): `DATA_PASSPHRASE`, `TCBS_CLIENT_ID`, `TCBS_CLIENT_SECRET`, `TCBS_REFRESH_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TOKEN_KEY`.
- Mã TCBS tự gia hạn mỗi lượt. Gia hạn hỏng → chủ dự án đăng nhập lại ở `login.html`, cập nhật 3 secret TCBS. Không đổi `TOKEN_KEY`.

## 5. Quy tắc bắt buộc (vi phạm = hỏng dự án)

1. **Repo và log Actions công khai.** Không in token, mật khẩu, chat id, dữ liệu cá nhân. Không in tên công ty, ngành hay bất kỳ dữ liệu TCBS nào ra `console`/log. Giá trị nhạy cảm trong Actions dùng `::add-mask::`.
2. **Dữ liệu TCBS chỉ vào DOM qua `textContent`/`title`** (helper `h()` trong `view.js`). Không dùng `innerHTML` với dữ liệu.
3. **Dữ liệu trên nhánh `data` luôn mã hoá.** Không commit dữ liệu thô. Không tìm cách lấy hay giải mã bằng `DATA_PASSPHRASE`/`TOKEN_KEY`.
4. **Tương thích bộ lọc đã lưu:** loại điều kiện mới và chỉ số mới (`FUND_METRICS`) chỉ **thêm vào cuối**, không đổi thứ tự, không đổi tên. Không sửa `PRESETS` (bộ lọc mẫu) nếu chủ dự án chưa duyệt (người dùng sửa bộ mẫu trên trang thì lưu riêng, không đụng `PRESETS`). Bộ lọc cũ phải cho kết quả y như trước.
5. **Chỉ dùng nguồn TCBS.** Trang ghi rõ không phải sản phẩm TCBS; không bắt chước thương hiệu TCBS. Không nêu tên nhà đầu tư huyền thoại có thật.
6. **Quy trình:** làm trên nhánh mới → `npm test` + e2e đạt → đẩy nhánh → **hỏi chủ dự án trước khi gộp/đẩy vào `main`** hay chạy workflow.
7. **Danh mục và danh sách theo dõi là dữ liệu riêng**, nằm trong `localStorage` khoá `bo-loc:personal:v1` và file sao lưu do người dùng tự xuất. Ngoại lệ duy nhất: người dùng tự bật đồng bộ thì bản **đã mã hoá trên máy** nằm ở tệp `bo-loc-rieng.enc` trong Gist của họ (`src/ui/personal-sync.js`). Không bao giờ gửi bản chưa mã hoá đi đâu; không đưa vào repo, file bộ lọc, cấu hình Telegram hay `console`.
8. Màu chỉ khai ở biến CSS đầu `styles.css`; `contrast4d.test.js` kiểm độ tương phản, thêm cặp màu mới thì thêm vào `PAIRS`.
9. Sau mỗi thay đổi: thêm một dòng vào mục 8 "Nhật ký bàn giao" bên dưới, cập nhật `FEATURES.md` nếu thêm/đổi tính năng.

## 6. Cách thêm một loại điều kiện mới (mẫu: commit `44b8ca3` foreignPct)

1. `src/screener/model.js`: thêm vào **cuối** `UNITS_BY_TYPE` (khung D/W/M cho phép, `[]` nếu không có khung); giá trị mặc định trong `DEFAULTS`; kiểm hợp lệ trong `validateCondition` (thêm `case`); nếu cần nhiều nến thì `barsNeeded`.
2. `src/screener/evaluate.js`: nhánh tính `v` và đạt/không; thiếu số liệu → "thiếu dữ liệu", không ném lỗi.
3. `src/ui/view.js`: `TYPE_LABELS` (thêm cuối), ô nhập trong `SCHEMA`, câu mô tả trong `describeCondition`, tên cột trong `condLabel`, ghi chú dòng trong `rowNote` nếu cần, thêm vào `PCT_TYPES` nếu đơn vị %.
4. `src/ui/persist.js`: nhãn dùng khi đặt tên bộ lọc.
5. Test: file `test/unit/<ten>.test.js` mới; cập nhật thứ tự loại trong `test/unit/view.test.js`; thêm ca e2e trong `test/e2e/run.mjs` (và dữ liệu giả ở `make-fixture.mjs` nếu cần).

Chỉ số cơ bản mới (dạng `fund`): tính ở `src/shared/fund.js` (máy quét), thêm vào cuối `FUND_METRICS`, mặc định trong `FUND_DEFAULT_ENDS`, nhóm trong `FUND_GROUPS`, nhãn/đơn vị trong `FUND_INFO` (`view.js`). Số liệu chỉ có sau lượt quét `fund` kế tiếp.

## 7. Trạng thái và việc tiếp theo

**Khung điện thoại (dưới 1000 px):** `body` đứng yên, chỉ `#page` cuộn, hai thanh nằm ngoài vùng cuộn. Lý do: video của chủ dự án (Chrome trên iPhone) cho thấy hai thanh trôi mỗi khi Chrome thu/mở thanh của nó lúc cuộn cả trang. Đừng quay lại `position:sticky/fixed` trên trang cuộn, đừng dùng `window.scrollTo`/`scrollY` để đọc hay đặt vị trí; dùng `scroller()`. Máy ảo ở đây không có Safari/WebKit nên chỉ iPhone thật mới xác nhận được.

Đã xong: xem `FEATURES.md`. Kế hoạch và đặc tả dashboard: `docs/ke-hoach-dashboard.md`.

Chưa kiểm / còn mở:
- Chủ dự án đã dùng tab Mã và Danh mục trên iPhone; giá trị thị trường trong Danh mục khớp app TCBS (22/12). Khung cuộn mới đã được chủ dự án thử trên iPhone, ổn (23/12). Chưa thử với dữ liệu thật: lọc theo điểm, hai bộ mẫu mới, ghi cổ tức.
- Chuyển sàn HNX → HOSE: phải xem lại sau phiên 24/12 và 28/12/2026 (`docs/van-hanh.md` mục 14).
- Chưa có bằng chứng bộ lọc chọn mã tốt hơn ngẫu nhiên. Nhật ký tín hiệu đã ghi và xem được trong tab Lọc, nhưng chỉ ghi **bộ mẫu** (`PRESETS`), không ghi bộ người dùng tự tạo vì các bộ đó nằm trên máy họ. Đừng chỉnh ngưỡng hay chọn "bộ tốt nhất" theo nhật ký khi chưa có ít nhất 6–12 tháng: 40 phiên chỉ tương đương 2–3 mẫu độc lập cho khung 20 phiên.
- Cảnh báo Telegram cho mã đang giữ/theo dõi: chủ dự án đã quyết không làm; chỉ giữ tin vận hành máy quét.
- Điều khoản dữ liệu TCBS chưa kiểm; quy định T+2/biên độ chưa kiểm lại.
- Đồng bộ Gist (3d) chưa thử với GitHub thật.

Hoãn / để sau: 3c (thử bộ lọc trên trình duyệt), nén `d.bin`, ghim action theo SHA. TCBS không có CASA, CAR, DCF; ROIC cũng không có sẵn nhưng máy quét tự tính (FEATURES.md mục 3).

Lỗi nhỏ đã biết (không chặn): trang lọc có thể chớp hàng cũ trước khi hiện dữ liệu mới; manifest chưa có mã kiểm từng file; có thể nhận trùng tin báo gia hạn hỏng; bỏ qua bước quét thì không có cảnh báo Telegram riêng; chưa biết hành vi khi job chạm hạn thời gian.

Không làm: tổng điểm, xếp "Top mã", giá mục tiêu, xác suất thắng.

## 8. Nhật ký bàn giao (mới nhất ở trên, mỗi thay đổi 1–3 dòng)

- **27/12/2026** (nhánh `pe-lich-su-va-fix-ui`, chủ dự án duyệt triển khai và gộp thẳng) — Lịch sử P/E thị trường: lưu `d.market.peHist` mỗi phiên đóng cửa (kế thừa `dOld` + chỉ đọc `journal.bin` làm nền, tối đa 500 phiên) và vẽ biểu đồ SVG `peHistoryChart` kèm đường trung bình kỳ ở thẻ Thị trường chung tab Ngành (`scanner/daily.mjs`, `scanner/run.mjs`, `src/shared/pack.js`, `src/ui/loader.js`, `src/dash/market.js`, `src/ui/charts.js`, `src/ui/dash-sector.js`). Tab Ngành: bỏ hẳn mục "Dòng tiền phiên"; sửa RRG ngành tránh 2 đường trục tâm 100 và gắn số thứ tự + chú thích `.rrg-overflow` cho chấm góc chật để không bao giờ mất chữ (`src/ui/rrg-chart.js`). Tab Mã: bảng So sánh cho ô Cờ rủi ro xuống dòng gọn (`.cmp-wrap`), nhóm Hiệu quả phi ngân hàng bỏ `LNST 4 quý (tỉ)` thay bằng `Biên LN gộp %` + `Tăng trưởng LNST 3 năm %/năm` (giữ `Nợ vay ròng/Vốn chủ`), rút thẻ Nhịp giao dịch thành dải `.flow-strip` dưới biểu đồ Giá (`src/dash/ticker.js`, `src/ui/dash-ticker.js`). Tab Danh mục tô màu xanh/đỏ phần `%` lãi/lỗ tạm tính & phiên (`src/ui/dash-portfolio.js`); Tab Theo dõi hạ bấm giữ kéo thả từ `0,35s` xuống `0,15s` kèm `translate3d` mượt (`src/ui/dash-watch.js`, `styles.css`). Unit 1230 pass / 0 fail, e2e 93/93 pass, đã tự kiểm ảnh 390×844 sáng/tối; chưa kiểm trên iPhone thật với số TCBS thật.
- **27/12/2026** (nhánh `nang-cap-loc-nganh-ma-theodoi`, chủ dự án duyệt kế hoạch) — Lọc: thêm điều kiện `% sở hữu tổ chức` (`orgOwn`) vào cuối `FUND_METRICS` nhóm Sở hữu (`src/screener/model.js`, `src/ui/view.js`). Tab Ngành: thêm mốc **60 phiên** cho Khối ngoại theo mã; nâng cấp RRG ngành chống trùng chữ (né chấm + trục, 3 vòng × 12 hướng kèm vạch nối `.rrg-leader`) và bấm nền để thoát chọn; Dòng tiền phiên gập gọn "Từng ngành so với mức quen thuộc" và thêm biểu đồ SVG **20 cột 3 màu** xếp chồng kèm TB20 (`src/dash/market.js`, `src/ui/dash-sector.js`, `src/ui/rrg-chart.js`). Tab Mã: nâng cấp So sánh lên tối đa **3 mã** chia 3 nhóm (tự hiện ROE/NIM/NPL/Bao phủ/CIR/TT tín dụng cho ngân hàng) và bổ sung nhận xét nổi bật (RRG, Nhịp giao dịch, Vị trí dài hạn, Sở hữu tổ chức) riêng cho tab Mã (`src/dash/ticker.js`, `src/ui/dash-ticker.js`, `src/screener/comment.js`). Tab Theo dõi: thêm chế độ **Tự xếp** (`custom`) và bấm giữ ~350ms để kéo thả đổi vị trí dòng (`src/dash/watch.js`, `src/ui/personal.js`, `src/ui/dash-watch.js`, `styles.css`). Unit 1230 pass / 0 fail, e2e 93/93 pass, đã tự kiểm ảnh 390×844 sáng/tối; chưa kiểm trên iPhone thật với số TCBS thật. Mục 5 (nguồn ngoài P/E lịch sử & CASA/CAR) và Mục 8 (chấm 9/10) chờ chốt/phiên sau.
- **27/12/2026** (nhánh `gop-the-so-sanh-theo-doi-ma`, chủ dự án duyệt triển khai và gộp thẳng) — Tab Mã: gộp bảng "Định giá so với ngành" vào đầu thẻ "Mã cùng ngành" (bỏ thẻ riêng & nút đi nhanh `dinh-gia`); thêm nút **So sánh** mở bảng so 2 mã song song 16 chỉ số kèm gợi ý tối đa 5 mã cùng ngành (`src/dash/ticker.js`, `src/ui/dash-ticker.js`, `styles.css`). Tab Theo dõi: mở rộng dòng mã hiện đủ `%` thực tế so với từng MA (`MA20`, `MA50`, `MA200` ngày, `MA200 tuần`) và `Cách đỉnh/đáy lịch sử` (tự tải `wm.bin` khi vào tab Theo dõi; `src/dash/watch.js`, `src/ui/dash-watch.js`, `src/ui/main.js`). Giữ nguyên bảng Khối ngoại sàn/ngành ở tab Lọc. Unit 1214 pass / 0 fail, e2e 93/93 pass, đã tự kiểm ảnh 390×844 sáng/tối; chưa kiểm trên iPhone thật với số TCBS thật.
- **26/12/2026** (nhánh `toi-uu-ui-rrg-ma-so-huu`, chủ dự án duyệt kế hoạch) — Tab Mã: cố định tiêu đề cột bảng "Mã cùng ngành" khi cuộn (`styles.css`); thêm khoảng cách `%` ngắn hạn (MA20/50/200 ngày) và dài hạn (MA200 tuần, cách đỉnh/đáy lịch sử) kèm tự động tải nến tuần/tháng khi vào tab Mã (`src/dash/stats.js`, `src/ui/dash-ticker.js`, `src/ui/main.js`); bổ sung ước tính Sở hữu tổ chức (`orgOwn`, `orgHolders` tối đa 8 tổ chức, sẽ hiện sau lần quét cơ bản tới) trong `src/shared/state-own.js`, `src/shared/fund.js`, `scanner/fundscan.mjs`, `src/ui/view.js`; thêm mốc biên độ trục trên RRG từng mã (`src/ui/rrg-chart.js`). Tab Ngành: Khối ngoại theo mã bỏ dòng Tổng ròng, tô màu xanh/đỏ tiêu đề và thêm thanh ngang tỷ lệ kèm số tỉ đồng; thu nhỏ nhãn ngành ở "Sức mạnh so VN-Index" và thêm nút quay lại `‹ Sức mạnh ngành` khi mở từ nhãn; RRG ngành bỏ giới hạn 4 tên, dùng tên rút gọn + xếp nhãn 8 hướng (`src/ui/dash-sector.js`, `src/ui/rrg-chart.js`). Nâng cấp bảng màu và phân tầng thẻ chế độ Sáng & Tối đạt chuẩn WCAG AA (`styles.css`). Unit 1210 pass / 0 fail, e2e 93/93 pass, đã tự kiểm ảnh 390×844 sáng/tối; chưa kiểm trên iPhone thật với số TCBS thật.
- **26/12/2026** (nhánh `nganh-rrg-dong-tien`, chủ dự án duyệt triển khai và gộp thẳng) — Tab Mã: "Mã cùng ngành" mặc định thu gọn, mở ra đủ toàn ngành kèm sắp xếp cột (`Vốn hoá`, `P/E`, `P/B`, `ROE %`) và lọc nhanh (`P/E ≤`, `P/B ≤`, `ROE ≥`); thêm thẻ "Nhịp giao dịch" (GTGD phiên/TB20, 5/20 phiên, % GTGD phiên tăng/giảm) và biểu đồ "Sức mạnh tương đối (RRG)" khung Ngày/Tuần kèm so với ngành (`src/dash/ticker.js`, `src/dash/rrg.js`, `src/ui/rrg-chart.js`, `src/ui/dash-ticker.js`). Tab Ngành: bấm nhãn ngành trong "Sức mạnh so VN-Index" mở chi tiết và cuộn thẳng tới ngành; thêm thẻ "Khối ngoại theo mã" (1/5/20 phiên, mua/bán ròng nhiều nhất; không có tự doanh) và "Biểu đồ RRG ngành" khung Ngày/Tuần (`src/dash/market.js`, `src/ui/dash-sector.js`, `styles.css`). Unit 1198 pass / 0 fail, e2e 93/93 pass, đã xem ảnh 390×844 sáng/tối; chưa kiểm trên iPhone thật với số TCBS thật.
- **26/12/2026** (nhánh `sua-ux-loc-va-dieu-huong`) — Sửa mất nút `‹ Lọc` trên Safari/iPhone khi mở trang phân tích từ tấm xem nhanh (`src/ui/shell.js`), giữ nguyên cuộn ngang/dọc và tiêu đề bảng khi bấm xếp hạng cột ở kết quả lọc (`src/ui/view.js`, `main.js`, `styles.css`), và tối ưu 7 điểm UX điện thoại: giữ cuộn ở tab Ngành/Nhật ký/chọn ngành, thêm nền mờ chạm ngoài để đóng tấm xem nhanh, tách hàng "Vừa xem" khỏi khối ghim tab Mã, hạ `max-height` bảng lọc mobile xuống `55vh`, thêm phản hồi chạm `:active`, hiện toast khi bấm tải lại ở dưới sâu. Unit 1160 pass / 0 fail, e2e 91/91 pass, đã xem ảnh 390×844 sáng/tối; chưa kiểm trên iPhone thật.
- **26/12/2026** (nhánh `nang-cap-3-goi`, Gói 3 — gia cố) — Lịch nghỉ lễ TTCK VN 2026–2027 (`VN_HOLIDAYS`, TB 2356/TB-SGDHCM) cho nhãn "Hàng về" T+2 (`src/dash/portfolio.js`); nhãn "Mới lọt" ở tab Theo dõi (`src/ui/dash-watch.js`, `shell.js`, `main.js`); kiểm toàn vẹn SHA-256 từng file `.bin` trong `manifest.json` (`scanner/package.mjs`, `src/ui/loader.js`, tương thích ngược manifest cũ); cập nhật lịch 07:45 T3–T7 & mode `foreign` trong `docs/van-hanh.md`.
- **26/12/2026** (nhánh `nang-cap-3-goi`, Gói 2 — bộ lọc & cờ rủi ro) — Thêm vào cuối: 4 chỉ số lọc cơ bản (`netDebtEq`, `newCap`, `provRate`, `writeoff`), 2 điều kiện kỹ thuật (`volRatio`, `foreignDays`), 3 bộ mẫu mới (`netCashDiv`, `cleanGrowth`, `vcp`); thêm cờ rủi ro ngân hàng (`npl ≥ 3%`, `coverage < 60%`) ở `src/dash/flags.js` và nhận xét đóng cửa giá sàn / nến râu trên dài ở `src/screener/comment.js`; cập nhật `FEATURES.md`. Giữ nguyên bộ mẫu cũ (`compat2b`/`compat3b` xanh).
- **26/12/2026** (nhánh `nang-cap-3-goi`, Gói 1b — nhật ký & điểm) — Nhật ký (`scanner/journal.mjs`, `src/dash/journal.js`, `src/ui/journal-ui.js`, `styles.css`): lượt bù ưu tiên `fresh` cao hơn; hiện `%` đã lưu của mã rời gói; thêm trung vị cạnh trung bình và đưa bảng tổng hợp lên trước trên điện thoại (`<1000px`). Sửa lỗi đơn vị ở `src/dash/score.js` (`marginCriterion`: `ramp(v, 0, 5)`).
- **26/12/2026** (nhánh `nang-cap-3-goi`, Gói 1a — dòng tiền) — Nâng cấp thẻ "Dòng tiền phiên" (`src/dash/market.js`, `src/ui/dash-sector.js`, `styles.css`, `test/e2e/run.mjs`): tiêu đề trạng thái (`flowStatus`), nhãn phiên (Đóng cửa/Trong phiên), thanh 3 màu Tăng/Đứng/Giảm kèm số mã/tỉ/%, đổi GT giao dịch sang `% so TB20`, dòng GT TB mỗi mã tăng·giảm và ghi chú rõ là GTGD ước tính không tách khớp lệnh/thoả thuận. Unit 1159 pass / 0 fail; chưa kiểm trên iPhone thật.
- **26/12/2026** (nhánh `quet-rieng-khoi-ngoai`, chủ dự án duyệt) — Tài liệu (`AGENTS.md`): cập nhật bước 5 (ghi tiến độ bàn giao ngay sau mỗi việc xong) và bước 8 (gộp vào `main` qua Pull Request + `gh pr merge --rebase`).
- **26/12/2026** (nhánh `quet-rieng-khoi-ngoai`, chủ dự án duyệt) — Máy quét (`scanner/daily.mjs`, `schedule.mjs`, `run.mjs`, `.github/workflows/scan.yml`): thêm chế độ chạy tay `foreign` chỉ quét khối ngoại (toàn thị trường + bù các mã thiếu) dựa trên gói nến sẵn có mà không gọi lại nến; thêm lịch nhẹ 07:45 sáng thứ 3–thứ 7 (cron 07:05 chờ tới 07:45) để lấy số khối ngoại toàn thị trường đã chốt và bù mã thiếu.
- **25/12/2026** (nhánh `giu-khoi-ngoai`, chủ dự án duyệt) — Máy quét (`scanner/daily.mjs`, `run.mjs`, `schedule.mjs`): khi mã không lấy được khối ngoại mới (hết giờ 170 phút hoặc lỗi mạng), giữ lại chuỗi khối ngoại của phiên trước thay vì xoá trắng; ghi `fgnOk`/`fgnTotal` vào `manifest.json` để lượt bù 19:07 tự gọi bổ sung đúng các mã còn thiếu (chỉ tái sử dụng `fgn` cùng phiên đã tới ngày nến mới nhất).
- **25/12/2026** (nhánh `bo-o-eps-kep`, chủ dự án duyệt) — Bỏ ô "EPS kép 3 năm %/năm" khỏi khối "Chỉ số cơ bản" ở tab Mã và bảng chi tiết vì số EPS quá khứ của TCBS chia theo số cổ phiếu hiện tại nên gần như trùng "LNST kép 3 năm %/năm" (công ty thường nay hiện "LNST kép 3 năm %/năm" ở nhóm 8 ô chính, ngân hàng còn 5 ô chính). Giữ nguyên điều kiện lọc `epsCagr` (tránh hỏng bộ lọc đã lưu) và PEG, chỉ thêm ghi chú rõ chưa tính pha loãng. Chỉ giao diện, không đổi phép tính hay máy quét.
- **24/12/2026** (nhánh `quet-15h`, chủ dự án yêu cầu quét từ 15h) — Lượt chính bắt đầu quét 15:05 thay vì khoảng 16:30. GitHub khởi động lịch trễ 35–50 phút mỗi ngày, nên cron đặt 14:07 và `scan.yml` chờ tới 15:05. Đổi giờ thì sửa đủ: `scan.yml` (3 chỗ cron, giờ chờ), `CRON_MAIN` và `MAIN_START` trong `scanner/schedule.mjs`. Chưa đo số liệu TCBS lúc 15:05 đã chốt hẳn chưa; lượt 19:07 không quét lại nếu lượt chính đã đủ mã.
- **24/12/2026** (nhánh `diem-9`) — Sửa theo bản chấm điểm độc lập. Lọc: vốn chủ âm không còn lọt điều kiện ROE, nợ/vốn chủ; EV/EBITDA âm không tính là rẻ; cột RS lên trước, nút "Tất cả bộ mẫu". Danh mục: nhắc cổ tức đã qua mà chưa ghi, bấm mới điền, không giới hạn đợt cũ bao lâu. Mã bị loại vì số âm hay vốn chủ âm thì ghi rõ lý do. Tab Mã: phần ghim thấp hơn. Kết quả lọc vài mã có thể đổi; không cần quét lại.
- **24/12/2026** (nhánh `ux-trua`, chủ dự án giao tự quyết gộp vào `main`) — Tra mã theo tên công ty (tab Mã và ô "Soi theo bộ lọc"); tab Mã thêm hàng "Đi nhanh tới mục" và thẻ "Mã cùng ngành"; số trên tab Theo dõi/Danh mục khi có mã chạm mức; Theo dõi ghi còn bao nhiêu % tới mức báo; nút "Hoàn tác" sau khi xoá; Danh mục có thống kê theo khoảng thời gian và nhắc sao lưu. Chỉ giao diện: không đổi điểm, điều kiện hay máy quét, không cần quét lại.
- **23/12/2026** (nhánh `gap-gon`, chủ dự án đã duyệt gộp vào `main`) — Gập gọn tab Mã (8 ô chỉ số chính, ngân hàng 6 ô, còn lại trong "Xem thêm"; Sở hữu, Cổ tức gập), Danh mục (form thêm mở bằng nút, có "Huỷ"; "Phí và sao lưu", "Cách tính và lưu ý" gập), Ngành (lời giải thích vào "Cách đọc"). Ô "Tra mã" ở Lọc đổi thành "Soi theo bộ lọc". Chỉ giao diện: không đổi số liệu, điểm hay điều kiện, không cần quét lại.
- **23/12/2026** (nhánh `chi-so-nganh`, chủ dự án đã duyệt gộp vào `main`) — Trung vị ngành tính cả mã đang xem (trước bỏ ra nên mỗi mã thấy một số khác), cần ≥ 4 mã; điểm định giá/chất lượng vài mã có thể xê dịch. Thêm biểu đồ 8 quý biên lợi nhuận, tồn kho, phải thu, chỉ số ngân hàng; thêm nợ vay ròng/vốn chủ, dự phòng/lợi nhuận, xoá nợ. Số mới cần một lượt quét `mode=fund`; dữ liệu cũ vẫn mở bình thường.
- **23/12/2026** (nhánh `dong-tien`, chủ dự án đã duyệt gộp vào `main`) — Dòng VN-Index ghi dưới/trên MA20, MA50, MA200 thay cho "MA20 lên/xuống" (độ dốc MA20 nhiễu; chủ dự án hỏi về đường dài hơn và mục dòng tiền). Tab Ngành thêm thẻ "Dòng tiền phiên". Không cần quét lại. e2e cũ so tên ngành nay chỉ tìm trong danh sách ngành (`.sec-row`), vì thẻ mới dùng chung lớp `.sec-name`. Rà lại theo yêu cầu chủ dự án: (1) nhật ký thêm số phiên hơn nhóm chung, mốc đủ phiên theo từng hạn (40/80/160), sửa câu giải thích 50%; (2) thẻ dòng tiền: ngành thường chiếm dưới 1% giá trị xếp cuối, ghi phần tiền ở mã đứng giá, nêu mã chiếm từ 50% giá trị ngành, thêm 5 phiên gần đây, giữ con trỏ sau khi bấm "Xem thêm". Đã kiểm khối lượng nến lấy sau giờ đóng cửa ở 3 mã: thấp hơn số cuối khoảng 0,2–0,3%, không cần sửa. Chưa kiểm trên iPhone thật và số liệu thật.
- **23/12/2026** (nhánh `nhat-ky-dai-han`, chủ dự án duyệt, đã gộp `main` 23/12 ở `9b7951e`) — Nhật ký lưu kết quả sau 5/10/20 phiên (`settleJournal`) nên phiên cũ hơn gói giá vẫn đo được; thống kê chọn "Mọi lượt" hoặc "Chỉ mới lọt". Thêm nhãn "Mới lọt" (Lọc), "Hàng về" (Danh mục), vuốt để xóa (Theo dõi), nút quay lại (Mã). Chưa kiểm trên iPhone thật và số liệu thật. Lần đầu GitHub báo hỏng 2 kịch bản e2e, đều do test chạy nhanh hơn trang: kịch bản vuốt phải chờ hàng hiện ra; kịch bản nút quay lại phải chờ trang vẽ xong mã mới rồi mới tải lại (tái hiện được khi cho `hashchange` chạy trễ 400 ms). Code trang không đổi vì hai lỗi này. Viết e2e mới: chờ thứ chỉ có ở trang mới, đừng chờ mỗi địa chỉ.
- **23/12/2026** (nhánh `ban-giao-chot-23-12`, chủ dự án duyệt gộp `main` 23/12) — Chỉ sửa tài liệu: viết lại `AGENTS.md` để AI mới vào việc chỉ cần một file; thêm `docs/quyet-dinh.md` (quyết định và lý do); nhật ký cũ chuyển sang `docs/nhat-ky-cu.md`; câu lệnh giao việc ngắn lại; số test hiện hành.
- **23/12/2026** (nhánh `bo-mau-fcf-23-12`, chủ dự án duyệt gộp `main` 23/12) — Hai bộ mẫu thêm một điều kiện ở cuối: Tăng trưởng chất lượng thêm ROIC từ 12%, Cổ tức tiền mặt cao thêm FCF cộng dồn 3 năm từ 0. Các bộ khác không đổi. Nhật ký tín hiệu của hai bộ này trước và sau 23/12 không so thẳng với nhau được.
- **23/12/2026** (nhánh `fcf-nhieu-nam-23-12`, chủ dự án duyệt gộp `main` 23/12) — Điều kiện "FCF cộng dồn n năm" (`fcfYears`); tab CFO, FCF theo quý ở tab Mã; điểm chất lượng: ROIC gộp với ROE, dòng tiền xét thêm nhiều năm, thêm tiêu chí FCF. Máy quét xin dòng tiền 7 năm (`cashYear`). "+ Thêm điều kiện" thành cây thư mục, nhóm điều kiện gập được. Số mới chỉ có sau lượt quét cơ bản. `PRESETS` chưa đổi.
- **23/12/2026** (nhánh `ban-giao-cuoi-23-12`, chủ dự án duyệt gộp `main` 23/12) — Sửa lỗi tháng 1: `cashYear`, `histYear` (`scanner/tcbs.mjs`) xin lùi thêm 1 năm, nếu không dòng tiền, FCF, CAGR 5 năm bị trống tới khi có báo cáo quý 4; phải lên `main` trước 2/1/2027. Thêm điều kiện `roicQ` (ROIC n quý liên tiếp). Phần ghim ở tab Mã luôn hiện mã đang xem (`stepBar`). Ô "Chỉ số cơ bản" hiện thêm dòng tiền KD, FCF, tăng trưởng kép 3 năm (`fundRows`), dữ liệu có sẵn, không cần quét lại. `docs/ban-giao.md`: thêm MCP, cách bắt đầu với Antigravity, câu lệnh dán sẵn.
- **23/12/2026** (nhánh `gon-loc-23-12`, chủ dự án duyệt gộp `main` 23/12) — Điện thoại: chọn bộ lọc mẫu thì khối điều kiện gập lại (`foldFilter`, `pickPreset` ở `src/ui/main.js`), không còn nhớ trạng thái mở. ROIC theo quý (`gq.roic`, 8 quý) và tab ROIC trong ô theo quý ở tab Mã; máy quét lấy bảng cân đối lùi thêm 1 năm, số lượt gọi không đổi. Tab ROIC chỉ hiện sau lượt quét cơ bản kế tiếp. Công thức ROIC đã rà lại, giữ nguyên.
- **23/12/2026** (nhánh `goi-b-23-12`, đã duyệt và gộp `main`) — Cờ rủi ro (`src/dash/flags.js`) ở Lọc, Danh mục, Mã; dòng kẹt sàn 3 phiên (`floorLoss`); chấm P/E, PEG theo lãi bình quân khi lãi ở đỉnh; bộ Ngân hàng chất lượng hạ NIM 3 → 2,5 (nhật ký tín hiệu của riêng bộ này tính lại từ đầu); không vay thì đạt "EBIT/lãi vay". Cờ gọi vốn chỉ có sau lượt quét cơ bản kế tiếp. Thiết kế: `docs/superpowers/specs/2026-12-23-goi-b-design.md`.

Các dòng cũ hơn: `docs/nhat-ky-cu.md`. Mục này dài quá 10 dòng thì chuyển dòng cũ nhất sang đó.
