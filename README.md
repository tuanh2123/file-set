# CloudFiles — Firebase + GitHub Storage

## Cấu trúc
- `index.html`: giao diện đăng nhập và quản lý tệp.
- `style.css`: giao diện responsive.
- `app.js`: Firebase Auth, Realtime Database, mã hóa token và GitHub API.
- `firebase-config.js`: cấu hình Firebase bạn cung cấp.
- `database.rules.json`: quy tắc bảo vệ dữ liệu theo UID.

## 1. Bật Firebase
Trong Firebase Console của project `cloud-file-49f35`:
1. Authentication → Get started → Sign-in method → bật **Email/Password**.
2. Realtime Database → Create Database.
3. Realtime Database → Rules: dán nội dung `database.rules.json` và Publish.
4. Authentication → Settings → Authorized domains: thêm domain GitHub Pages của bạn (ví dụ `username.github.io`).

`databaseURL` trong cấu hình đang dùng endpoint mặc định `https://cloud-file-49f35-default-rtdb.firebaseio.com`. Nếu Firebase Console hiển thị URL khác, thay `databaseURL` trong `firebase-config.js` bằng URL chính xác tại Realtime Database.

## 2. GitHub Token
Tạo Fine-grained personal access token:
- Repository access: Only select repositories → chọn repository cần quản lý.
- Repository permissions → Contents: Read and write.
- Metadata: Read-only (mặc định).

## 3. Cách hoạt động và bảo mật
- Người dùng đăng ký/đăng nhập bằng Firebase Authentication.
- Mỗi tài khoản có cấu hình kết nối tại `users/{uid}/github-token`.
- Token được mã hóa AES-GCM 256-bit trên trình duyệt bằng Web Crypto, dùng PBKDF2-SHA256 (250.000 vòng) và salt ngẫu nhiên trước khi lưu vào trường `github-token.token` trong Realtime Database. Cấu trúc dữ liệu gồm `owner`, `repo`, `branch`, `path` (mặc định `file/`), `token` (dữ liệu token đã mã hóa) và `createdAt`.
- Mật khẩu két không được lưu lên Firebase. Người dùng cần nhập lại để mở khóa token sau khi tải lại trang.
- Firebase Rules giới hạn mỗi người chỉ đọc/ghi nhánh UID của chính mình.
- Firebase Web API key không phải mật khẩu; quyền truy cập dữ liệu được bảo vệ bởi Authentication và Rules.

**Lưu ý bảo mật:** Đây là mã hóa phía trình duyệt, không phải hệ thống quản lý bí mật cấp máy chủ. XSS hoặc trình duyệt/thiết bị bị xâm nhập có thể làm lộ token khi két đang mở. Không lưu token có quyền rộng; không dùng chung tài khoản; bật 2FA GitHub. Nếu token từng bị lộ, hãy thu hồi và tạo token mới.

## 4. GitHub Pages
Upload toàn bộ file trong thư mục này lên repository website. Settings → Pages → Deploy from branch → `main` → `/ (root)`.


## Cấu trúc Firebase

```yaml
users/{uid}/github-token:
  owner: "tuanh2123"
  repo: "file-set"
  branch: "main"
  path: "file/"
  token:
    v: 1
    alg: "AES-GCM"
    salt: "..."
    iv: "..."
    cipher: "..."
  createdAt: 0
```

`token` là dữ liệu mã hóa, không phải token GitHub dạng rõ. Ứng dụng cũng tự chuyển cấu hình cũ từ `githubConnections` sang `github-token` khi đăng nhập.

## Repository được cấu hình sẵn
- GitHub owner: `tuanh2123`
- Repository: `file-set`
- Branch mặc định: `main`
- Thư mục lưu trữ: `file/`
- Tệp tải lên qua ứng dụng được lưu bên trong `file/`. Ứng dụng tự tạo thư mục này bằng `.gitkeep` nếu chưa tồn tại.
- Ứng dụng hỗ trợ upload dữ liệu nhị phân như ảnh, PDF và ZIP.
