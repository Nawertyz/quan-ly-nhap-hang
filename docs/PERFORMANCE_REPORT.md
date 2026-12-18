# Performance Report

Môi trường: `wrangler dev` (workerd + D1 cục bộ), dữ liệu mẫu (8 sản phẩm, 5 đơn, 3 đơn nhập), 50 lượt/endpoint, tuần tự.

| Endpoint | p50 (ms) | p95 (ms) |
|---|---|---|
| GET /api/auth/session | 7,6 | 13,9 |
| GET products | 10,1 | 14,9 |
| GET orders (kèm khách, dòng, thanh toán) | 13,6 | 19,1 |
| GET imports (kèm dòng) | 12,4 | 16,1 |
| GET reports/period | 19,4 | 25,8 |
| GET changes (đồng bộ) | 6,7 | 9,3 |
| SPA (static) | 4,5 | 7,6 |

- Danh sách đơn dùng 3 truy vấn cố định (đơn + `json_each` cho dòng và thanh toán), không N+1.
- Chỉ mục cho mọi khóa lọc chính (store_id, ngày, trạng thái, sales_order_id, product_id).
- Bundle Worker 108 KB (gzip 36 KB); đăng nhập dùng PBKDF2 qua WebCrypto (thời gian băm chủ yếu là CPU native).
- Gói Free: 100.000 request/ngày. Đồng bộ 10 giây/1 thiết bị mở 10 giờ ≈ 3.600 request.
- Chưa đo trên Cloudflare thật (BLOCKED – chưa triển khai Worker); độ trễ thực tế cộng thêm mạng tới PoP gần nhất và D1 (vùng APAC).
