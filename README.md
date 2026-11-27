# CodeFlow IDE (VS Code Core + Gợi ý code liên tục theo tên file HTML, CSS)

IDE soạn thảo HTML/CSS nhẹ, xây dựng trực tiếp từ mã nguồn `vscode` (Monaco editor core, theme chuẩn VS Code, HTML/CSS language services & Emmet) với tính năng **gợi ý code liên tục theo tên file** và **Live Preview**.

## 1. Đưa lên GitHub Pages (Static 100%)

Thư mục [`public/`](./public) hoạt động hoàn toàn tĩnh (không cần backend Node):
- Tự động dùng `localStorage` để lưu các tệp mẫu (`index.html`, `style.css`, `login.html`, `login.css`) và mọi tệp bạn tạo mới.
- Nút **Thư mục** hỗ trợ mở trực tiếp thư mục trên máy qua `showDirectoryPicker()` trên trình duyệt hỗ trợ (Chrome / Edge qua HTTPS).
- Tất cả tài nguyên dùng đường dẫn tương đối nên chạy tốt cả ở root domain lẫn subpath `https://<username>.github.io/<ten-repo>/`.

### Cách deploy lên GitHub Pages khi up toàn bộ thư mục `ide`
1. Push toàn bộ thư mục `ide/` lên nhánh `main` trên GitHub (file `.gitignore` đã tự bỏ qua `node_modules/`, còn workflow [`.github/workflows/pages.yml`](./.github/workflows/pages.yml) sẽ tự động chỉ deploy thư mục `public/`).
2. Trên repository GitHub, vào **Settings → Pages → Source**, chọn **GitHub Actions**.
3. Mở tab **Actions** chờ workflow chạy xong (~30–60 giây) rồi truy cập link GitHub Pages để sử dụng ngay.

*(Cách thay thế nếu không dùng Actions: copy riêng nội dung `public/` lên nhánh `gh-pages` và chọn **Deploy from a branch**.)*

## 2. Chạy trên máy (Local Node server)

```bat
node server.mjs
```
Hoặc chạy file `start-ide.bat`, sau đó truy cập `http://127.0.0.1:4173`. Khi chạy qua `server.mjs`, IDE sẽ đọc/ghi trực tiếp vào thư mục `workspace/` (hoặc thư mục tùy chọn trên ổ đĩa).

## 3. Chạy kiểm thử

```bat
node --test tests/suggester.test.mjs
```
