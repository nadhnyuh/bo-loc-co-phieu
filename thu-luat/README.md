# Thử luật giao dịch trên quá khứ

Phép thử chạy riêng một lần, **không nằm trong app** và không gộp vào `main`. Mọi luật, phí và tiêu chí dưới đây chốt ngày 24/12/2026, **trước khi thấy bất kỳ kết quả nào**. Có kết quả rồi thì không sửa số để cho đạt.

Yêu cầu của chủ dự án: giữ 1–2 tháng; đánh ngắn hạn thì lỗ tối đa 5%.

## Mẫu
- Mọi mã đang niêm yết HOSE và HNX, tối đa 1.500 phiên gần nhất (khoảng 6 năm), chỉ từ TCBS. Bỏ nến của ngày chạy.
- Tại lúc có tín hiệu: ≥ 200 phiên lịch sử, giá trị giao dịch TB 20 phiên ≥ 10 tỷ.
- Chỉ mua khi VN-Index đóng cửa trên MA50. Tín hiệu lúc đóng cửa phiên t, mua giá mở cửa t+1; mở ở giá trần hoặc phiên sau không giao dịch thì bỏ.

## Ba luật mua
- **A · Vượt đỉnh**: đóng cửa trên đỉnh 50 phiên trước; 20 phiên trước dao động ≤ 15%; khối lượng ≥ 1,5 lần TB 20 phiên trước; trên MA50.
- **B · Hồi về MA20**: MA50 > MA200, MA50 cao hơn 20 phiên trước; 5 phiên gần nhất có chạm MA20; đóng cửa trên MA20 và trên đỉnh phiên trước.
- **C · Mạnh nhất tuần**: phiên cuối tuần, 10 mã tăng nhiều nhất 120 phiên trong các mã trên MA50.

## Ba cách bán
Cắt lỗ 5% giữ tối đa 20 phiên; cắt lỗ 5% giữ tối đa 40 phiên; cắt lỗ 10% giữ tối đa 40 phiên. Không chốt lời sớm.

- Hàng về chiều T+2 nên sớm nhất bán giá đóng cửa phiên T+2 nếu đã thủng mức cắt lỗ. Từ T+3: mở dưới mức cắt lỗ thì khớp giá mở, chạm trong phiên thì khớp đúng mức.
- Nằm sàn thì không bán được, chờ giá mở của phiên đầu tiên hết sàn. Vì vậy lỗ thật có thể quá 5%.

## Phí (giả định, chưa đối chiếu biểu phí thật)
Phí 0,15% mỗi chiều, thuế bán 0,1%, trượt giá 0,2% mỗi chiều. Báo thêm mức không phí và phí gấp đôi.

## So với gì
- VN-Index mua rồi giữ. Giá cổ phiếu đã điều chỉnh cổ tức còn VN-Index thì không, nên luật được lợi khoảng 1–2 điểm mỗi năm.
- **Mua ngẫu nhiên**: trung bình mọi mã đủ thanh khoản mua cùng ngày, bán cùng cách.
- Danh mục 10 suất bằng nhau, ưu tiên mã tăng mạnh nhất 120 phiên, tiền mặt không sinh lãi.

## Đạt khi đủ cả năm
1. Danh mục hơn VN-Index ≥ 3 điểm mỗi năm ở **cả hai** giai đoạn (đến hết 2024, từ 2025).
2. Hơn mua ngẫu nhiên, t ≥ 2 (sai số gom theo tháng).
3. Sụt sâu nhất không tệ hơn VN-Index.
4. Ít nhất 100 lệnh.
5. Trung bình mỗi lệnh vẫn dương khi phí gấp đôi.

Không luật nào đạt thì dừng, không làm trợ lý chọn mã. Có luật đạt thì vẫn phải ghi giấy ≥ 1–2 tháng trước khi dùng tiền thật.

## Giới hạn
- Thiếu các mã đã huỷ niêm yết nên kết quả đẹp hơn thật.
- Thử 9 tổ hợp cùng lúc: một tổ hợp đạt có thể do may mắn.
- Không thử được dòng tiền khối ngoại (TCBS chỉ có khoảng 60 phiên).
- Lệnh có giá nhảy quá 20% trong một phiên bị bỏ vì nghi dữ liệu lỗi; số lệnh bỏ có in ra.
- Tính tỷ lệ thắng của quá khứ, không phải xác suất thắng sắp tới.
