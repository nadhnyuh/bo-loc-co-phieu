# Bàn giao — BẮT ĐẦU TỪ ĐÂY

Ba phần: **A** cho chủ dự án, **B** cho Sonnet trong khung chat (chỉ đọc, không chạy được lệnh), **C** cho Antigravity (chạy được lệnh). Phần **D** là bản đồ file, **E** là việc còn lại; B và C đều dùng.

Trạng thái 22/12/2026: trang và máy quét đang chạy, không còn việc dở. Không có gói Claude nào thì mọi thứ vẫn tự chạy trên GitHub.

| Cần gì | Đọc file |
|---|---|
| Có gì đó hỏng | `docs/cuu-ho.md` |
| Quy tắc bắt buộc, kiến trúc | `HANDOVER.md` (mục 3, 5, 6) |
| Trang có những tính năng gì | `FEATURES.md` |
| Lịch quét, tin Telegram, secret | `docs/van-hanh.md` |
| Lịch sử từng đợt làm | `docs/tien-do.md` (chỉ tra khi cần) |

---

## A. Chủ dự án: giao việc nào cho ai

| Việc | Giao cho |
|---|---|
| Đổi chữ, đổi một con số ngưỡng, sửa lỗi hiện sai trong 1–2 file | Sonnet chat, bạn dán lên GitHub |
| Hỏi "số này tính thế nào", "vì sao mã này không lọt" | Sonnet chat |
| Thêm tính năng, thêm điều kiện lọc, sửa từ 3 file trở lên | Antigravity |
| Đụng máy quét (`scanner/`), lịch chạy (`.github/`), mã hoá, đồng bộ | Antigravity, và hỏi kỹ trước khi gộp |
| Trang hỏng, cần chạy lại ngay | Tự làm theo `docs/cuu-ho.md` mục 2, sửa sau |

**Với Sonnet chat**, mỗi việc một cuộc chat mới:
1. Đính kèm repo bằng nút "+" → GitHub nếu có. Không có thì tải lên: `docs/ban-giao.md`, `AGENTS.md`, `HANDOVER.md` và file ở phần D ứng với chỗ cần sửa.
2. Dán câu lệnh ở phần B, điền mô tả, kèm ảnh. Che số tiền và mã đang giữ nếu không muốn chia sẻ.
3. Nhận đoạn sửa. Trên GitHub: mở file → bút chì → dán → **Commit changes** → chọn **Create a new branch … and start a pull request**. Không commit thẳng vào `main`. Sửa nhiều file (kể cả file test) thì chọn đúng nhánh vừa tạo rồi sửa tiếp.
4. Đợi "Kiem tra code" xong cả `unit` và `e2e`. Xanh hết mới **Merge**. Đỏ thì chép dòng có `not ok` hoặc `FAIL` dán lại vào khung chat.
5. Vài phút sau mở trang thật kiểm lại. Hỏng thì `docs/cuu-ho.md` mục 2.

**Với Antigravity**: mở repo, dán câu lệnh ở phần C. Trước khi đồng ý gộp, hỏi nó ba điều: test đạt bao nhiêu, đã xem ảnh chụp màn hình chưa, phần nào chưa kiểm được.

**Không đưa cho bất kỳ AI nào:** mật khẩu dữ liệu, token TCBS, token GitHub/Gist, token Telegram.

---

## B. Sonnet trong khung chat

Câu lệnh chủ dự án dán:

```
Bạn hỗ trợ sửa repo nadhnyuh/bo-loc-co-phieu. Đọc docs/ban-giao.md (phần B, D, E), rồi HANDOVER.md mục 5.
Việc: <mô tả, ảnh>. Bắt đầu từ: <lúc nào, vừa sửa gì; để trống nếu là việc mới>.
Trả lời đúng mẫu ở phần B.
```

Quy tắc cho Sonnet:
- Bạn không chạy được lệnh. Không nói "đã test". Ghi rõ câu nào là suy đoán.
- Chưa thấy nội dung file thì **không đoán code**: nói tên file cần gửi rồi dừng.
- Sửa ít nhất có thể. Không viết lại cả file, không tiện tay dọn dẹp.
- Thấy việc cần từ 3 file code trở lên, hoặc đụng `scanner/`, `.github/`, `src/data/`, `personal-sync.js`: nói "việc này nên giao Antigravity" và viết sẵn mô tả để dán.
- Không đổi điều kiện trong `PRESETS`, không đổi thứ tự loại điều kiện hay `FUND_METRICS`, không dùng `innerHTML`, không in dữ liệu ra console.
- Không sửa test chỉ để cho xanh. Chỉ sửa test khi con số hoặc câu chữ mà nó kiểm **được chủ dự án yêu cầu đổi**.

Mẫu trả lời:

```
Nguyên nhân: … (file, dòng code làm bằng chứng)
File: <đường dẫn>
CŨ:   <chép nguyên văn, đủ dài để chỉ khớp một chỗ>
MỚI:  <đoạn thay vào>
Test: file nào sẽ đỏ hoặc nên thêm, và sửa thế nào
Chưa chắc: …
Dòng nhật ký để dán vào HANDOVER.md mục 8: …
```

**Ví dụ đã thử thật** — "Cảnh báo tập trung khi một mã trên 25% thay vì 30%":
- File `src/dash/portfolio.js`. CŨ: `export const TICKER_LIMIT_PCT = 30;` MỚI: `export const TICKER_LIMIT_PCT = 25;`. Câu chữ trên trang tự đổi theo vì dùng chung hằng số này.
- Test đỏ: `test/unit/dash-portfolio.test.js`, ca "ti trong theo ma va theo nganh…". Phải tính lại kỳ vọng `heavy` theo ngưỡng mới, trong cùng pull request.

---

## C. Antigravity

Câu lệnh chủ dự án dán:

```
Đọc AGENTS.md, docs/ban-giao.md (phần C, D, E), HANDOVER.md, FEATURES.md rồi mới làm.
Việc: <mô tả, hoặc "mục E2 số …">.
Trước khi sửa, nói kế hoạch trong 5 dòng: file nào, test nào, rủi ro gì.
Làm trên nhánh mới. Test đạt hết mới đẩy nhánh. Hỏi tôi trước khi gộp vào main hay chạy workflow.
```

Chuẩn bị: Node 24, Chrome cho Playwright. Trang không có bước build và không có thư viện phụ thuộc; mở bằng server tĩnh.

```bash
git switch main && git pull && git switch -c <ten-nhanh>
```

```bash
npm test
```

```bash
npm install --no-save --no-package-lock playwright@1.63.0 && npx playwright install chromium
```

```bash
npm run e2e -- --trace off
```

E2e chia được 4 phần chạy song song bằng biến `E2E_SHARD=1/4` … `4/4`. Dữ liệu trong e2e là dữ liệu giả (`test/e2e/make-fixture.mjs`), không cần mật khẩu.

Các bước cho mỗi việc:
1. Viết test thất bại trước, rồi sửa cho đạt.
2. Phép tính đặt trong `src/dash/` hoặc `src/screener/` (hàm thuần, có unit test). `src/ui/` chỉ vẽ.
3. Chạy đủ unit và e2e. Đổi giao diện thì chụp và xem ảnh ở khổ 390 × 844, cả sáng lẫn tối.
4. Thêm 1–3 dòng vào `HANDOVER.md` mục 8; đổi tính năng thì sửa `FEATURES.md`; xong việc ở phần E thì xoá dòng đó.
5. Đẩy nhánh, đợi "Kiem tra code" xanh, báo chủ dự án: làm gì, test bao nhiêu, phần nào chưa kiểm. **Dừng ở đó, chờ duyệt gộp.**

Bẫy đã gặp:
- `main` có test đỏ thì máy quét **ngừng lấy dữ liệu** (`scan.yml` chạy unit test trước khi quét). Không gộp khi còn đỏ.
- Trang đọc dữ liệu từ nhánh `data`, còn code từ `main`. Không commit gì vào `data`, không xoá `journal*.bin`.
- Bộ lọc người dùng đã lưu nằm trên máy họ: đổi tên hay thứ tự loại điều kiện là làm hỏng bộ đã lưu mà test trên máy bạn không thấy.
- `compat2b.test.js` và `compat3b.test.js` khoá cứng các bộ mẫu đầu. Chúng đỏ nghĩa là bạn vừa đổi điều kiện bộ mẫu, không phải test sai.
- E2e có thể đạt trên Chromium mới mà hỏng trên bản GitHub dùng. Kết quả trên GitHub mới là kết quả cuối.
- Workflow "Quet co phieu" dùng phiên đăng nhập TCBS thật. Không chạy tay khi chưa được đồng ý.

---

## D. Bản đồ: thấy gì trên trang → mở file nào

Test unit nằm ở `test/unit/`. Cột cuối là file test cần gửi kèm hoặc xem lại.

| Trên trang | Phần vẽ | Phần tính | Test |
|---|---|---|---|
| **Lọc**: bộ mẫu, tên, ghi chú điểm yếu | `src/ui/main.js` | `src/screener/model.js` (`PRESETS`) | `model`, `compat2b`, `compat3b` |
| Lọc: ô nhập điều kiện, câu mô tả, tên cột | `src/ui/view.js` | `src/screener/model.js` | `view`, `model` |
| Lọc: mã đạt hay không đạt | `src/ui/main.js` | `src/screener/evaluate.js` (`evalCondition`, `screen`) | `evaluate` |
| Lọc: lưu, đổi tên, xoá, xuất/nhập bộ | `src/ui/presets.js` | cùng file | `presets`, `presets-ui` |
| Lọc: "Lọc theo điểm" | `src/ui/main.js` | `src/dash/score-filter.js` | `score-filter` |
| Lọc: Nhật ký tín hiệu | `src/ui/journal-ui.js` | `src/dash/journal.js`, ghi bởi `scanner/journal.mjs` | `dash-journal`, `journal` |
| **Mã**: trang chi tiết, so VN-Index 5/20/60 phiên, cùng ngành | `src/ui/dash-ticker.js` | `src/dash/ticker.js` | `dash-ticker` |
| Mã: 3 điểm định giá, chất lượng, kỹ thuật | `src/ui/dash-ticker.js` | `src/dash/score.js` | `score` |
| Mã: câu nhận xét, giá trần, "kéo căng" | `src/ui/dash-ticker.js` | `src/screener/comment.js` | `comment`, `exchange-move` |
| Biểu đồ | `src/ui/charts.js` | `src/indicators/indicators.js` | `charts`, `indicators` |
| **Theo dõi** | `src/ui/dash-watch.js` | `src/dash/watch.js` | `dash-watch` |
| **Danh mục**: phí, lãi/lỗ, tỷ trọng, bán, lệnh đã đóng | `src/ui/dash-portfolio.js` | `src/dash/portfolio.js` | `dash-portfolio` |
| Danh mục: lưu trên máy, đồng bộ riêng | `src/ui/personal.js`, `src/ui/personal-sync.js` | cùng file | `personal`, `personal-sync` |
| **Ngành**: bảng ngành | `src/ui/dash-sector.js` | `src/dash/sector.js` | `dash-sector` |
| Ngành: P/E thị trường, tỷ lệ mã trên MA | `src/ui/dash-sector.js` | `src/dash/market.js` | `market` |
| Thanh tab, đầu trang | `src/ui/shell.js`, `src/ui/tabs.js`, `src/ui/viewport-shift.js` | | `tabs`, `viewport-shift` |
| Màu, cỡ chữ, khoảng cách | `styles.css` (màu ở đầu file) | | `contrast4d` |
| Mật khẩu, tải dữ liệu, băng vàng | `src/ui/loader.js` | `src/data/session.js` | `loader`, `session` |
| Cách viết số, ngày | | `src/shared/format.js` | `format` |
| Dữ liệu thiếu hoặc cũ | | `scanner/daily.mjs`, `scanner/fundscan.mjs`, `scanner/tcbs.mjs` | `daily`, `fundscan`, `tcbs` |

Con số hay muốn đổi (đều là **quy ước tự đặt**, chưa kiểm chứng bằng dữ liệu quá khứ):

| Con số | Ở đâu |
|---|---|
| Mốc chữ của điểm: Tốt 7,5 · Khá 6 · Trung bình 4 | `LABELS`, `src/dash/score.js` |
| Mức "Lọc theo điểm" | `SCORE_LEVELS`, `src/dash/score-filter.js` |
| Kéo căng so với MA20: 15% · RSI nóng: 75 | `STRETCH_MA20_PCT`, `RSI_OVERBOUGHT`, `src/screener/comment.js` |
| Cảnh báo tập trung: mã 30%, ngành 50% | `TICKER_LIMIT_PCT`, `INDUSTRY_LIMIT_PCT`, `src/dash/portfolio.js` |
| Thống kê lệnh đóng cần đủ 30 lệnh | `MIN_TRADES`, `src/dash/portfolio.js` |
| Nhật ký đo sau 5/10/20 phiên, cần 40 phiên mới kết luận | `HORIZONS`, `ENOUGH_SESSIONS`, `src/dash/journal.js` |

---

## E. Việc còn lại

### E1. Phải xem theo ngày

| Ngày | Xem gì | Bất thường thì |
|---|---|---|
| 23/12/2026, sau 16:30 | Lượt quét đầu có nhật ký: nhánh `data` có `journal.bin`, tab Lọc mở được Nhật ký tín hiệu | Gửi log bước quét cho Antigravity (log không chứa dữ liệu riêng) |
| 24–25/12 | HNX nghỉ giao dịch; mã HNX đứng giá cũ, có lượt quét bù khoảng 19:07 | Bình thường, chờ |
| 28/12 | Phiên đầu mã HNX trên HOSE. Mã phải mang nhãn HOSE, biên độ ±7%, không mất mã | `docs/van-hanh.md` mục 14. TCBS đổi nhãn kiểu gì **chưa ai kiểm được trước** |
| 1/7/2027 | Cổ tức năm 2026 bắt đầu được tính vào số năm trả | Không phải lỗi nếu số năm nhảy |

### E2. Chờ chủ dự án quyết — chưa trả lời thì không làm

1. **Ẩn hai bộ "Vừa cắt MA50" và "RSI quá bán trên MA200"** khỏi danh sách. Chỉ ẩn trên giao diện, giữ trong `PRESETS` để nhật ký vẫn ghi. Xong khi: danh sách không còn hai bộ, `journal.test.js` và `compat*` không phải sửa, bộ người dùng đã lưu từ hai bộ này vẫn mở được.
2. **Gộp "Breakout T+ A+" vào "Breakout T+"** thành công tắc "Chặt hơn". Hai bộ điều kiện giữ nguyên, nhật ký vẫn ghi riêng từng bộ.
3. **Đổi tên "Cổ tức tiền mặt bền" → "Cổ tức tiền mặt cao"** (bộ này không kiểm được độ bền). Đổi tham số tên ở `model.js`, giữ id `cashDividend`; sửa tên ở `FEATURES.md`. Đã thử: đúng một test đỏ, "presets: order, ids, on, all valid" trong `model.test.js`, sửa tên ở đó. Sonnet chat làm được.
4. **Bộ mới "Khoẻ khi thị trường yếu"**. Lưu ý: sẽ luôn trống khi VN-Index nằm trên MA50.

### E3. Đề xuất, làm được khi chủ dự án gật

1. **Theo dõi: cho biết mã đang lọt bộ mẫu nào.** Dùng lại `screen()`; file `dash-watch.js`, `watch.js`. Xong khi: có unit test cho mã lọt 0, 1, nhiều bộ; tải trang không chậm thấy rõ.
2. **Danh mục: nhãn "hàng về" T+2,5** cho lần mua mới. Phải kiểm lại quy định thanh toán hiện hành ở nguồn chính thức trước, và tính theo ngày giao dịch chứ không theo ngày lịch.

### E4. Lỗi nhỏ đã biết, không gấp

- Mã HNX/UPCoM giá dưới 1.000đ có thể bị báo nhầm là đóng cửa giá trần (`ceilingOf`, `comment.js`).
- Giá vốn trung bình có thể hiện lẻ nửa đồng (`dash-portfolio.js`).
- Nút "Quên mật khẩu" vẫn hiện khi đồng bộ riêng đang tắt (`sync-ui.js`).
- Link cuối trang cao 32 px, hơi nhỏ để bấm (`styles.css`).
- Các mục khác: `HANDOVER.md` mục 7.

### E5. Chưa kiểm được

Thanh tab lệch trên iPhone thật (iOS 26); số TCBS thật trong "Lọc theo điểm" và hai bộ mẫu mới; đồng bộ Gist với GitHub thật; điều khoản dữ liệu TCBS.

### E6. Đừng làm, kể cả khi thấy hay

- Tổng điểm, bảng "Top mã", giá mục tiêu, xác suất thắng, lời khuyên mua/bán.
- Chỉnh ngưỡng hay chọn "bộ tốt nhất" theo nhật ký khi chưa có 6–12 tháng dữ liệu.
- Tin Telegram về danh mục hay kết quả lọc (đã quyết bỏ; chỉ giữ tin sự cố máy quét).
- Thêm nguồn dữ liệu ngoài TCBS, thêm framework hoặc bước build.
