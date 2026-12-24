# Bàn giao — BẮT ĐẦU TỪ ĐÂY

Chủ dự án đọc **A** (giao ai, bắt đầu thế nào, câu lệnh dán sẵn). **B** là quy tắc cho Sonnet trong khung chat (chỉ đọc, không chạy được lệnh), Antigravity đọc `AGENTS.md` trước, **C** chỉ là ghi chú thêm. **D** là bản đồ file, **E** là việc còn lại; cả hai đều dùng.

Trạng thái 23/12/2026: trang và máy quét đang chạy, không có tính năng dở dang. Không có gói Claude nào thì mọi thứ vẫn tự chạy trên GitHub.

| Cần gì | Đọc file |
|---|---|
| Có gì đó hỏng | `docs/cuu-ho.md` |
| Quy tắc và cách làm một việc, bản ngắn cho AI chạy được lệnh | `AGENTS.md` |
| Kiến trúc, quy tắc đầy đủ, cách thêm điều kiện | `HANDOVER.md` (mục 3, 5, 6) |
| Trang có những tính năng gì | `FEATURES.md` |
| Lịch quét, tin Telegram, secret | `docs/van-hanh.md` |
| Vì sao lại quyết như vậy, thứ gì đã thử rồi bỏ | `docs/quyet-dinh.md` |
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

1. Cài ba thứ: Node 24 (`nodejs.org`), Git (`git-scm.com`), GitHub Desktop (`desktop.github.com`).
2. Trong GitHub Desktop đăng nhập GitHub, chọn **File → Clone repository** → `nadhnyuh/bo-loc-co-phieu`. Nhớ thư mục nó tải về.
3. Tải Antigravity ở `antigravity.google/download`, cài, đăng nhập bằng tài khoản Google.
4. Bấm biểu tượng **New Project** (thư mục có dấu cộng) ở thanh bên trái → **Add Folder** → chọn thư mục vừa tải → **Create**.
5. Quyền chạy lệnh: **Settings → General → Permissions → Permission Preset**, để **Request Review** (mặc định, hỏi trước khi chạy). Đừng chọn **Turbo**.
6. Dán câu "Buổi đầu" ở A4. Trả lời đúng rồi mới giao việc.

Antigravity tự đọc `AGENTS.md` mỗi lần mở dự án, nên không cần dán lại quy tắc và không cần đưa lịch sử trò chuyện cũ.

Nó không đẩy được nhánh lên GitHub thì bấm **Publish branch** trong GitHub Desktop, không đưa token cho nó.

**Trước khi đồng ý gộp, hỏi ba điều:** test đạt bao nhiêu, đã xem ảnh chụp màn hình chưa, phần nào chưa kiểm được. GitHub phải xanh cả `unit` và `e2e`.

### A4. Câu lệnh dán sẵn

Thay phần trong `< >` rồi dán. AG là cho Antigravity, S là cho Sonnet trong khung chat.

**AG1. Buổi đầu**

```
Đọc AGENTS.md và docs/quyet-dinh.md. Chưa sửa file nào.
Kiểm tra máy: Node có phải bản 24 không, rồi chạy unit test và e2e theo AGENTS.md mục 4.
Sau đó trả lời ngắn bằng tiếng Việt:
1. Unit và e2e đạt bao nhiêu, hỏng bao nhiêu, chép nguyên dòng kết quả.
2. Trang lấy code từ nhánh nào, dữ liệu từ nhánh nào.
3. Năm điều bạn không được làm trong repo này.
4. Việc nào ở docs/ban-giao.md phần E1 sắp tới ngày phải xem.
Không commit, không đẩy gì, không chạy workflow. Không hỏi tôi mật khẩu hay token.
```

Trả lời đúng: từ 1128 unit và 87 e2e, 0 hỏng; code ở `main`, dữ liệu ở `data`.

**AG2. Giao việc mới** (nó đưa kế hoạch, bạn xem, đồng ý thì bấm **Proceed**)

```
/plan Làm theo AGENTS.md.
Việc: <mô tả, kèm ảnh nếu có>.
Xong khi: <tôi nhìn thấy gì trên trang>.
Kế hoạch viết cho người không biết code: tôi sẽ thấy gì khác, sửa file nào, test nào, rủi ro gì. Nếu bạn thấy không nên làm thì nói thẳng.
Chờ tôi đồng ý mới sửa. Làm trên nhánh mới, xong thì dừng chờ tôi duyệt gộp.
```

**AG3. Sửa lỗi**

```
Làm theo AGENTS.md.
Lỗi: <thấy gì, ở tab nào, máy nào, từ lúc nào>. Đáng lẽ phải: <thế nào>.
Tìm nguyên nhân trước, đưa bằng chứng là file và dòng code. Viết test tái hiện lỗi, thấy nó đỏ, rồi mới sửa.
Không tái hiện được thì nói thẳng và hỏi thêm, đừng sửa thử.
Làm trên nhánh mới, xong thì dừng chờ tôi duyệt gộp.
```

**AG4. Kiểm tra hằng tuần**

```
Chỉ đọc, không sửa, không chạy workflow. Repo nadhnyuh/bo-loc-co-phieu.
1. Các lượt "Quet co phieu" 7 ngày qua: lượt nào hỏng, vì sao.
2. "Kiem tra code" trên main có xanh không.
3. Nhánh data: manifest.json ghi phiên nào, có trễ so với ngày giao dịch gần nhất không.
4. docs/ban-giao.md phần E1: việc nào tới ngày.
Báo tôi trong 6 dòng. Không giải mã file .bin, không hỏi mật khẩu.
```

**AG5. Duyệt gộp** (chỉ dán khi bạn đã đồng ý)

```
Tôi duyệt gộp nhánh <tên nhánh> vào main, chỉ lần này. Làm theo AGENTS.md mục 4 bước 8.
Trước khi gộp: "Kiem tra code" trên GitHub phải xanh cả unit và e2e, và main chưa ai đổi. Không đúng thì dừng, báo tôi. Không force push.
Gộp xong: đợi trang triển khai, mở trang thật kiểm có ô mật khẩu và không lỗi. Không chạy workflow "Quet co phieu".
Báo tôi: đã kiểm gì, chưa kiểm được gì.
```

**S1. Sửa nhỏ**

```
Bạn hỗ trợ sửa repo nadhnyuh/bo-loc-co-phieu. Bạn không chạy được lệnh, nên không nói "đã test".
Đọc docs/ban-giao.md (phần B, D, E), rồi HANDOVER.md mục 5.
Việc: <mô tả, ảnh>. Bắt đầu từ: <lúc nào, vừa sửa gì; để trống nếu là việc mới>.
Chưa thấy nội dung file thì nói tên file cần gửi rồi dừng. Trả lời đúng mẫu ở phần B.
```

**S2. Hỏi cách tính**

```
Đọc FEATURES.md và docs/ban-giao.md phần D. Không sửa gì.
Câu hỏi: <…>.
Trả lời ngắn bằng tiếng Việt, ghi rõ câu nào lấy từ tài liệu và ở mục nào, câu nào là suy đoán.
Tài liệu không có thì nói tên file code cần gửi rồi dừng. Không khuyên mua hay bán.
```

**S3. Trang hỏng**

```
Đọc docs/cuu-ho.md trước, rồi docs/van-hanh.md mục 2 và 14.
Tôi thấy: <chép tin Telegram hoặc mô tả, kèm ảnh>. Từ lúc: <giờ, ngày>. Trước đó có sửa code không: <có/không>.
Nói nguyên nhân dễ xảy ra nhất và cách kiểm chứng, rồi chỉ tôi từng bước bấm trên điện thoại, mỗi lần một bước.
Không bảo tôi xoá nhánh data, xoá journal*.bin, đổi TOKEN_KEY, chạy rotate_data, hay dán mật khẩu/token vào đây.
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

## C. Antigravity, hoặc AI nào chạy được lệnh

Quy tắc, lệnh từng bước, kết quả đúng, mẫu báo cáo và bẫy đã gặp đều ở **`AGENTS.md`**. Phần này chỉ bổ sung:

- Trang không có bước build; muốn xem thử thì mở bằng một server tĩnh ở thư mục gốc của repo.
- E2e chia được 4 phần chạy song song bằng biến `E2E_SHARD`, từ `1/4` tới `4/4`. Trên macOS, Linux: `E2E_SHARD=1/4 npm run e2e -- --trace off`. Trên PowerShell: gõ `$env:E2E_SHARD='1/4'`, rồi `npm run e2e -- --trace off` (cú pháp chuẩn của PowerShell, chưa chạy thử với repo này).
- Unit test đã chạy đạt trên bản tải về kiểu Windows (xuống dòng CRLF). E2e **chưa chạy thử trên Windows**; hỏng ở đó mà GitHub vẫn xanh thì báo chủ dự án, đừng sửa code trang để chiều máy mình.

---

## D. Bản đồ: thấy gì trên trang → mở file nào

Test unit nằm ở `test/unit/`. Cột cuối là file test cần gửi kèm hoặc xem lại.

| Trên trang | Phần vẽ | Phần tính | Test |
|---|---|---|---|
| **Lọc**: bộ mẫu, tên, ghi chú điểm yếu | `src/ui/main.js` | `src/screener/model.js` (`PRESETS`) | `model`, `compat2b`, `compat3b` |
| Lọc: ô nhập điều kiện, câu mô tả, tên cột | `src/ui/view.js` | `src/screener/model.js` | `view`, `model` |
| Danh mục: ô nhắc "Có cổ tức chưa ghi" | `src/ui/dash-portfolio.js` | `pendingDividends`, `skipDividends` trong `src/dash/portfolio.js`; `skipDivs` trong `src/ui/personal.js`, `personal-sync.js` | `dash-portfolio`, `personal`, `personal-sync` |
| Lọc: khối điều kiện gập lại khi chọn bộ mẫu | `src/ui/main.js` (`foldFilter`, `pickPreset`) | | `run.mjs` (e2e) |
| Lọc: điều kiện "n quý liên tiếp", "n năm" (EPS, ROE, ROIC, FCF cộng dồn…) | `src/ui/view.js` (nhãn, ghi chú) | `src/screener/model.js` (`FUND_N`), `evaluate.js` | `model`, `cot-loi`, `roic` |
| Lọc: mã đạt hay không đạt | `src/ui/main.js` | `src/screener/evaluate.js` (`evalCondition`, `screen`) | `evaluate` |
| Lọc: lưu, đổi tên, xoá, xuất/nhập bộ | `src/ui/presets.js` | cùng file | `presets`, `presets-ui` |
| Lọc: "Lọc theo điểm" | `src/ui/main.js` | `src/dash/score-filter.js` | `score-filter` |
| Lọc: Nhật ký tín hiệu | `src/ui/journal-ui.js` | `src/dash/journal.js`, ghi bởi `scanner/journal.mjs` | `dash-journal`, `journal` |
| Lọc: nhãn "Mới lọt" | `src/ui/main.js` (`previousPicks`), `src/ui/view.js` | `newSince` trong `src/dash/journal.js` | `dash-journal` |
| Mã: nút quay lại "‹ …" | `src/ui/dash-ticker.js` | `src/ui/shell.js` (`backName`, `back`), `placeName` trong `src/ui/tabs.js` | `tabs`, `run.mjs` (e2e) |
| **Mã**: trang chi tiết, so VN-Index 5/20/60 phiên, cùng ngành | `src/ui/dash-ticker.js` | `src/dash/ticker.js` | `dash-ticker` |
| Mã: phần ghim trên đầu (tra mã, Vừa xem, mã đang xem, nút trước/sau) | `src/ui/dash-ticker.js`, `stepBar` trong `src/ui/view.js`, `.ma-top` trong `styles.css` | `src/dash/trail.js` | `dash-ticker` |
| Lọc: cây "+ Thêm điều kiện", nhóm điều kiện gập được | `src/ui/main.js`, `addTree` ở `src/ui/view.js` | `addTypeGroups` | `cond-groups4d` |
| Mã: biểu đồ theo quý, tab ROE, ROIC, CFO, FCF | `src/ui/dash-ticker.js`, `src/ui/charts.js` | `roicOf` trong `src/shared/fund.js`, chuỗi quý từ `scanner/fundscan.mjs` | `roic`, `fundscan` |
| Mã: 3 điểm định giá, chất lượng, kỹ thuật | `src/ui/dash-ticker.js` | `src/dash/score.js` | `score` |
| Cờ rủi ro ở Lọc, Danh mục, Mã | `src/ui/view.js`, `dash-portfolio.js`, `dash-ticker.js` | `src/dash/flags.js` | `goi-b` |
| Mã: câu nhận xét, giá trần, "kéo căng" | `src/ui/dash-ticker.js` | `src/screener/comment.js` | `comment`, `exchange-move` |
| Biểu đồ | `src/ui/charts.js` | `src/indicators/indicators.js` | `charts`, `indicators` |
| Mã: tra theo tên công ty, "Đi nhanh tới mục", "Mã cùng ngành" | `src/ui/dash-ticker.js`, `matchList` trong `src/ui/view.js` | `searchTickers`, `industryPeers` trong `src/dash/ticker.js` | `dash-ticker` |
| Số trên tab, thông báo có nút "Hoàn tác" | `src/ui/shell.js` (`drawAlerts`, `message`) | `src/dash/alerts.js` | `alerts` |
| **Theo dõi** (kể cả vuốt để xóa, "Gần mức") | `src/ui/dash-watch.js` | `src/dash/watch.js` | `dash-watch` |
| **Danh mục**: phí, lãi/lỗ, tỷ trọng, bán, lệnh đã đóng, "Hàng về" | `src/ui/dash-portfolio.js` | `src/dash/portfolio.js` | `dash-portfolio` |
| Danh mục: nhắc sao lưu | `src/ui/dash-portfolio.js` | `src/dash/backup.js` | `backup` |
| Danh mục: lưu trên máy, đồng bộ riêng | `src/ui/personal.js`, `src/ui/personal-sync.js` | cùng file | `personal`, `personal-sync` |
| **Ngành**: bảng ngành | `src/ui/dash-sector.js` | `src/dash/sector.js` | `dash-sector` |
| Ngành: P/E thị trường, tỷ lệ mã trên MA, thẻ "Dòng tiền" | `src/ui/dash-sector.js` | `src/dash/market.js` | `market` |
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
| Nhật ký đo sau 5/10/20 phiên, cần khoảng 40/80/160 phiên mới kết luận (8 đợt không chồng nhau) | `HORIZONS`, `enoughSessions`, `src/dash/journal.js` |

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

Đã làm ở nhánh `nhat-ky-dai-han` (đã gộp `main` 23/12 ở `9b7951e`, chưa kiểm trên iPhone thật và số liệu thật):

1. ~~Nhãn "Mới lọt"~~ **Xong** ở tab Lọc. Tab Theo dõi chưa có nhãn này.
2. ~~Danh mục: nhãn "Hàng về"~~ **Xong**: bán được từ 13:00 ngày T+2, đếm theo ngày giao dịch. Căn cứ: quyết định 109/QĐ-VSD (19/8/2022), phân bổ xong trước 13:00 ngày T+2, chỉ đếm ngày làm việc; tra ngày 23/12/2026 qua bài của công ty chứng khoán và báo, chưa đọc văn bản VSDC hiện hành. Ngày nghỉ lễ sắp tới chưa trừ.

Đợt `dong-tien` (đã duyệt gộp `main` 23/12): thẻ "Dòng tiền phiên" ở tab Ngành và dòng VN-Index theo MA20/50/200. Xem trên iPhone với số thật; không cần quét lại.

Đợt `chi-so-nganh` (đã duyệt gộp `main` 23/12): trung vị ngành tính cả mã đang xem; thẻ "Biên lợi nhuận, tồn kho và phải thu theo quý"; nợ vay ròng/vốn chủ; biểu đồ 8 quý và 2 chỉ số mới cho ngân hàng. Số mới chỉ có sau một lượt quét cơ bản (`scan.yml`, `mode=fund`). Khi xem trên iPhone: mở hai mã cùng ngành, trung vị phải giống nhau; đối chiếu dự phòng/lợi nhuận và xoá nợ của một ngân hàng với TCBS.

Đợt `gap-gon` (đã duyệt gộp `main` 23/12): gập bớt phần ít xem ở tab Mã, Danh mục, Ngành; chỉ giao diện. Muốn đổi ô nào luôn hiện ở "Chỉ số cơ bản" thì sửa `KEY_TILES` trong `src/ui/dash-ticker.js`. Lùi lại bản trước: `5e54918`.

Đợt `ux-trua` (gộp `main` 24/12): tra theo tên công ty, "Mã cùng ngành", "Đi nhanh tới mục", số trên tab, "Hoàn tác", "Gần mức", nhắc sao lưu, thống kê theo khoảng thời gian; chỉ giao diện. Lùi lại bản trước: `6d6575c`. Cố ý không làm: xem khi mất mạng (service worker, dễ kẹt bản cũ và khó gỡ), vuốt ngang để chuyển mã (đụng cử chỉ quay lại của iPhone), lịch sự kiện/cổ tức sắp tới (máy quét không lấy dữ liệu này).

Đợt `diem-9` (24/12): sửa theo bản chấm điểm độc lập: vốn chủ âm trong bộ lọc, ô nhắc cổ tức chưa ghi, thứ tự cột kết quả, nút "Tất cả bộ mẫu", phần ghim tab Mã thấp hơn. Không cần quét lại. Hàng "Vừa xem" giữ ghim theo yêu cầu của chủ dự án. Lùi lại bản trước: `60ee18b`.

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
