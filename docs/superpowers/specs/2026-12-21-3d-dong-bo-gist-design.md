# 3d — Đồng bộ bộ lọc đã lưu giữa các thiết bị (Gist)

## Mục đích
Chủ dự án lưu bộ lọc trên điện thoại thì máy tính phải thấy, và ngược lại. Hiện chỉ có Xuất/Nhập tệp thủ công.

## Phạm vi
- Có: danh sách bộ lọc **của người dùng** (`bo-loc:presets:v1`), gồm thêm / sửa / đổi tên / xoá.
- Không: bộ lọc có sẵn, trạng thái bộ lọc đang mở, cấu hình Telegram, dữ liệu TCBS, mật khẩu dữ liệu.
- Mỗi người dùng (chủ dự án, bạn của chủ dự án) có token và gist riêng. Muốn chia sẻ thì vẫn dùng Xuất/Nhập.

## Các phương án
| Phương án | Ưu | Nhược |
|---|---|---|
| **A. Gist bí mật + token chỉ quyền Gist (chọn)** | Miễn phí; không cần máy chủ; API GitHub cho phép gọi từ trình duyệt (CORS); một token dùng cho mọi thiết bị | Phải dán token một lần ở mỗi thiết bị; token nằm trong localStorage |
| B. Ghi vào repo bằng token quyền repo | Không cần gist | Token quyền repo nguy hiểm hơn nhiều nếu lộ |
| C. Mã QR / đường dẫn chứa bộ lọc | Không token | Thủ công, không tự đồng bộ |

## Thiết kế (phương án A)
- **Cài đặt:** trong mục Bộ lọc có nút "Đồng bộ thiết bị". Người dùng dán token (classic, chỉ quyền `gist`; hoặc fine-grained, quyền tài khoản Gists: đọc và ghi). Trang gọi `GET /gists` để tìm gist có tệp `bo-loc-presets.json`. Nếu không có, trang tạo gist **bí mật** (`public:false`) với tệp đó. Lưu token và id gist vào localStorage (khoá riêng, không nằm trong tệp xuất). Có nút "Ngắt đồng bộ" để xoá token và id gist khỏi máy.
- **Định dạng tệp:** `{ v: 1, presets: [{ id, name, base, conditions, updatedAt }], deleted: [{ id, deletedAt }] }`. Không chứa dữ liệu TCBS.
- **Định danh mới:** dùng id ngẫu nhiên (`u-` + 10 ký tự từ crypto.getRandomValues) thay cho `u<n>`. Cách này cũng sửa lỗi id bị dùng lại sau khi xoá. Id cũ vẫn đọc được bình thường.
- **Mốc thời gian:** mỗi lần thêm, sửa hoặc đổi tên thì ghi `updatedAt` (ms). Xoá thì ghi bia mộ `{id, deletedAt}`; bia mộ giữ 90 ngày.
- **Hợp nhất** (hàm thuần, có test): gộp hai danh sách theo id.
  - Một bên xoá: bia mộ mới hơn `updatedAt` thì thắng.
  - Hai bên cùng sửa: `updatedAt` mới hơn thì thắng.
  - Cùng id, khác nội dung, cả hai không có `updatedAt` (bộ lọc cũ ở lần đồng bộ đầu): giữ cả hai, bản trên máy này nhận id mới.
  - Trùng tên sau khi gộp: thêm " (2)", " (3)"… vào bộ lọc thắng sau.
  - Bộ lọc không hợp lệ (`validPreset`) thì bỏ, đi qua `stripRemoved` như khi nhập.
- **Khi nào đồng bộ:**
  - lúc mở trang (kéo về, gộp, rồi đẩy lên nếu có thay đổi)
  - sau mỗi lần lưu / sửa / đổi tên / xoá (đẩy lên, chờ ~2 giây gom nhiều lần)
  - khi bấm "Đồng bộ ngay"
  - khi tab quay lại (visibilitychange), tối đa 1 lần mỗi 60 giây
- **Lỗi:**
  - mạng hoặc 5xx: giữ bản trên máy, báo "Chưa đồng bộ được, sẽ thử lại".
  - 401/403: báo "Token hết hạn hoặc thiếu quyền Gist", dừng tự đồng bộ.
  - 404 gist: báo, cho chọn tìm lại hoặc tạo mới.
  - Không bao giờ ghi đè gist bằng danh sách rỗng nếu chưa kéo về thành công lần nào.
- **Hiển thị:** một dòng trạng thái: "Đã đồng bộ lúc HH:MM", "Đang đồng bộ…" hoặc lỗi. Viết bằng textContent.
- **An toàn:**
  - Token không bao giờ in ra console, không nằm trong URL, không vào tệp xuất.
  - Chỉ gọi `https://api.github.com`. Header `Authorization: Bearer <token>`.
  - Hướng dẫn tạo token ghi trong docs/van-hanh.md.

## Để cho người làm quyết định
Bố cục chi tiết của ô cài đặt; tên hàm và tên tệp module (gợi ý `src/ui/sync.js` cho fetch + hợp nhất); cách giả lập fetch trong test và e2e.
