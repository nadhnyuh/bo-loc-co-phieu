# AGENTS.md — đọc file này trước, đủ để bắt đầu

Dành cho AI chạy được lệnh trong repo (Antigravity, Claude Code, Codex…). Đừng đọc hết tài liệu: xem bảng ở mục 3 để biết việc nào cần đọc thêm mục nào.

Trả lời chủ dự án bằng **tiếng Việt, ngắn, không thuật ngữ**. Chủ dự án không viết code, dùng iPhone, tự kiểm trang thật bằng mắt.

## 1. Dự án trong 5 dòng

- Bộ lọc cổ phiếu Việt Nam chạy trên điện thoại: https://nadhnyuh.github.io/bo-loc-co-phieu/
- Nhánh `main` chứa **code**. Gộp vào `main` là trang thật đổi theo sau vài phút.
- Nhánh `data` chứa **dữ liệu đã mã hoá** (`*.bin`), do GitHub Actions tự quét từ TCBS rồi ghi vào. Người dùng nhập mật khẩu trên trang để giải mã.
- `scanner/` là máy quét. `src/screener/` và `src/dash/` là phép tính. `src/ui/` là phần vẽ. `src/shared/` dùng chung.
- JavaScript thuần (Node 24, ES modules). Không framework, không bước build, không thư viện phụ thuộc.

## 2. Không được làm

1. **Không tự gộp/đẩy vào `main` khi chưa duyệt kế hoạch, không tự chạy workflow** khi chủ dự án chưa đồng ý cho đúng lần đó. Khi chủ dự án **đã duyệt kế hoạch triển khai** và làm xong (unit + e2e + CI GitHub xanh, `git log HEAD..origin/main` rỗng), **tự tạo PR và gộp thẳng vào `main`** (`gh pr merge --rebase --delete-branch`), không hỏi duyệt gộp lần hai. Không force push.
2. **Không đụng nhánh `data`**: không commit vào, không xoá file nào, nhất là `journal*.bin` (nhật ký tín hiệu, mất là không dựng lại được).
3. **Không hỏi, không tìm, không ghi ra** mật khẩu dữ liệu, token TCBS, GitHub, Gist, Telegram. Không giải mã file `.bin`. Repo và log Actions đều công khai, nên cũng không in dữ liệu TCBS hay mã chủ dự án đang nắm giữ ra log, test hay tài liệu.
4. **Không sửa test cho xanh.** Test đỏ là code sai, trừ khi chủ dự án vừa duyệt đổi đúng hành vi đó.
5. **Không đổi tên, đổi thứ tự** loại điều kiện hay `FUND_METRICS`: chỉ thêm vào cuối. Không sửa điều kiện trong `PRESETS` khi chưa được duyệt. Bộ lọc người dùng đã lưu nằm trên máy họ và sẽ hỏng.
6. **Không dùng `innerHTML`** với dữ liệu. Dữ liệu vào trang qua `textContent`/`title` (hàm `h()`).
7. **Không thêm** nguồn dữ liệu ngoài TCBS, framework, bước build, tổng điểm, bảng "Top mã", giá mục tiêu, xác suất thắng, lời khuyên mua bán.
8. **Không nói "đã test", "đã xong"** khi chưa chạy. Chưa kiểm được thì ghi rõ là chưa.

Đầy đủ: `HANDOVER.md` mục 5. Vì sao lại quyết như vậy: `docs/quyet-dinh.md`.

## 3. Việc nào, đọc gì thêm

| Việc | Đọc thêm (chỉ mục này) | Thường sửa ở |
|---|---|---|
| Đổi giao diện, chữ, màu | `docs/ban-giao.md` D | `src/ui/`, `styles.css` |
| Trang tính sai, hiện sai | `docs/ban-giao.md` D, `HANDOVER.md` mục 7 | `src/dash/`, `src/screener/` |
| Thêm điều kiện lọc hoặc chỉ số | `HANDOVER.md` mục 6, `FEATURES.md` | `model.js`, `evaluate.js`, `view.js`, `fund.js` |
| Đổi một con số (ngưỡng, mốc điểm) | bảng "Con số hay muốn đổi" ở cuối `docs/ban-giao.md` D | theo bảng |
| Hai thanh trên dưới bị trôi khi lướt | `HANDOVER.md` mục 7, "Khung điện thoại" | `src/ui/shell.js`, `scroller.js`, `styles.css` |
| Trang hỏng, dữ liệu cũ, tin Telegram báo lỗi | `docs/cuu-ho.md` trước, rồi `docs/van-hanh.md` | `scanner/`, thường không phải sửa code |
| Ý tưởng mới | `docs/ban-giao.md` E, `docs/quyet-dinh.md` | xem đã quyết hay từng thử bỏ chưa |

Chưa rõ file nào: tra bảng D, "thấy gì trên trang → mở file nào".

## 4. Cách làm một việc

Mỗi khối là một lệnh, chạy lần lượt. Đã chạy thật trên Linux; e2e chưa ai thử trên Windows, nếu không chạy được thì dựa vào kết quả trên GitHub và ghi rõ trong báo cáo.

**Bước 1. Tách nhánh mới từ `main`** (tên không dấu, ví dụ `sua-mau-nut`):

```
git switch main
```
```
git pull
```
```
git switch -c <ten-nhanh>
```

**Bước 2. Nói kế hoạch**: sửa file nào, test nào, rủi ro gì. Chờ chủ dự án đồng ý rồi mới sửa.

**Bước 3. Viết test trước, thấy nó đỏ, rồi sửa code cho xanh.** Phép tính đặt ở `src/dash/` hoặc `src/screener/` (hàm thuần). `src/ui/` chỉ vẽ.

**Bước 4. Chạy đủ hai loại test:**

```
npm test
```

Đúng: `# fail 0`, và `# pass` từ **1312** trở lên.

Lần đầu trên máy, cài trình duyệt để chạy e2e:

```
npm install --no-save --no-package-lock playwright@1.63.0
```
```
npx playwright install chromium
```

Rồi chạy, vài phút:

```
npm run e2e -- --trace off
```

Đúng: mọi kịch bản đạt, từ **94** trở lên. Dữ liệu trong e2e là dữ liệu giả, không cần mật khẩu.

Đổi giao diện thì chụp và **tự xem** ảnh khổ 390 × 844, cả nền sáng lẫn nền tối.

**Soát kỹ trước khi đẩy/gộp (bắt buộc):** Tự rà lại toàn bộ diff và kiểm tra các trường hợp biên với dữ liệu TCBS thật (phân trang/giới hạn số quý, thứ tự mảng, trường rỗng/null, tên bị che `<...>`, dữ liệu cũ từ `prev` khi fallback). Chỉ đẩy và xin duyệt gộp khi code, logic và toàn bộ test đã ổn — không gộp vội để sót lỗi.

**Bước 5. Ghi lại:** thêm 1–3 dòng lên đầu `HANDOVER.md` mục 8. Cập nhật ngay sau mỗi việc xong, không dồn đến cuối. Đổi tính năng thì sửa `FEATURES.md`. Xong một việc trong `docs/ban-giao.md` E thì xoá dòng đó. Số test tăng thì sửa hai con số ở bước 4.

**Bước 6. Commit, đẩy nhánh** (không phải `main`), đợi workflow "Kiem tra code" trên GitHub xanh cả `unit` và `e2e`:

```
git push -u origin <ten-nhanh>
```

**Bước 7. Báo cáo theo mẫu ở mục 6 rồi dừng**, chờ chủ dự án duyệt.

**Bước 8. Chỉ khi được duyệt:** kiểm tra `main` chưa ai đổi, tạo Pull Request rồi gộp thẳng qua GitHub, đợi trang triển khai, mở trang thật xem có ô mật khẩu và không lỗi.

```
git fetch origin
```
```
git log --oneline HEAD..origin/main
```

Lệnh trên **không in ra dòng nào** nghĩa là `main` chưa ai đổi, gộp được. Có in ra dòng nào thì dừng và báo chủ dự án.

```
gh pr create --base main --head <ten-nhanh> --fill
```
```
gh pr merge <ten-nhanh> --rebase --delete-branch
```

`gh pr merge` bị GitHub từ chối thì dừng và báo chủ dự án, không force.

## 5. Dừng lại và hỏi khi

- Cần gộp `main`, chạy workflow, hay đổi điều kiện một bộ lọc mẫu.
- Không tái hiện được lỗi. Xin ảnh hoặc video, đừng sửa thử.
- Đã sửa hai lần vẫn đỏ. Nói rõ đã thử gì, thấy gì.
- Yêu cầu trái với mục 2, hoặc với một quyết định trong `docs/quyet-dinh.md`.
- Việc hoá ra lớn hơn nhiều so với kế hoạch đã nói.

## 6. Mẫu báo cáo

```
Đã làm: <1–3 dòng, người không biết code đọc hiểu>
Test: unit … đạt / … hỏng; e2e … đạt / … hỏng; GitHub: xanh / đỏ / chưa chạy
Bạn thử trên iPhone: <bấm gì, phải thấy gì>
Chưa kiểm được: <…>
Nhánh: <ten-nhanh>. Bạn duyệt gộp vào main không?
```

## 7. Bẫy đã gặp

- `main` có unit test đỏ thì **máy quét ngừng lấy dữ liệu**, vì `scan.yml` chạy unit test trước khi quét.
- `compat2b.test.js`, `compat3b.test.js` đỏ nghĩa là bạn vừa đổi điều kiện một bộ mẫu, không phải test sai.
- E2e đạt trên máy bạn vẫn có thể hỏng trên GitHub (Chromium khác bản). Kết quả trên GitHub là kết quả cuối.
- Workflow "Quet co phieu" dùng phiên đăng nhập TCBS thật. Ô `rotate_data` luôn để tắt.
- Trên điện thoại chỉ `#page` cuộn, `body` đứng yên. Dùng `window.scrollTo` sẽ không có tác dụng; gọi `scroller()`.
- Dữ liệu trên máy bạn không mở được là bình thường: bạn không có mật khẩu. Việc cần số thật thì nhờ chủ dự án xem trên điện thoại.
- TCBS MCP có thể giới hạn số quý trả về mỗi lần gọi (vd `getFinancialRatioForNonBank` trả 8 quý từ `fromYear`) và có thể che tên cổ đông lớn thành `<SENSITIVE_ENTITY>`, đồng thời điền chính mã cổ phiếu đang xem vào cột `ticker` của cổ đông cá nhân. Luôn xử lý nối chặng theo năm, lọc tên bị che và kiểm tra biên khi đụng nguồn TCBS.
