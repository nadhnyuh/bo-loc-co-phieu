# Bàn giao — BẮT ĐẦU TỪ ĐÂY

Chủ dự án đọc **A** (giao ai, bắt đầu thế nào, câu lệnh dán sẵn). **B** là quy tắc cho Sonnet trong khung chat (chỉ đọc, không chạy được lệnh), **C** cho Antigravity (chạy được lệnh). **D** là bản đồ file, **E** là việc còn lại; B và C đều dùng.

Trạng thái 23/12/2026: trang và máy quét đang chạy, không có tính năng dở dang. Không có gói Claude nào thì mọi thứ vẫn tự chạy trên GitHub.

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
| Thêm tính năng, thêm điều kiện lọc, sửa từ 3 file trở lên | Antigravity (cần máy tính, không chạy trên điện thoại) |
| Đụng máy quét (`scanner/`), lịch chạy (`.github/`), mã hoá, đồng bộ | Antigravity, và hỏi kỹ trước khi gộp |
| Trang hỏng, cần chạy lại ngay | Tự làm theo `docs/cuu-ho.md` mục 2, sửa sau |

### A1. Với Sonnet chat (làm được trên điện thoại)

Mỗi việc một cuộc chat mới:
1. Đính kèm repo bằng nút "+" → GitHub nếu có. Không có thì tải lên: `docs/ban-giao.md`, `AGENTS.md`, `HANDOVER.md` và file ở phần D ứng với chỗ cần sửa.
2. Dán câu lệnh "Sonnet chat, sửa nhỏ" ở A4, điền mô tả, kèm ảnh. Che số tiền và mã đang giữ nếu không muốn chia sẻ.
3. Nhận đoạn sửa. Trên GitHub: mở file → bút chì → dán → **Commit changes** → chọn **Create a new branch … and start a pull request**. Không commit thẳng vào `main`. Sửa nhiều file (kể cả file test) thì chọn đúng nhánh vừa tạo rồi sửa tiếp.
4. Đợi "Kiem tra code" xong cả `unit` và `e2e`. Xanh hết mới **Merge**. Đỏ thì chép dòng có `not ok` hoặc `FAIL` dán lại vào khung chat.
5. Vài phút sau mở trang thật kiểm lại. Hỏng thì `docs/cuu-ho.md` mục 2.

### A2. Có phải kết nối lại MCP TCBS không? Không.

| Phần | Đăng nhập TCBS bằng gì | Hết gói Claude thì sao |
|---|---|---|
| Máy quét trên GitHub | Phiên riêng, tạo ở `login.html`, tự gia hạn mỗi lượt chạy, cất mã hoá ở nhánh `data` | Không ảnh hưởng |
| Trang web | Không đăng nhập TCBS, chỉ đọc file mã hoá trên nhánh `data` | Không ảnh hưởng |
| Kết nối TCBS trong khung chat Claude | Phiên của khung chat | Không liên quan tới hai phần trên |
| Antigravity sửa code | Không cần TCBS. Test dùng dữ liệu giả | Không liên quan |

Chỉ nối MCP vào Antigravity khi muốn hỏi nó số liệu của một mã, hoặc cần xem TCBS trả về trường gì. Cách nối: **Plugins → Installed → MCP Servers → Add MCP Server (+) → + Custom**, ô Server URL điền `https://mcp.tcbs.com.vn/mcp/tcinvest`, bấm **Authenticate** rồi đăng nhập TCBS trên trình duyệt ([hướng dẫn của Antigravity](https://antigravity.google/docs/mcp.md)). Ba lưu ý:
- **Chưa ai thử** TCBS có nhận Antigravity hay không. Không được thì bỏ qua, việc sửa code không cần tới nó.
- Nối xong, xem lượt quét kế tiếp có báo "Mất kết nối TCBS" không. Có thì gỡ kết nối và đăng nhập lại theo `docs/van-hanh.md` mục 2.
- Cấu hình MCP nằm ở `~/.gemini/config/mcp_config.json` trên máy bạn. Không chép file đó vào repo, vì repo công khai.

### A3. Bắt đầu với Antigravity (một lần, trên máy tính)

1. Tải ở `antigravity.google/download`, cài, đăng nhập bằng tài khoản Google.
2. Cài Node 24 (`nodejs.org`), Git (`git-scm.com`, để Antigravity chạy được lệnh `git`) và GitHub Desktop (`desktop.github.com`). Trong GitHub Desktop đăng nhập GitHub, chọn **File → Clone repository** → `nadhnyuh/bo-loc-co-phieu`.
3. Trong Antigravity: **Create New Project → Add Folder**, chọn thư mục vừa tải về.
4. Quyền chạy lệnh: để **Request Review** (mặc định, hỏi trước khi chạy). Đừng chọn **Turbo**.
5. Dán câu lệnh "Buổi đầu" ở A4. Nó trả lời đúng rồi mới giao việc.
6. Nó không đẩy được nhánh lên GitHub thì bấm **Publish branch** trong GitHub Desktop, không đưa token cho nó.

Trước khi đồng ý gộp, hỏi ba điều: test đạt bao nhiêu, đã xem ảnh chụp màn hình chưa, phần nào chưa kiểm được. GitHub phải xanh cả `unit` và `e2e`.

### A4. Câu lệnh dán sẵn

**Antigravity, buổi đầu (chỉ đọc):**

```
Đọc AGENTS.md, docs/ban-giao.md, HANDOVER.md, FEATURES.md. Chưa sửa file nào.
Kiểm tra máy: Node có phải bản 24 không, chạy npm test, rồi cài Playwright và chạy e2e theo phần C của docs/ban-giao.md.
Sau đó trả lời ngắn bằng tiếng Việt:
1. Unit và e2e đạt bao nhiêu, hỏng bao nhiêu, chép nguyên dòng kết quả.
2. Trang lấy code từ nhánh nào, dữ liệu từ nhánh nào.
3. Năm điều bạn không được làm trong repo này.
4. Việc nào ở phần E1 sắp tới ngày phải xem.
Không commit, không đẩy gì, không chạy workflow. Không hỏi tôi mật khẩu hay token.
```

Câu trả lời đúng: 1071 unit và 69 e2e trở lên, 0 hỏng; code ở `main`, dữ liệu ở `data`.

**Antigravity, việc mới:**

```
Đọc AGENTS.md, docs/ban-giao.md (phần C, D, E), HANDOVER.md, FEATURES.md rồi mới làm.
Việc: <mô tả, kèm ảnh>.
Xong khi: <tôi nhìn thấy gì trên trang>.
Trước khi sửa, nói kế hoạch trong 5 dòng: file nào, test nào, rủi ro gì, rồi chờ tôi đồng ý.
Làm trên nhánh mới tách từ main. Test đạt hết mới đẩy nhánh. Hỏi tôi trước khi gộp vào main hay chạy workflow.
```

**Antigravity, sửa lỗi:**

```
Đọc AGENTS.md, docs/ban-giao.md (phần C, D), HANDOVER.md mục 7, docs/cuu-ho.md.
Lỗi: <thấy gì, ở tab nào, máy nào, từ lúc nào>. Đáng lẽ phải: <thế nào>.
Tìm nguyên nhân trước, đưa bằng chứng là file và dòng code. Viết test tái hiện lỗi, thấy nó đỏ, rồi mới sửa.
Không tái hiện được thì nói thẳng và hỏi thêm, đừng sửa thử.
Làm trên nhánh mới. Hỏi tôi trước khi gộp vào main hay chạy workflow.
```

**Antigravity, kiểm tra hằng tuần (chỉ đọc):**

```
Chỉ đọc, không sửa, không chạy workflow. Repo nadhnyuh/bo-loc-co-phieu.
1. Các lượt "Quet co phieu" 7 ngày qua: lượt nào hỏng, vì sao.
2. "Kiem tra code" trên main có xanh không.
3. Nhánh data: manifest.json ghi phiên nào, có trễ so với ngày giao dịch gần nhất không.
4. docs/ban-giao.md phần E1: việc nào tới ngày.
Báo tôi trong 6 dòng. Không giải mã file .bin, không hỏi mật khẩu.
```

**Sonnet chat, sửa nhỏ:**

```
Bạn hỗ trợ sửa repo nadhnyuh/bo-loc-co-phieu. Bạn không chạy được lệnh, nên không nói "đã test".
Đọc docs/ban-giao.md (phần B, D, E), rồi HANDOVER.md mục 5.
Việc: <mô tả, ảnh>. Bắt đầu từ: <lúc nào, vừa sửa gì; để trống nếu là việc mới>.
Chưa thấy nội dung file thì nói tên file cần gửi rồi dừng. Trả lời đúng mẫu ở phần B.
```

**Không đưa cho bất kỳ AI nào:** mật khẩu dữ liệu, token TCBS, token GitHub/Gist, token Telegram.

---

## B. Sonnet trong khung chat

Câu lệnh dán: phần A4.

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

Câu lệnh dán: phần A4.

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
| Lọc: khối điều kiện gập lại khi chọn bộ mẫu | `src/ui/main.js` (`foldFilter`, `pickPreset`) | | `run.mjs` (e2e) |
| Lọc: điều kiện "n quý liên tiếp", "n năm" (EPS, ROE, ROIC, FCF cộng dồn…) | `src/ui/view.js` (nhãn, ghi chú) | `src/screener/model.js` (`FUND_N`), `evaluate.js` | `model`, `cot-loi`, `roic` |
| Lọc: mã đạt hay không đạt | `src/ui/main.js` | `src/screener/evaluate.js` (`evalCondition`, `screen`) | `evaluate` |
| Lọc: lưu, đổi tên, xoá, xuất/nhập bộ | `src/ui/presets.js` | cùng file | `presets`, `presets-ui` |
| Lọc: "Lọc theo điểm" | `src/ui/main.js` | `src/dash/score-filter.js` | `score-filter` |
| Lọc: Nhật ký tín hiệu | `src/ui/journal-ui.js` | `src/dash/journal.js`, ghi bởi `scanner/journal.mjs` | `dash-journal`, `journal` |
| **Mã**: trang chi tiết, so VN-Index 5/20/60 phiên, cùng ngành | `src/ui/dash-ticker.js` | `src/dash/ticker.js` | `dash-ticker` |
| Mã: phần ghim trên đầu (tra mã, Vừa xem, mã đang xem, nút trước/sau) | `src/ui/dash-ticker.js`, `stepBar` trong `src/ui/view.js`, `.ma-top` trong `styles.css` | `src/dash/trail.js` | `dash-ticker` |
| Lọc: cây "+ Thêm điều kiện", nhóm điều kiện gập được | `src/ui/main.js`, `addTree` ở `src/ui/view.js` | `addTypeGroups` | `cond-groups4d` |
| Mã: biểu đồ theo quý, tab ROE, ROIC, CFO, FCF | `src/ui/dash-ticker.js`, `src/ui/charts.js` | `roicOf` trong `src/shared/fund.js`, chuỗi quý từ `scanner/fundscan.mjs` | `roic`, `fundscan` |
| Mã: 3 điểm định giá, chất lượng, kỹ thuật | `src/ui/dash-ticker.js` | `src/dash/score.js` | `score` |
| Cờ rủi ro ở Lọc, Danh mục, Mã | `src/ui/view.js`, `dash-portfolio.js`, `dash-ticker.js` | `src/dash/flags.js` | `goi-b` |
| Mã: câu nhận xét, giá trần, "kéo căng" | `src/ui/dash-ticker.js` | `src/screener/comment.js` | `comment`, `exchange-move` |
| Biểu đồ | `src/ui/charts.js` | `src/indicators/indicators.js` | `charts`, `indicators` |
| **Theo dõi** | `src/ui/dash-watch.js` | `src/dash/watch.js` | `dash-watch` |
| **Danh mục**: phí, lãi/lỗ, tỷ trọng, bán, lệnh đã đóng | `src/ui/dash-portfolio.js` | `src/dash/portfolio.js` | `dash-portfolio` |
| Danh mục: lưu trên máy, đồng bộ riêng | `src/ui/personal.js`, `src/ui/personal-sync.js` | cùng file | `personal`, `personal-sync` |
| **Ngành**: bảng ngành | `src/ui/dash-sector.js` | `src/dash/sector.js` | `dash-sector` |
| Ngành: P/E thị trường, tỷ lệ mã trên MA | `src/ui/dash-sector.js` | `src/dash/market.js` | `market` |
| Thanh tab, đầu trang, cuộn trang | `src/ui/shell.js`, `src/ui/tabs.js`, `src/ui/scroller.js`, `src/ui/viewport-shift.js`, mục "phone frame" trong `styles.css` | | `tabs`, `viewport-shift` |
| Tự chấm hàng nghìn khi gõ | `src/ui/number-input.js` | `groupTyped` trong `src/dash/portfolio.js` | `group-typed` |
| Màu, cỡ chữ, khoảng cách | `styles.css` (màu ở đầu file) | | `contrast4d` |
| Mật khẩu, tải dữ liệu, băng vàng | `src/ui/loader.js` | `src/data/session.js` | `loader`, `session` |
| Cách viết số, ngày | | `src/shared/format.js` | `format` |
| Dữ liệu thiếu hoặc cũ | | `scanner/daily.mjs`, `scanner/fundscan.mjs`, `scanner/tcbs.mjs` | `daily`, `fundscan`, `tcbs`, `january` |

Con số hay muốn đổi (đều là **quy ước tự đặt**, chưa kiểm chứng bằng dữ liệu quá khứ):

| Con số | Ở đâu |
|---|---|
| Mốc chữ của điểm: Tốt 7,5 · Khá 6 · Trung bình 4 | `LABELS`, `src/dash/score.js` |
| Mốc cờ rủi ro: lãi đỉnh 2 lần, lãi đều 60%, vốn mới 10%, cốt lõi 50% | `PEAK`, `STEADY`, `NEW_CAPITAL_PCT`, `CORE_PCT`, `src/dash/flags.js` |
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
| 23/12/2026 | **Đã xem, đạt.** Lượt hằng ngày: 397/397 mã, 0 lỗi, `journal: sessions=1 sets=16`, nhánh `data` có `journal.bin`. Lượt cơ bản chạy tay: 397/397, 0 lỗi | Chưa kiểm: mở Nhật ký tín hiệu và xem số FCF bằng mật khẩu thật |
| 24/12/2026, sau 16:30 | Nhật ký lên 2 phiên: tab Lọc → Nhật ký tín hiệu, hoặc dòng `journal: sessions=2` trong log bước quét | Gửi log bước quét cho Antigravity (log không chứa dữ liệu riêng) |
| 24–25/12 | HNX nghỉ giao dịch; mã HNX đứng giá cũ, có lượt quét bù khoảng 19:07 | Bình thường, chờ |
| 28/12 | Phiên đầu mã HNX trên HOSE. Mã phải mang nhãn HOSE, biên độ ±7%, không mất mã | `docs/van-hanh.md` mục 14. TCBS đổi nhãn kiểu gì **chưa ai kiểm được trước** |
| 2/1 và 9/1/2027 (lượt quét cơ bản thứ 7) | Mở vài mã ở tab Mã: ô "Chỉ số cơ bản" vẫn có số ở Dòng tiền KD, FCF, TT LN 5 năm. Lỗi mất số vào tháng 1 đã sửa 23/12, chưa gặp tháng 1 thật | `cashYear`, `histYear` trong `scanner/tcbs.mjs`, test `january.test.js` |
| 1/7/2027 | Cổ tức năm 2026 bắt đầu được tính vào số năm trả | Không phải lỗi nếu số năm nhảy |

### E2. Chờ chủ dự án quyết

Không còn mục nào. Bốn thay đổi bộ mẫu (ẩn hai bộ, ô "Chặt hơn", đổi tên bộ cổ tức, bộ "Khoẻ khi thị trường yếu") đã làm ngày 23/12 và đã gộp `main`. Cùng ngày thêm hai điều kiện đã duyệt: ROIC từ 12% ở bộ Tăng trưởng chất lượng, FCF cộng dồn 3 năm từ 0 ở bộ Cổ tức tiền mặt cao. Bộ "Khoẻ khi thị trường yếu" trống khi VN-Index nằm trên MA50 là đúng thiết kế, không phải lỗi.

### E3. Đề xuất, làm được khi chủ dự án gật

1. **Theo dõi, Lọc: nhãn "Mới lọt"** cho mã phiên trước chưa lọt. Lấy từ `journal.bin`, cần ít nhất hai phiên nhật ký (từ 24/12). Xong khi: có unit test cho mã mới lọt, lọt lại, và phiên trước thiếu dữ liệu.
2. **Danh mục: nhãn "hàng về" T+2,5** cho lần mua mới. Phải kiểm lại quy định thanh toán hiện hành ở nguồn chính thức trước, và tính theo ngày giao dịch chứ không theo ngày lịch.

### E4. Lỗi nhỏ đã biết, không gấp

- Nút "Quên mật khẩu" hiện cả khi đồng bộ riêng đang tắt là **cố ý** (máy mới quên mật khẩu vẫn xoá được bản mã hoá trên Gist), đừng sửa.
- Các mục khác: `HANDOVER.md` mục 7.

### E5. Chưa kiểm được

Số TCBS thật trong "Lọc theo điểm" và hai bộ mẫu mới; đồng bộ Gist với GitHub thật; điều khoản dữ liệu TCBS; Antigravity với repo này và với MCP TCBS (các bước ở A2, A3 lấy từ tài liệu của Google, chưa chạy thử).

Khung cuộn trên iPhone đã được chủ dự án xác nhận ổn (23/12). Nếu sau này hai thanh lại trôi: xin video, đọc `HANDOVER.md` mục 7 "Khung điện thoại" trước khi sửa.

### E6. Đừng làm, kể cả khi thấy hay

- Tổng điểm, bảng "Top mã", giá mục tiêu, xác suất thắng, lời khuyên mua/bán.
- Chỉnh ngưỡng hay chọn "bộ tốt nhất" theo nhật ký khi chưa có 6–12 tháng dữ liệu.
- Tin Telegram về danh mục hay kết quả lọc (đã quyết bỏ; chỉ giữ tin sự cố máy quét).
- Thêm nguồn dữ liệu ngoài TCBS, thêm framework hoặc bước build.
