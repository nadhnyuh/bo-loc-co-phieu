# Bước 5: nhận xét tự động theo quy tắc (phương án A)

## Mục đích
Giúp chủ dự án đọc kết quả lọc nhanh hơn và tránh ảo tưởng: mỗi bộ lọc có một dòng số liệu kiểm định quá khứ (kèm cỡ mẫu), mỗi mã có tối đa 3 dòng nhận xét về những gì bộ lọc **không** kiểm tra (rủi ro, độ kéo căng, điểm cắt lỗ). Không tốn phí, lặp lại được, không cần tin tức hay AI.

## Đã chốt trước (góp ý 20/12, chủ dự án duyệt)
- Không lặp lại điều bộ lọc đã bắt buộc (vd bộ lọc đòi giá > MA50 thì không nói "giá trên MA50").
- Luôn kèm số lệnh. Dưới 30 lệnh: ghi "chưa đủ mẫu", **không** ghi tỷ lệ thắng.
- Kỳ vọng ≤ 0: cảnh báo ở **dòng đầu**.
- Mỗi mã tối đa 3 dòng; Telegram chỉ thêm nhận xét cho vài mã đầu, tin ≤ 4.096 ký tự.
- Không thêm icon Telegram (chủ dự án bỏ, 21/12).

## Dòng của bộ lọc
Nguồn: backtest (stats.backtest, hiện có cho Breakout T+) nếu có, nếu không thì thống kê theo dõi thật (live) của bộ lọc mẫu đó. Chỉ hiện khi bộ lọc đang chọn là bộ lọc mẫu **chưa sửa** điều kiện; bộ lọc đã sửa hoặc bộ lọc tự lưu thì không hiện số (số liệu không áp dụng), có thể ghi "Bộ lọc đã sửa — số liệu kiểm định không áp dụng".
- n < 30: "Kiểm định: N lệnh — chưa đủ mẫu để kết luận."
- kỳ vọng ≤ 0 (n ≥ 30): dòng đầu "Cảnh báo: kỳ vọng âm Y%/lệnh sau phí (N lệnh, 3 năm)."
- còn lại: "Kiểm định 3 năm: thắng X%, kỳ vọng Y%/lệnh, N lệnh (phí 0,5% mỗi chiều)."
- Có nhóm đối chứng và |kỳ vọng − kỳ vọng đối chứng| < 0,5 điểm %: thêm "ngang nhóm đối chứng — bộ lọc chưa tạo lợi thế".
- Live: dùng cùng quy tắc, ghi "Theo dõi thật" thay "Kiểm định 3 năm".

## Nhận xét từng mã (thứ tự ưu tiên, lấy tối đa 3; thiếu dữ liệu thì bỏ dòng, không đoán)
1. Đóng cửa bằng giá trần (theo biên độ sàn, dùng ceilingPrice sẵn có): "Đóng cửa giá trần — phiên sau dễ không mua được."
2. Kéo căng: giá cao hơn SMA20 ≥ 15% → "Giá cao hơn MA20 a% — đã kéo căng."; RSI14 ≥ 75 → "RSI a — vùng quá mua." (gộp 1 dòng nếu cả hai). Bỏ phần nào mà bộ lọc đang có điều kiện bật trên cùng chỉ số (RSI, khoảng cách giá–MA).
3. Cắt lỗ tham khảo (chỉ bộ lọc loại trade, kindOf): mức = max(đáy phiên, giá × 0,94), giống quy tắc cắt lỗ trong backtest: "Cắt lỗ tham khảo 46.200 (−4,4%)." Giá định dạng vi-VN như bảng.
4. Thanh khoản: GTGD TB20 < 1 tỉ/phiên → "Thanh khoản thấp (0,6 tỉ/phiên) — khó vào/ra." Bỏ nếu bộ lọc có điều kiện GTGD tối thiểu ≥ 1 tỉ.
Ngưỡng là hằng số đặt tên rõ trong một module, dễ chỉnh.

## Hiển thị
- Trang: dòng bộ lọc ngay trên bảng kết quả; nhận xét mã trong bảng chi tiết mã (mục "Nhận xét"). Chân: "Nhận xét tự động theo quy tắc, không phải khuyến nghị mua bán." Dữ liệu TCBS vào DOM chỉ qua textContent (helper h()).
- Telegram: dòng bộ lọc ngay sau dòng tiêu đề; 3 mã đầu mỗi mã thêm tối đa 2 dòng nhận xét thụt lề; cắt tin nếu > 4.000 ký tự. Không in dữ liệu TCBS ra console/log.

## Ràng buộc
- Một module thuần dùng chung cho trang và máy quét (vd src/screener/comment.js), có unit test.
- Kết quả lọc, bộ lọc mẫu và bộ lọc đã lưu không đổi.
- Không thêm lượt gọi TCBS.

## Quyết định của người viết (chủ dự án có thể chỉnh)
Ngưỡng 15% trên MA20, RSI 75, GTGD 1 tỉ, ngưỡng "ngang đối chứng" 0,5 điểm %, Telegram 3 mã × 2 dòng.
