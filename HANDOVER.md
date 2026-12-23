# HANDOVER — đọc file này trước khi sửa repo

Dành cho bất kỳ trợ lý AI hay người nào tiếp quản. Đọc hết file này, rồi `FEATURES.md`. **Bản đồ "thấy gì trên trang → mở file nào", việc còn lại và câu lệnh giao việc: `docs/ban-giao.md`.** Lịch sử chi tiết ở `docs/tien-do.md`, vận hành ở `docs/van-hanh.md`, **khi có gì hỏng: `docs/cuu-ho.md`**.

Cập nhật lần cuối: 23/12/2026.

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
npm test                      # node --test test/unit/*.test.js (23/12/2026: 1071 pass / 0 fail)
npm run e2e -- --trace off    # Playwright, test/e2e/run.mjs (23/12/2026: 69/69)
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
| `src/dash/` | hàm tính thuần: stats, ticker, watch, portfolio, sector, `score.js` (chấm 3 điểm), `flags.js` (cờ rủi ro), `score-filter.js` (lọc theo điểm), `market.js` (P/E thị trường, độ rộng), `journal.js` (đọc nhật ký) |
| `src/ui/journal-ui.js`, `viewport-shift.js` | mục Nhật ký tín hiệu trong tab Lọc; bù khung trang bị lệch khi đóng bàn phím iPhone |
| `src/ui/scroller.js`, `number-input.js` | chỗ cuộn của trang (điện thoại là `#page`, máy tính là cả trang); tự chấm hàng nghìn khi gõ số (`groupTyped` trong `portfolio.js`) |
| `src/ui/shell.js`, `tabs.js` | khung 5 tab, địa chỉ `#loc #ma/FPT #theo-doi #danh-muc #nganh`, `ctx` dùng chung cho các tab |
| `src/ui/dash-*.js`, `charts.js`, `personal.js`, `personal-sync.js` | vẽ từng tab, biểu đồ SVG, dữ liệu riêng trên máy và đồng bộ mã hoá của nó |
| `styles.css`, `fonts/` | toàn bộ CSS (biến màu ở đầu file), font Be Vietnam Pro (giấy phép OFL) |
| `test/unit/` | ~55 file test; `test/helpers/fake-git.mjs` |
| `test/e2e/` | `run.mjs`, `make-fixture.mjs` (dữ liệu giả) |
| `.github/workflows/scan.yml` | workflow "Quet co phieu" |
| `.github/workflows/test.yml` | workflow "Kiem tra code": unit + e2e khi đẩy code, không dùng secret |

## 4. Workflow và secret

- Lịch (giờ VN): 15:47 thứ 2–6 quét nến; 19:07 quét bù; 9:23 thứ 7 quét cơ bản; 9:23 chủ nhật bù cơ bản nếu thiếu.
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

- **23/12/2026** (nhánh `ban-giao-chot-23-12`) — Chỉ sửa tài liệu: số test hiện hành, kết quả hai lượt quét chiều 23/12, việc cần xem ngày 24/12.
- **23/12/2026** (nhánh `bo-mau-fcf-23-12`, chủ dự án duyệt gộp `main` 23/12) — Hai bộ mẫu thêm một điều kiện ở cuối: Tăng trưởng chất lượng thêm ROIC từ 12%, Cổ tức tiền mặt cao thêm FCF cộng dồn 3 năm từ 0. Các bộ khác không đổi. Nhật ký tín hiệu của hai bộ này trước và sau 23/12 không so thẳng với nhau được.
- **23/12/2026** (nhánh `fcf-nhieu-nam-23-12`, chủ dự án duyệt gộp `main` 23/12) — Điều kiện "FCF cộng dồn n năm" (`fcfYears`); tab CFO, FCF theo quý ở tab Mã; điểm chất lượng: ROIC gộp với ROE, dòng tiền xét thêm nhiều năm, thêm tiêu chí FCF. Máy quét xin dòng tiền 7 năm (`cashYear`). "+ Thêm điều kiện" thành cây thư mục, nhóm điều kiện gập được. Số mới chỉ có sau lượt quét cơ bản. `PRESETS` chưa đổi.
- **23/12/2026** (nhánh `ban-giao-cuoi-23-12`, chủ dự án duyệt gộp `main` 23/12) — Sửa lỗi tháng 1: `cashYear`, `histYear` (`scanner/tcbs.mjs`) xin lùi thêm 1 năm, nếu không dòng tiền, FCF, CAGR 5 năm bị trống tới khi có báo cáo quý 4; phải lên `main` trước 2/1/2027. Thêm điều kiện `roicQ` (ROIC n quý liên tiếp). Phần ghim ở tab Mã luôn hiện mã đang xem (`stepBar`). Ô "Chỉ số cơ bản" hiện thêm dòng tiền KD, FCF, tăng trưởng kép 3 năm (`fundRows`), dữ liệu có sẵn, không cần quét lại. `docs/ban-giao.md`: thêm MCP, cách bắt đầu với Antigravity, câu lệnh dán sẵn.
- **23/12/2026** (nhánh `gon-loc-23-12`, chủ dự án duyệt gộp `main` 23/12) — Điện thoại: chọn bộ lọc mẫu thì khối điều kiện gập lại (`foldFilter`, `pickPreset` ở `src/ui/main.js`), không còn nhớ trạng thái mở. ROIC theo quý (`gq.roic`, 8 quý) và tab ROIC trong ô theo quý ở tab Mã; máy quét lấy bảng cân đối lùi thêm 1 năm, số lượt gọi không đổi. Tab ROIC chỉ hiện sau lượt quét cơ bản kế tiếp. Công thức ROIC đã rà lại, giữ nguyên.
- **23/12/2026** (nhánh `goi-b-23-12`, đã duyệt và gộp `main`) — Cờ rủi ro (`src/dash/flags.js`) ở Lọc, Danh mục, Mã; dòng kẹt sàn 3 phiên (`floorLoss`); chấm P/E, PEG theo lãi bình quân khi lãi ở đỉnh; bộ Ngân hàng chất lượng hạ NIM 3 → 2,5 (nhật ký tín hiệu của riêng bộ này tính lại từ đầu); không vay thì đạt "EBIT/lãi vay". Cờ gọi vốn chỉ có sau lượt quét cơ bản kế tiếp. Thiết kế: `docs/superpowers/specs/2026-12-23-goi-b-design.md`.
- **23/12/2026** (nhánh `roic-23-12`, chủ dự án duyệt gộp `main` 23/12) — Thêm chỉ số ROIC: điều kiện lọc, cột kết quả, ô trong bảng chi tiết và tab Mã (`roicOf` ở `src/shared/fund.js`; công thức ở FEATURES.md mục 3). Lượt quét cơ bản gọi thêm bảng cân đối kế toán, mỗi công ty một lượt; gọi hỏng thì ROIC trống, các chỉ số khác vẫn có. Số chỉ hiện sau lượt quét cơ bản đầu tiên kể từ khi gộp.
- **23/12/2026** (nhánh `ghim-dau-23-12`, chủ dự án duyệt gộp `main` 23/12) — Ghim phần đầu khi lướt: bảng chi tiết (`.dtop`: tên mã, chuyển mã, hai nút), tab Mã (`.ma-top`: ô tra mã, "Vừa xem", chuyển mã; bỏ thanh chuyển mã thứ hai ở cuối trang). Theo dõi: bấm chữ mã mở thẳng trang phân tích, phần còn lại của dòng vẫn mở chi tiết. Mở mã nào cũng bắt đầu từ đầu trang, riêng nút Quay lại về chỗ cũ (`goTicker` trong `shell.js`). Không đổi máy quét, dữ liệu, điều kiện bộ mẫu.
- **23/12/2026** (nhánh `giao-dien-23-12`, chủ dự án duyệt gộp `main` 23/12) — Lọc: số mã khớp trên từng nút bộ mẫu (`preset-counts.js`, `countSet`), nút nổi "Xem N mã" (`jump.js`), bấm cả dòng để mở chi tiết, "Chép danh sách mã". Mã: chuyển mã trước/sau theo danh sách vừa xem, hàng "Vừa xem" (`trail.js`, chỉ lưu trên máy). Không đổi máy quét, dữ liệu, điều kiện bộ mẫu.
- **23/12/2026** (nhánh `co-tuc-23-12`, chủ dự án duyệt gộp `main` 23/12) — Danh mục: nút "Cổ tức" ghi tiền mặt/cổ phiếu, xem trước rồi mới lưu, chỉnh số lượng, giá vốn, cắt lỗ, chốt lời, mức báo; hoàn tác được. Dữ liệu lô có thêm `divs`, đồng bộ cùng nhóm với `buys`. Thuế tiền mặt mặc định 5%, sửa được (tra ở trang tư vấn, chưa đối chiếu văn bản luật). Không đổi máy quét.
- **23/12/2026** (nhánh `sua-luot-23-12`, chủ dự án duyệt gộp `main` 23/12) — Điện thoại: đổi sang khung đứng yên, chỉ nội dung cuộn, để hai thanh không trôi. Bấm lại tab đang mở thì về đầu. Nền tối có ngay khi mở, không chớp trắng. Danh mục, Theo dõi: số tự có dấu chấm khi gõ. Sửa ô ngày mua tràn khung, tab Lọc quên vị trí cuộn lần đầu. Không đổi máy quét, dữ liệu, điều kiện bộ mẫu.
- **23/12/2026** (nhánh `nang-cap-23-12`, chủ dự án duyệt gộp `main` 23/12) — Lọc: mục "Mã chỉ trượt 1 điều kiện" (`near.js`, `near-ui.js`). Theo dõi: mã đang lọt bộ nào. Danh mục: máy tính số cổ phiếu theo mức lỗ (`positionSize`). Sửa báo nhầm giá trần ở mã giá rất thấp và giá vốn lẻ nửa đồng. Không đổi máy quét, dữ liệu hay điều kiện bộ mẫu.
- **23/12/2026** (nhánh `bo-mau-23-12`, chủ dự án duyệt gộp `main` 23/12) — Bộ mẫu: ẩn nút "Vừa cắt MA50" và "RSI quá bán trên MA200"; "Breakout T+ A+" thành ô "Chặt hơn" trong Breakout T+; "Cổ tức tiền mặt bền" đổi tên thành "Cổ tức tiền mặt cao"; thêm "Khoẻ khi thị trường yếu" (`weakMarket`). Điều kiện của 15 bộ cũ không đổi, nhật ký vẫn ghi đủ 16 bộ.
- **22/12/2026** (nhánh `cai-tien-ban-giao`, chủ dự án duyệt gộp `main` 22/12) — Phí mua/bán tách riêng, lãi/lỗ tính như TCBS; siết quy tắc chấm điểm; lọc theo điểm (`score-filter.js`); 2 bộ mẫu mới và ghi chú điểm yếu cho cả 15 bộ; năm cổ tức chốt từ 1/7; "số phiên để bán hết" trong Danh mục; bù thanh tab lệch trên iOS 26 (chưa thử máy thật); `docs/cuu-ho.md`; viết lại `docs/ban-giao.md` làm file bắt đầu cho Antigravity và Sonnet chat.

- **22/12/2026** (nhánh `cai-tien-23-12`, đã gộp `main` 22/12) — Sửa 4 lỗi kiểm chéo: mã HNX hỏi sau cùng ở hàng đợi riêng nên lỗi hàng loạt của HNX không làm hỏng giá HOSE/UPCOM; mã lỗi lẻ giữ nến cũ, không biến mất; `manifest.fresh` = số mã có nến đúng phiên, dưới 98% thì lượt bù hỏi lại và nhật ký ghi lại; xoá lần mua báo "ước tính" cả khi danh sách bị cắt ở 50 dòng.
- **22/12/2026** (nhánh `cai-tien-23-12`, đã gộp `main` 22/12) — Xoá từng lần mua; xem Nhật ký tín hiệu trong tab Lọc; ô Nhận xét chấm 3 điểm (`src/dash/score.js`); P/E thị trường và tỷ lệ mã trên MA (`src/dash/market.js`); bỏ tin kết quả bộ lọc và cấu hình Telegram, giữ cảnh báo sự cố; bảo vệ khi HNX chuyển sang HOSE 28/12 (`scanner/daily.mjs`). Chi tiết, phần chưa kiểm: `docs/tien-do.md` mục cuối.
- **22/12/2026** (nhánh `nhat-ky-tin-hieu`, đã gộp `main` 22/12, `bdeb49b`) — Nhật ký tín hiệu: mỗi phiên đã đóng, máy quét ghi mã lọt từng bộ mẫu, nhóm đối chứng và giá đóng cửa vào `journal.bin` (mã hoá) trên nhánh `data`. Chỉ ghi, không có tab, không thêm tin Telegram hằng ngày. **Đừng xoá `journal*.bin`: không quét lại được.** Chi tiết: `docs/van-hanh.md` mục 13.
- **22/12/2026** (nhánh `cai-tien-22-12`, đã gộp `main` 22/12, `11bbd16`) — Theo góp ý của chủ dự án: Ngành xếp nhóm theo khung phiên đang chọn, thêm cách tính theo vốn hoá; bộ mẫu đổi tên được, thêm 4 bộ; thẻ chỉ số ngân hàng; ROE theo quý, PEG so ngành; Theo dõi hiện số đang xếp; Danh mục gộp một dòng mỗi mã; đồng bộ Theo dõi/Danh mục có mã hoá. Máy quét và Telegram không đổi. Chi tiết: `docs/tien-do.md`.
- **22/12/2026** — Chủ dự án duyệt gộp nhánh `dashboard` (gồm cả `sua-bo-mau`) vào `main`, trang thật dùng bản 5 tab. Chưa kiểm: iPhone thật, số liệu TCBS thật trong 4 tab mới, đồng bộ Gist thật.
- **22/12/2026** (nhánh `dashboard`) — Sửa sau 2 lượt soát độc lập: tab Ngành bỏ mã ngừng giao dịch và tính theo lịch VN-Index (`changeSince`); bộ lọc sửa ở tab/máy khác thì trang lấy bản mới hoặc cảnh báo; dữ liệu riêng bị hỏng luôn được cất hoặc bắt tải về trước khi lưu (`loadPersonal`); Back đóng bảng chi tiết; tên "Minervini" bị giữ chỗ. 849/0, e2e 42/42.
- **22/12/2026** (nhánh `dashboard`) — Khung 5 tab, giao diện mới, 4 dashboard: Mã, Theo dõi, Danh mục, Ngành. Không gọi thêm TCBS, máy quét không đổi. CSS tách ra `styles.css`. Danh mục/theo dõi chỉ lưu trên máy. 845/0, e2e 36/36.
- **22/12/2026** (nhánh `sua-bo-mau`) — Bộ lọc mẫu sửa và lưu chồng được: bản sửa nằm trong danh sách người dùng với **id của bộ mẫu**, `PRESETS` trong code giữ nguyên; "Khôi phục bản gốc" xoá bản sửa. Telegram không tự đổi theo. Tên hiển thị "Minervini" thành "Xu hướng mạnh" (id giữ nguyên). Thêm `.github/workflows/test.yml` chạy unit + e2e khi đẩy code. Sửa lỗi bấm mất nút khi vừa gõ GTGD xong.
- **21/12/2026** — Tạo `HANDOVER.md`, `FEATURES.md`, `AGENTS.md`. `docs/ban-giao.md` cũ trỏ về đây.
- **21/12/2026** `5845d8d` — Ghi chú PEG (dòng kết quả + chi tiết mã). Sửa test chập chờn `gitdata.test.js` (gọi lệnh lần lượt). 776/0, e2e 31/31.
- **21/12/2026** `44b8ca3` — Điều kiện `foreignPct` (khối ngoại ròng / GTGD n phiên, %).
- **21/12/2026** `12ccc87`, `1b21452`, `20a7a14` — Khối ngoại: bảng theo sàn/ngành, điều kiện `foreignNet` n phiên theo mã.
- **21/12/2026** `a933732` — LN cốt lõi, tỉ trọng, P/E cốt lõi, điều kiện không lỗ n năm.
