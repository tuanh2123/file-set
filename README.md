# CloudFiles

Website quản lý và lưu trữ file trên GitHub (`tuanh2123/file-set`, nhánh `main`, thư mục `file/`) bằng HTML, CSS, JavaScript thuần.

## Cấu trúc tệp
- `index.html`: Giao diện ứng dụng
- `style.css`: Giao diện responsive tông xanh dương
- `app.js`: Xử lý giao diện, tìm kiếm, upload, chỉnh sửa, xóa, xem trước file
- `github-api.js`: Kết nối GitHub REST API
- `zip-crypto.js`: Giải nén tệp `.zip` có mật khẩu (hỗ trợ cả ZipCrypto và WinZip AES) và đóng gói `token.zip` có mật khẩu trực tiếp trên trình duyệt

## Cách sử dụng Token (.zip / .txt)
1. **Tải file token.zip:** Nhấn **Tải token.zip**, nhập GitHub Token và mật khẩu bảo vệ (nếu muốn) để tải tệp `token.zip` về máy.
2. **Nạp token.zip trực tiếp trên web:** Nhấn **Nạp .zip/.txt** (hoặc **Chọn .zip / .txt**), chọn tệp `token.zip`, nhập mật khẩu để giải nén trực tiếp trong trình duyệt và nạp token ngay lập tức.
