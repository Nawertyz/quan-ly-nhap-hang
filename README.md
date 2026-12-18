# Naw Store

Ứng dụng web quản lý nhập hàng, bán hàng, tồn kho và lợi nhuận cho cửa hàng online (React + Cloudflare Workers + D1).

**Demo:** https://naw-store.pages.dev — tài khoản `chu@nawstore.demo` (chủ cửa hàng), `nhanvien@nawstore.demo` (nhân viên); mật khẩu demo ghi trong CV.

## Dự án dùng để làm gì

Cửa hàng nhỏ nhập hàng Trung Quốc về bán online thường khó biết **lãi thật** của từng đơn, vì giá vốn phụ thuộc tỷ giá, phí ship nội địa và cân nặng. Naw Store giải quyết việc đó:

- Nhập lô hàng theo CNY và tỷ giá, tự tính giá vốn bình quân cho từng sản phẩm.
- Quản lý tồn kho; không cho bán vượt tồn hoặc để tồn âm.
- Quản lý đơn bán, cọc, thanh toán, hoàn tiền, trả hàng, khách hàng và chi phí.
- Báo cáo doanh thu, lợi nhuận theo ngày, xuất Excel; chủ và nhân viên dùng cùng lúc trên điện thoại hoặc máy tính.

## Cài và chạy

Cần Node.js 22 trở lên.

```bash
npm ci && npm --prefix worker ci
npm run build
npm run db:migrate:local
NAW_PASSWORD='MatKhauManh123' node worker/scripts/create-user.mjs --email chu@cuahang.vn --name "Tên chủ" > /tmp/owner.sql
(cd worker && npx wrangler d1 execute naw-store --local --file /tmp/owner.sql)
npm run dev:api
```

Mở http://127.0.0.1:8787 và đăng nhập bằng email, mật khẩu vừa tạo.

## Cách dùng

1. Lần đầu đăng nhập, bấm **Tạo cửa hàng**.
2. **Sản phẩm**: thêm sản phẩm.
3. **Nhập hàng**: nhập lô hàng (giá CNY, tỷ giá, phí ship, cân nặng); giá vốn được tính tự động.
4. **Đơn bán**: tạo đơn, ghi nhận cọc, thanh toán, trả hàng.
5. **Chi phí** và **Báo cáo**: xem lợi nhuận, xuất Excel.
6. **Cài đặt → Thành viên**: thêm nhân viên (quyền staff hoặc viewer).

## Kiểm thử

`npm test` (giao diện) · `npm run test:api` (API trên D1 cục bộ)

Tài liệu chi tiết: [docs/CHI_TIET.md](docs/CHI_TIET.md) · [QA_PORTFOLIO.md](QA_PORTFOLIO.md)
