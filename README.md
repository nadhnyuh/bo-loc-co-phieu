# Bộ lọc cổ phiếu (đang thử nghiệm)

Bộ lọc cổ phiếu Việt Nam, dữ liệu lấy từ máy chủ MCP chính thức của TCBS. Đây là dự án cá nhân, không phải sản phẩm của TCBS.

Giai đoạn hiện tại: thử xem GitHub Actions có tự gọi được TCBS hằng ngày không.

- `login.html`: trang đăng nhập TCBS một lần, chạy trên trình duyệt, lấy mã gia hạn để lưu vào GitHub Secrets.
- `spike/check.mjs` + workflow "Thu ket noi TCBS": lượt gọi thử từ GitHub. Không in mã bí mật ra nhật ký.
