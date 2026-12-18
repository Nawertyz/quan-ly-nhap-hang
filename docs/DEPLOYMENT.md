# Deployment

## Hiện trạng (16/12/2026)
| Tài nguyên | Trạng thái |
|---|---|
| D1 `naw-store` (096401ad-610a-4eb9-a915-2c73916bbbd8, APAC) | **Đã tạo**, schema 0001 đã áp dụng, `d1_migrations` đã ghi nhận, trống dữ liệu |
| Worker `naw-store` + giao diện | **BLOCKED**: môi trường làm việc không được phép kết nối `api.cloudflare.com` để tải mã và tệp tĩnh; connector Cloudflare không chuyển được các tệp nhị phân (ảnh, bundle) |
| Không đụng tới | Worker `ai`, `m`, D1 `naw-store-qa-20261215` có sẵn trong tài khoản |

## Triển khai (máy chủ sở hữu hoặc GitHub Actions)
```bash
cd quan-ly-nhap-hang-main
npm ci && npm --prefix worker ci && npm run build
cd worker && npx wrangler login
npx wrangler d1 migrations apply naw-store --remote   # báo "No migrations to apply" vì đã áp dụng
npx wrangler deploy                                   # → https://naw-store.<subdomain>.workers.dev
NAW_PASSWORD='…' node scripts/create-user.mjs --email <email chủ> --name "<tên>" > owner.sql
npx wrangler d1 execute naw-store --remote --file owner.sql && rm owner.sql
```
Hoặc: GitHub → Actions → *Deploy to Cloudflare* (cần secret `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, biến `WORKERS_SUBDOMAIN`).

## Kiểm tra sau triển khai
1. `curl https://naw-store.<subdomain>.workers.dev/api/health` → `{"ok":true,"migrations":1,…}`.
2. `curl -i …/api/me/profile` → 401.
3. Đăng nhập, Tạo cửa hàng (nếu chưa chuyển dữ liệu), tạo 1 sản phẩm, 1 đơn nhập → nhập kho, 1 đơn bán → giao, kiểm tra Tổng quan.
4. Chạy E2E trên bản thật: `NAW_EMAIL=… NAW_PASSWORD=… node worker/scripts/e2e/run-e2e.mjs --base https://… --out docs/screenshots/live` (chỉ trên dữ liệu thử).

## Tên miền riêng
Cloudflare Dashboard → Workers → naw-store → Settings → Domains & Routes → Add Custom Domain (tên miền phải ở Cloudflare DNS).

## Rollback
- Mã: `npx wrangler rollback` (về phiên bản Worker trước).
- Dữ liệu: `npx wrangler d1 time-travel restore naw-store --timestamp <ISO>` (7 ngày).
- Toàn hệ thống: hệ thống Supabase cũ vẫn chạy cho tới khi chủ sở hữu đồng ý chuyển đổi chính thức.
