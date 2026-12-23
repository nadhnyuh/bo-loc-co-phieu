# Gói B: sửa lỗi bộ lọc và chấm điểm, thêm cờ rủi ro và dòng kẹt sàn

Trạng thái: **chủ dự án duyệt 23/12, đã làm xong** trên nhánh `goi-b-23-12`, đã duyệt gộp `main` 23/12. Số trong tài liệu là số giả hoặc số quy ước, không phải số TCBS.

## Mục đích
Đợt rà soát 23/12 thấy vài chỗ app loại oan mã tốt, khen quá tay mã đang ở đỉnh lãi và chưa nhắc rủi ro ngay lúc xem kết quả. Gói này sửa đúng các chỗ đó.

## Cách làm đã cân nhắc
- **A. Chỉ sửa lỗi:** nhanh, nhưng rủi ro vẫn nằm sâu trong trang phân tích mã.
- **B. Sửa lỗi + cờ rủi ro + dòng kẹt sàn (chủ dự án chọn):** thấy rủi ro ngay ở kết quả lọc và Danh mục, thêm chữ trên thẻ.
- **C. Thêm cảnh báo báo cáo cũ, lý do mua, tương quan danh mục:** để sau.

## 1. Bộ lọc mẫu
- **Ngân hàng chất lượng:** NIM tối thiểu 3% → **2,5%**. Điều kiện đổi nên nhật ký tín hiệu của riêng bộ này tính lại từ đầu.
- **Tăng trưởng chất lượng:** giữ nguyên điều kiện. Khi không có số "EBIT/lãi vay" mà nợ vay/vốn chủ **≤ 0,05** thì coi là đạt (không vay thì không có lãi phải trả). Không biết nợ, hoặc nợ cao hơn, thì vẫn là thiếu dữ liệu. Áp dụng cho cả bộ lọc tự tạo có đặt mức tối thiểu; ngân hàng không áp dụng.
- Ghi chú bộ đầu tư: nói rõ app **không có** ý kiến kiểm toán, phải tự xem báo cáo.

## 2. Chấm điểm
- **Lãi ở đỉnh:** khi lãi 12 tháng gần nhất ≥ **2 lần** bình quân 5 năm, P/E và PEG tính theo lãi bình quân, kèm lý do. Mã tăng đều dưới khoảng 50%/năm không bị ảnh hưởng. Câu nhắc hiện có (từ 1,5 lần) giữ nguyên.
- **Lãi ngoài hoạt động chính nhưng đều:** đủ 5 năm có lãi và năm thấp nhất ≥ **60%** bình quân thì P/E, PEG tính theo lãi thật, bỏ mức trần 5 điểm Chất lượng. Tiêu chí tỷ trọng lãi cốt lõi vẫn chấm như cũ. Đây là suy đoán "lãi lặp lại được": TCBS không tách lãi công ty liên kết, câu chữ phải nói vậy. Không đủ điều kiện thì chấm như hiện nay.
- Đang ở đỉnh (≥ 2 lần) thì không tính là "lãi đều" (bổ sung khi làm: nếu không, một năm lãi vọt từ ngoài hoạt động chính lại được bỏ mức trần).
- Mã dính cả hai trường hợp: dùng hệ số lớn hơn, không nhân chồng.
- **Bỏ ý "lấy số thấp hơn giữa tăng LNST và tăng EPS".** TCBS chia lãi các năm trước cho cùng một số cổ phiếu nên hai số gần như bằng nhau; sửa cũng không có tác dụng.

## 3. Cờ rủi ro
Thẻ nhỏ ở kết quả lọc và Danh mục, tối đa 2 cờ, theo thứ tự dưới. Trang phân tích mã hiện đủ cờ kèm giải thích. Không cộng thành điểm, không dùng để lọc, không gửi Telegram. Thiếu dữ liệu thì không hiện cờ.

| Cờ | Điều kiện | Áp dụng |
|---|---|---|
| Dòng tiền âm | Dòng tiền kinh doanh 12 tháng < 0 | Doanh nghiệp thường |
| Lãi ở đỉnh | Như mục 2 | Mọi mã đủ 5 năm |
| Vừa gọi thêm vốn | Vốn mới trong 4 quý ≥ 10% vốn chủ đầu kỳ | Mọi mã |
| Ít lãi cốt lõi | Lãi cốt lõi < 50% lãi trước thuế | Doanh nghiệp thường |

"Vốn mới" = giá trị sổ sách/cp hiện tại − 4 quý trước − EPS 4 quý. Đây là số ước tính, thay cho cờ "lãi tăng mà EPS không tăng". Đã thử tay trên 3 mã: hai mã có vốn chủ tăng vượt xa lãi giữ lại thì nhảy rõ, mã còn lại quanh 0. Cổ tức tiền mặt làm số này thấp đi. Dữ liệu đã có sẵn trong lượt gọi hiện tại, nhưng cờ chỉ xuất hiện sau lượt quét cơ bản kế tiếp (hằng tuần).

## 4. Kẹt sàn 3 phiên (Danh mục, tính số lượng mua)
Thêm một dòng: "Nếu kẹt sàn 3 phiên ngay sau khi mua: lỗ khoảng 31 triệu, gấp 3,1 lần mức dự tính."
Tính: giá mua × (1 − biên độ)³, gồm phí và thuế đã nhập. Biên độ HOSE 7%, HNX 10%, UPCoM 15% theo sàn của mã. Không nhập mã hoặc không biết sàn: tính 7% và ghi rõ. Không làm tròn bước giá nên luôn ghi "khoảng".

## 5. Câu chữ
Theo dõi: thêm chú thích "Nhiều bộ lọc dùng chung điều kiện xu hướng, nên lọt nhiều bộ không có nghĩa là chắc chắn hơn."

## Không làm
Điểm tổng, "Top mã", giá mục tiêu, khuyên mua bán, thêm bộ lọc mới, thêm lượt gọi TCBS.

## Kiểm tra
Unit test cho từng ngưỡng (ngay dưới, đúng, ngay trên) và khi thiếu dữ liệu; test trình duyệt cho cờ ở 390 px và dòng kẹt sàn; điều kiện các bộ mẫu khác không đổi.

## Rủi ro
- Mọi ngưỡng là quy ước, chưa chứng minh giúp sinh lời.
- Mã tăng trưởng rất nhanh (trên khoảng 50%/năm) cũng bị coi là lãi ở đỉnh.
- Lãi bất thường lặp lại 5 năm liền vẫn qua được mục 2.
- Lãi đều 5 năm nhưng năm gần nhất tăng dưới 2 lần nhờ một khoản bất thường thì không còn bị trừ điểm.
- Sáp nhập có thể làm cờ gọi vốn hiện nhầm. Cờ tính theo số trên mỗi cổ phiếu, nên phụ thuộc việc TCBS chỉnh giá trị sổ sách các quý cũ theo số cổ phiếu hiện tại, và có thể bỏ sót đợt phát hành giá bằng hoặc thấp hơn giá trị sổ sách.
