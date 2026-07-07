# Fialda Stock Screener

Trang tĩnh (HTML/CSS/JS thuần, không cần build) để lọc và xem dữ liệu cổ phiếu từ API nội bộ của Fialda (`GetDataByFilter`), host miễn phí bằng **GitHub Pages**.

## Cấu trúc file

```
index.html   — giao diện
style.css    — giao diện dạng "bảng điện" (trading terminal), quy ước màu VN: đỏ = tăng, xanh lá = giảm, vàng = tham chiếu
app.js       — gọi API, lọc/sắp xếp bảng, xuất CSV
```

## Cách đưa lên GitHub Pages

1. Tạo repo mới trên GitHub, ví dụ `fialda-screener`.
2. Đẩy 3 file trên lên repo (nhánh `main`):
   ```bash
   git init
   git add index.html style.css app.js README.md
   git commit -m "Fialda stock screener"
   git branch -M main
   git remote add origin https://github.com/<username>/fialda-screener.git
   git push -u origin main
   ```
3. Vào repo trên GitHub → **Settings → Pages** → mục "Build and deployment" chọn **Deploy from a branch**, chọn nhánh `main`, thư mục `/ (root)` → **Save**.
4. Sau ~1 phút, trang sẽ chạy tại `https://<username>.github.io/fialda-screener/`.

## Cách dùng

1. Mở trang, bấm **⚙ Thiết lập token**.
2. Mở `fwt.fialda.com` trên trình duyệt khác, đăng nhập, mở DevTools (F12) → tab **Network**, tìm request `GetDataByFilter`, copy 3 giá trị từ header: `appid`, `authorizations`, `sa`.
3. Dán vào ô tương ứng trên trang, bấm **Lưu token** (token được lưu trong `localStorage` của trình duyệt bạn — không gửi đi đâu khác).
4. Bấm **Tải dữ liệu**. Bảng sẽ hiện toàn bộ mã theo các sàn đã chọn.
5. Dùng ô tìm kiếm, các bộ lọc min/max theo cột số, hoặc bấm vào tiêu đề cột để sắp xếp.
6. Bấm **Xuất CSV** để tải kết quả đang lọc.

Token hết hạn theo phiên đăng nhập Fialda — khi API báo lỗi (401 hoặc "Lỗi khi gọi API"), lặp lại bước 2–3 để lấy token mới.

## ⚠️ Nếu bị chặn CORS

API này được thiết kế cho origin `https://fwt.fialda.com` (header `origin`, `referer`, `sec-fetch-site: same-site` trong request gốc). Khi gọi trực tiếp từ `github.io`, nhiều khả năng server Fialda sẽ trả lỗi CORS (trình duyệt báo "Failed to fetch" hoặc console báo `No 'Access-Control-Allow-Origin' header`). Đây là giới hạn phía server, không phải lỗi code.

**Cách kiểm tra:** mở trang đã deploy, bấm Tải dữ liệu, mở DevTools → Console xem lỗi cụ thể.

**Nếu đúng là bị chặn CORS**, cách khắc phục đơn giản nhất là thêm một proxy nhỏ đứng giữa (GitHub Pages tự nó không chạy được server, nên cần một dịch vụ serverless miễn phí):

### Dùng Cloudflare Worker làm proxy (miễn phí, ~5 phút)

1. Tạo tài khoản Cloudflare, vào **Workers & Pages → Create → Worker**.
2. Dán đoạn code sau, deploy:

```javascript
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const target = "https://fwtapi1.fialda.com" + url.pathname.replace("/proxy", "");

    const proxyReq = new Request(target, {
      method: request.method,
      headers: {
        "content-type": "application/json;charset=UTF-8",
        "accept": "application/json, text/plain, */*",
        "appid": request.headers.get("x-appid") || "",
        "authorizations": request.headers.get("x-authorizations") || "",
        "sa": request.headers.get("x-sa") || "",
        "abp.tenantid": "6",
        "origin": "https://fwt.fialda.com",
        "referer": "https://fwt.fialda.com/",
      },
      body: request.method === "POST" ? await request.text() : undefined,
    });

    const resp = await fetch(proxyReq);
    const body = await resp.text();

    return new Response(body, {
      status: resp.status,
      headers: {
        "content-type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "*",
      },
    });
  },
};
```

3. Trong `app.js`, đổi:
   ```javascript
   const API_URL = "https://fwtapi1.fialda.com/api/services/app/Stock/GetDataByFilter";
   ```
   thành URL Worker của bạn, ví dụ:
   ```javascript
   const API_URL = "https://your-worker-name.your-subdomain.workers.dev/proxy/api/services/app/Stock/GetDataByFilter";
   ```
   và đổi 3 header token trong `fetch()` thành `x-appid`, `x-authorizations`, `x-sa` (đã khớp sẵn với code Worker mẫu ở trên).
4. Commit + push lại, GitHub Pages sẽ tự cập nhật.

## Giới hạn cần biết

- Đây là API nội bộ (không công khai/không tài liệu) của Fialda — có thể thay đổi cấu trúc bất cứ lúc nào không báo trước.
- `app.js` tự dò cấu trúc JSON trả về (thử vài đường dẫn phổ biến như `result.items`, `result.data`...). Nếu không tìm thấy, mở Console để xem JSON gốc và tự chỉnh hàm `extractItems()` trong `app.js` cho khớp.
- Cột "biến động giá" dùng cho dải màu tăng/giảm ở đầu trang được đoán tên tự động (`Change`, `PriceChange`,...). Nếu không khớp tên cột thực tế, chỉnh hàm `guessChangeField()` trong `app.js`.
