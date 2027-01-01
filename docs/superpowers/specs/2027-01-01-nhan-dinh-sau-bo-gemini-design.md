# Thiết kế: Bỏ gọi Gemini API trực tiếp & Nâng cấp Nhận định nhanh 4 lăng kính

Ngày: 01/01/2027 · Nhánh: `nang-cap-nhan-dinh-bo-gemini`

## 1. Mục tiêu & Lý do
- Chủ dự án dùng gói Google AI Pro cho app Gemini/ChatGPT nhưng API key miễn phí ở Google AI Studio không gọi được `gemini-4-neon`, thao tác cấu hình key trên điện thoại rườm rà.
- Bỏ hẳn mục gọi Gemini API trực tiếp và cài đặt key/model; giữ duy nhất nút **Chép hồ sơ cho AI**.
- Nâng cấp mục **Nhận định nhanh** ngay trên máy thành bản đọc sâu theo 4 lăng kính đầu tư giá trị & phản biện ngược (100% số liệu TCBS sẵn có, 0 đồng, không cộng tổng điểm, không nêu tên nhà đầu tư có thật, không giá mục tiêu, không lời khuyên mua/bán).

## 2. Phương án đã chọn
- **Phương án 1 (đã duyệt):** Bản đọc sâu liền mạch 4 lăng kính trong bảng `Nhận định nhanh` (mở bằng nút `Nhận định` trên đầu tab Mã) + nút chính `Chép hồ sơ cho AI` kèm đầy đủ bối cảnh thị trường/ngành/sở hữu/cổ tức/chuỗi 4 quý.
- Loại Phương án 2 (2 tầng gập thêm nhiều lần bấm trên iPhone) và Phương án 3 (dồn hết sang Chép cho AI khiến đọc tại chỗ vẫn nông).

## 3. Cấu trúc thay đổi
1. **Xoá phần gọi Gemini API:** xoá `src/ui/ai-gemini.js`, gỡ UI/cache/CSS cài đặt & gọi Gemini ở `src/ui/dash-ticker.js` và `styles.css`.
2. **`quickAssessment` (`src/dash/ticker.js`):** trả về `{ overview, chips, flagCount, moat, valuation, risks, contradictions, checks, strengths, cautions }` (giữ `strengths`/`cautions` tương thích ngược):
   - `chips`: 3 điểm riêng (`Định giá`, `Chất lượng`, `Kỹ thuật`) + pha RRG ngày (và RRG tuần nếu khác).
   - `overview`: bối cảnh ngắn (vị thế giá MA50/MA200, VN-Index, ngành, trạng thái cờ rủi ro).
   - `moat` (*Lợi thế & Chất lượng kinh doanh*): ROE/ROIC bền hay nhờ đòn bẩy, xu hướng biên gộp, dòng tiền CFO/FCF, tiền mặt ròng/nợ vay, cổ tức tiền mặt, pha loãng vốn; nhánh ngân hàng soi bộ đệm dự phòng, nợ xấu, CIR, tăng trưởng tín dụng & LDR.
   - `valuation` (*Biên an toàn & Định giá*): P/E, P/B, EV/EBITDA so với trung vị ngành và P/E theo lãi bình quân 5 năm, đối chiếu P/B với ROE, vị thế giá so MA50/MA200/MA200 tuần.
   - `risks` (*Phản biện ngược — Rủi ro nằm ở đâu?*): cờ rủi ro đang bật + bộ phát hiện mâu thuẫn thực sự (cơ bản tốt vs giá dưới MA200/RRG suy yếu; giá kéo căng gặp lực xả; bẫy giá trị P/E rẻ lãi giảm; P/B đắt hơn ROE; lãi tăng nhưng CFO yếu/phải thu tăng; đòn bẩy cao trả lãi mỏng; ngân hàng tăng tín dụng nhanh kèm nợ xấu/bao phủ mỏng; thanh khoản mỏng) + điểm yếu cân bằng.
   - `checks` (*Câu hỏi cần tự kiểm*): 2–3 câu đo ni đóng giày theo đúng cờ/mâu thuẫn của mã đó.
3. **`aiBriefText` (`src/dash/ticker.js`):** bổ sung bối cảnh VN-Index & ngành, `ebitInt`, `newCap`, P/E bình quân 5 năm, doanh thu 4Q & CAGR 3N, cơ cấu sở hữu (`foreign`, `stateOwn`, `orgOwn`), cổ tức từng năm, chuỗi 4 quý (`roic`, `cfo`, `dInv`, `dRec`, `nm` / `coverage`, `nim`, `cir`, `provRate`), mâu thuẫn tự động phát hiện và khung prompt phản biện 4 mục.
4. **UI (`src/ui/dash-ticker.js`, `styles.css`):** sửa 3 biến CSS sai tên (`--r-sm`, `--good`, `--bad`), nút header `Nhận định` đồng bộ kích thước ≥ 44px, dải chip + 4 khối viền trái phân cấp màu + 1 nút chính full-width `Chép hồ sơ cho AI` đổi nhãn xác nhận tạm ~2 giây.
