# Test Plan

| Cấp | Công cụ | Phạm vi | Môi trường |
|---|---|---|---|
| Unit (frontend) | Vitest + jsdom | công thức tiền/doanh thu/giá vốn, Excel, API client, ảnh | Node 22 |
| Unit (API) | Vitest trong workerd | số thập phân, giá vốn, nhận dạng ảnh, giờ VN | `@cloudflare/vitest-plugin` |
| Integration / API / DB | Vitest trong workerd + D1 cục bộ thật (SQLite) | mọi endpoint, trigger, ràng buộc, phân quyền, đồng thời | migrations thật được áp trước khi chạy |
| Parity / Regression | `run-parity.sh` | Cùng chuỗi thao tác ngẫu nhiên trên PostgreSQL gốc và Worker + D1; so kết quả và toàn bộ trạng thái sau mỗi bước | PostgreSQL 19 + wrangler dev |
| DB remote | Cloudflare API | schema + 7 phép thử hành vi trên D1 remote | D1 `naw-store` |
| Migration | export → import → reconcile | dữ liệu sinh từ hệ thống cũ | PostgreSQL → D1 cục bộ |
| E2E / Manual-like | playwright-core + Chrome | đăng nhập, CRUD, giao đơn, chi phí, báo cáo, đăng xuất, phân quyền; desktop 1366 & điện thoại 390 | wrangler dev + D1 cục bộ, dữ liệu mẫu |
| Security | test tích hợp + audit | cách ly cửa hàng, vai trò, CSRF, phiên, brute force, SQL injection, upload giả mạo, hash | |
| Performance | `bench.mjs` | p50/p95 7 endpoint × 50 lượt | cục bộ |

Tiêu chí đạt: 0 test thất bại, 0 sai lệch parity, 0 lỗi console/HTTP 5xx/tràn ngang trong E2E, đối soát KHỚP.
Không kiểm thử được (BLOCKED): Worker chạy trên Internet, dữ liệu Supabase thật, Safari iOS thật.
