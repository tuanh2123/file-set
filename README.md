# CloudFiles

Website quản lý và lưu trữ file trên GitHub (`tuanh2123/file-set`, nhánh `main`, thư mục lưu trữ `file/`), triển khai bằng **HTML, CSS, JavaScript** thuần trên **GitHub Pages**, kết nối **Firebase Realtime Database** (SDK CDN `11.10.0`) và **GitHub REST API**.

## Tính năng chính
- Không có đăng nhập / đăng ký, mở web dùng ngay.
- Tự đọc cấu hình và token mã hóa từ node `/github-token` trên Firebase Realtime Database.
- Giải mã token cục bộ trên trình duyệt bằng **AES-GCM 256-bit** + **PBKDF2-SHA256 (250,000 iterations, salt 16 bytes, IV 12 bytes, ciphertext Base64)**. Không lưu mật khẩu két hay token plaintext.
- Upload file (nhị phân và văn bản), tải file xuống, duyệt thư mục, tạo thư mục (`.gitkeep`), tạo file mới, sửa nội dung file văn bản, xóa file, tìm kiếm, xem dung lượng và trạng thái kết nối.

## Cấu hình Firebase Realtime Database URL
Kiểm tra chính xác `databaseURL` trong **Firebase Console > Realtime Database** và cập nhật vào `firebase-config.js` nếu cần.

## Quyền GitHub Fine-grained Token
Tạo token tại `https://github.com/settings/personal-access-tokens/new`:
- Repository access: Only select repositories -> chọn `file-set`
- Repository permissions:
  - `Contents`: Read and write
  - `Metadata`: Read-only
