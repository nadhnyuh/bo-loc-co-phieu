# Quyết định và lý do

File này thay cho lịch sử trò chuyện giữa chủ dự án và các AI trước. Đọc khi sắp đề xuất ý tưởng mới, hoặc thắc mắc "sao lại làm thế này". Quyết định mới hơn trong `HANDOVER.md` mục 8 thắng file này.

## 1. Làm việc với chủ dự án

- Không viết code, xem trên iPhone. Nói bằng thứ họ nhìn thấy ("ô mật khẩu", "nút Cổ tức"), không nói tên hàm.
- Muốn nghe **ý kiến thật**: nên hay không, vì sao. Hỏi "theo bạn có cần không?" thì trả lời thẳng, kể cả "không cần". Đừng gật cho qua.
- Góp ý thường kèm ảnh hoặc video. Xem kỹ rồi mới sửa. Câu mơ hồ thì nhắc lại cách hiểu trong một dòng.
- Một tin nhắn hay chứa nhiều việc. Liệt kê lại và báo từng việc, đừng để sót.
- Quy trình quen: làm trên nhánh → báo kết quả → chủ dự án duyệt → gộp → chủ dự án tự thử trên điện thoại. "Oke gộp" chỉ có hiệu lực cho lần đó.
- Quét dữ liệu là việc riêng, phải được duyệt riêng. Duyệt gộp không bao gồm duyệt quét.
- Thích gọn. Tính năng thừa thì bỏ hẳn, không để lại dòng cảnh báo hay nút tắt.

## 2. Đã quyết, đang áp dụng

| Quyết định | Vì sao |
|---|---|
| Chạy bằng GitHub Actions + Pages, không cần máy tính hay AI | Dùng được trên điện thoại, không tốn tiền, vẫn chạy khi không còn gói AI nào |
| Chỉ lấy dữ liệu từ TCBS | Các nguồn khác từng thử đã bỏ. API chính thức của TCBS chỉ có giá và khối lượng, cần Smart OTP, và khoá của nó đặt được lệnh nên rủi ro cao |
| Dữ liệu phải mã hoá, mở bằng mật khẩu | Repo công khai; chủ dự án muốn khoá dữ liệu vì điều khoản TCBS (điều khoản **chưa ai kiểm kỹ**) |
| Quét 15:05, quét bù 19:07 | Giá đã chốt; lượt sau bù khi lượt đầu thiếu |
| Mục tiêu bộ mẫu là **kỳ vọng dương**: thắng khoảng 45–60%, lãi trung bình từ 1,5 lần lỗ trung bình | Mục tiêu ban đầu là thắng 80%, không thực tế nên đã đổi |
| Ba điểm riêng (định giá, chất lượng, kỹ thuật) kèm lý do, **không cộng thành tổng** | Tổng điểm che mất chỗ yếu và dễ bị hiểu thành lời khuyên mua |
| Chấm điểm và Nhận định nhanh 4 lăng kính chạy hoàn toàn trên máy; AI ngoài dùng qua nút "Chép hồ sơ cho AI" (bỏ gọi Gemini API trực tiếp 01/01/2027) | Key miễn phí Google AI Studio không gọi được model mạnh và cài key trên điện thoại rườm rà; nhận định 4 lăng kính trên máy minh bạch, 0 đồng, không cần mạng, còn khi muốn AI ngoài phản biện sâu thì bấm Chép hồ sơ dán thẳng vào app AI sẵn có |
| Nhật ký tín hiệu chỉ ghi, không kết luận; chỉ ghi bộ mẫu | Cần dữ liệu thật nhiều tháng. Bộ tự tạo nằm trên máy người dùng nên máy quét không thấy |
| Telegram chỉ báo sự cố máy quét | Chủ dự án đã bỏ cả tin kết quả lọc lẫn phần cấu hình |
| Danh mục, theo dõi lưu trên máy; đồng bộ là tuỳ chọn, mã hoá trước khi gửi lên Gist, có mật khẩu riêng | Gist "bí mật" vẫn đọc được nếu biết đường dẫn; mật khẩu dữ liệu có thể đã chia sẻ cho người khác |
| Lãi/lỗ tính như TCBS, phí mua và phí bán tách riêng | Để số trên trang khớp với app TCBS |
| Bộ mẫu sửa, đổi tên, lưu chồng được, có nút khôi phục | Bản sửa nằm riêng; `PRESETS` trong code giữ nguyên |
| Mỗi bộ mẫu có ghi chú điểm yếu | Tránh tin một bộ lọc là "tốt nhất" |
| Mã chưa có ngành vẫn hiện trong kết quả | Ngành là thông tin phụ, không đáng để mất mã |
| Cổ tức tiền mặt và cổ phiếu tách riêng từng năm | Gộp 3 năm một con số thì không thấy năm nào bỏ trả |
| FCF lọc theo **tổng cộng dồn n năm**, không phải "năm nào cũng dương" | Một năm đầu tư lớn làm FCF âm là bình thường |
| ROIC gộp chung tiêu chí với ROE trong điểm chất lượng | Hai số đo gần cùng một thứ; để riêng là tính điểm hai lần |
| P/E thị trường gộp HOSE và HNX, không có UPCoM | UPCoM nhiều mã ít giao dịch, số dễ méo |
| Dòng VN-Index ghi vị trí so với MA20/50/200, màu theo MA50 và MA200 | Độ dốc MA20 nhiễu; MA20 ngắn nên không quyết định màu |
| Thẻ "Dòng tiền" là mức giao dịch (giá đóng cửa × khối lượng) so với trung bình 20 phiên trước; không dùng chữ "cá mập", "tiền thông minh" | Không chứng minh được tiền vào hay ra: lệnh nào cũng có người mua và người bán |
| Bộ "Khoẻ khi thị trường yếu" trống khi VN-Index trên MA50 | Cố ý, không phải lỗi |
| Điện thoại: hai thanh đứng yên, chỉ nội dung cuộn | Chrome trên iPhone làm hai thanh trôi; đã sửa theo video của chủ dự án |
| Phong cách "hiện đại, thoáng"; không giống thương hiệu TCBS, không nêu tên nhà đầu tư có thật | Chủ dự án chọn; tránh gây hiểu nhầm |

## 3. Đã thử rồi bỏ, đừng dựng lại

| Đã bỏ | Lý do |
|---|---|
| Tab "Hiệu quả", backtest, thống kê tín hiệu cũ (21/12) | Chủ dự án thấy thừa và yêu cầu bỏ sạch. Thay bằng Nhật ký tín hiệu |
| Tin Telegram kết quả lọc, file cấu hình Telegram (22/12) | Không dùng tới |
| "% mua chủ động" (21/12) | Số không khớp app TCBS. Thẻ "Dòng tiền" không đưa lại số này |
| Nút "Vừa cắt MA50", "RSI quá bán trên MA200" (ẩn 23/12) | Ẩn cho gọn, code còn giữ vì bộ đã lưu có thể đang dùng |
| CASA, CAR, DCF | Dữ liệu TCBS không đủ để tính |

`docs/tien-do.md` còn nhắc tới một số thứ trên vì đó là lịch sử. Thấy mâu thuẫn thì theo file này.

## 4. Để ngỏ

- Chưa có bằng chứng bộ lọc nào chọn mã tốt hơn ngẫu nhiên. Đợi nhật ký có 6–12 tháng rồi mới bàn chỉnh ngưỡng.
- Nhãn "Mới lọt" và "Hàng về" đã làm ở nhánh `nhat-ky-dai-han`, đã gộp `main` 23/12 (`9b7951e`).
