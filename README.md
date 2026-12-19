# Memento3D Web

Ứng dụng web của Memento3D, gồm trang cho khách hàng (catalog, tạo mô hình 3D, xem và tùy chỉnh mô hình, giỏ hàng, đặt hàng, thanh toán, theo dõi đơn) và các cổng làm việc cho nhân viên (quản trị, quản lý xưởng, kỹ thuật viên in, thủ kho).

Tài liệu chung của dự án (kiến trúc, nghiệp vụ, API, bảo mật, triển khai) nằm ở repo [Memento3D-Doc](https://github.com/Memento3D/Memento3D-Doc), thư mục `tai-lieu/`. README này chỉ ghi phần riêng của web.

## Công nghệ

React 19, TypeScript 6, Vite 8, Ant Design 6, TanStack Query 5 (dữ liệu server), TanStack Table/Virtual, React Router 7, axios, three.js (xem mô hình 3D), amCharts 5 (biểu đồ), framer-motion. Test bằng Vitest + jsdom, lint bằng oxlint.

## Cấu trúc

```text
src/
├── App.tsx              Khai báo route và RoleGuard cho từng cổng
├── services/            apiClient (axios, tự refresh token), service gọi API dùng chung
├── features/<miền>/     Trang, component, hook theo miền:
│                        auth, home, products, cart, orders, payment, customer,
│                        reconstruction, profile, legal, admin, manager, operator,
│                        warehouse, inventory, material, printjob, provider, driver
├── pages/               Trang kho, vật liệu, lệnh in dùng chung giữa các cổng
├── shared/realtime/     Kết nối SSE
├── contexts/, hooks/, lib/, utils/, types/, locales/, styles/
└── test/                Thiết lập test
```

## Các cổng theo vai trò

| Đường dẫn | Vai trò | Ghi chú |
|-----------|---------|---------|
| `/`, `/products`, `/cart`, `/checkout`, `/orders`, `/my-models`, `/create-keepsake`, `/profile` | Khách hàng | Đăng nhập tại `/login` |
| `/admin` | ADMIN | Người dùng, sản phẩm, đơn, thanh toán, máy in, dựng 3D, nhật ký, hệ thống |
| `/manager` | MANAGER (và ADMIN) | Đơn hàng, duyệt khả năng sản xuất, báo giá, xác nhận tiền mặt, kho, dashboard |
| `/operator` | OPERATOR | Lệnh in, quy trình resin, QC |
| `/warehouse` | WAREHOUSE | Nhập, xuất, điều chuyển, điều chỉnh, kiểm kê; chọn kho tại `/warehouse/select` |
| `/provider`, `/driver` | PROVIDER, DRIVER | **Chỉ là giao diện mẫu**: dữ liệu cố định trong code, backend chưa có API cho hai vai trò này |

Giao diện ẩn/hiện theo vai trò chỉ để tiện dùng; quyền thật do backend kiểm.

## Chạy ở máy dev

Yêu cầu Node 22 và backend chạy ở `http://localhost:8080` (xem README của Memento3D-Backend).

```powershell
npm ci
$env:VITE_API_BASE_URL = "http://localhost:5173/api/v1"
npm run dev
```

Mở `http://localhost:5173`. Vite proxy chuyển `/api` và `/oauth2/authorization` sang backend, nên đặt `VITE_API_BASE_URL` trỏ về chính cổng 5173 để tránh CORS. Có thể ghi biến này vào `.env.local` thay vì đặt mỗi lần.

## Biến môi trường

| Biến | Ý nghĩa |
|------|---------|
| `VITE_API_BASE_URL` | Địa chỉ API, nhúng vào bundle lúc build. Thiếu `/api/v1` ở cuối thì client tự thêm. Không đặt: dev dùng `http://localhost:8080`, bản build dùng `https://memento3d-backend.onrender.com` |

`.env.production` (được commit) đang trỏ backend trên Render. Đổi backend phải build lại.

## Lệnh

| Lệnh | Việc |
|------|------|
| `npm run dev` | Dev server cổng 5173 |
| `npm run build` | Kiểm kiểu (`tsc -b`) rồi build vào `dist/` |
| `npm run lint` | oxlint |
| `npm test` | Vitest |
| `npm run preview` | Xem bản build |
| `npm run deploy` | Build và deploy lên Cloudflare Workers (cần `npx wrangler login`) |

## Triển khai

- **Cloudflare Workers** (hiện tại): `npm run deploy`, cấu hình trong `wrangler.jsonc` (phục vụ `dist/`, fallback SPA).
- **Docker / VPS**: `Dockerfile` build bằng Node 22 rồi phục vụ tĩnh bằng nginx (`nginx.conf`). Bắt buộc truyền địa chỉ API lúc build:

  ```powershell
  docker build --build-arg VITE_API_BASE_URL=https://api.<domain>/api/v1 -t memento3d/web .
  ```

  Phương án VPS đầy đủ ở repo `Memento3D-Devops`, thư mục `vps/`.

## Lưu ý bảo mật

- Token lưu trong `localStorage`. Không chèn HTML từ dữ liệu người dùng (tránh `dangerouslySetInnerHTML`), vì lỗi XSS sẽ lộ token.
- Không hiển thị số liệu mẫu như số liệu thật khi API lỗi; hiển thị trạng thái lỗi hoặc rỗng.

## Tài liệu trong repo

`docs/` giữ các ghi chú kỹ thuật riêng của web (luồng mô hình, tùy chỉnh, đặt in custom, các đợt rà soát UX). Xem [docs/README.md](docs/README.md).
