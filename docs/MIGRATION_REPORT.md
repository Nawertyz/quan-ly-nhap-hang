# Đánh giá chuyển đổi · Naw Store

**Naw Store · 15/12/2026 · qa/cloudflare-readiness**

[Nguồn main](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/89479e3a65714c97a457a46d3a87ae71a64ddb7f) `89479e3a65714c97a457a46d3a87ae71a64ddb7f`
[Mã được kiểm tra](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/3b46d6e639148ca9e4e735e7ac72644ba6d23418) `3b46d6e639148ca9e4e735e7ac72644ba6d23418`

[GitHub Actions](https://github.com/Nawertyz/quan-ly-nhap-hang/actions/runs/49457765202) — success

## Kiến trúc

React, Vite và Supabase Auth, PostgreSQL, Storage. Client vẫn dùng Supabase. 15 bảng public, 43 hàm, 37 policy và 30 trigger theo pg_dump local. Hai bucket logic product-images và avatars.

## Phạm vi thử nghiệm

wrangler.jsonc đóng gói giao diện. wrangler.qa.jsonc bổ sung Worker, binding ASSETS và D1 QA. Không cấu hình lịch, route công khai hay chuyển lưu lượng. Wrangler dry-run đọc 62 tệp. wrangler dev gặp uv_interface_addresses, dùng Miniflare để kiểm tra Worker và điều hướng SPA.

Đã triển khai schema trên naw-store-qa-20261215. Dữ liệu thử nghiệm tách biệt. Worker mới chưa thay thế API. products.mjs kiểm tra thành viên khi đọc sản phẩm, chưa nối phiên xác thực. Các policy, hàm, trigger còn phải đối chiếu trước khi ghi qua Workers. Cần kiểm tra so sánh Unicode của lower(trim(name)), ngày UTC, ID và khóa đồng thời. Không bật R2 hoặc nâng cấp dịch vụ.

[Giới hạn D1](https://developers.cloudflare.com/d1/platform/limits/) và [bảng giá](https://developers.cloudflare.com/d1/platform/pricing/) ghi 500 MB mỗi DB Free, 5 triệu dòng đọc và 100.000 dòng ghi mỗi ngày. [Workers Free](https://developers.cloudflare.com/workers/platform/limits/) có 100.000 request mỗi ngày và 10 ms CPU cho HTTP. Chưa đo tải sản xuất hoặc thiết lập cảnh báo.

Dùng PostgreSQL 17 cục bộ riêng với quyền tạo DB và role thử nghiệm. Đặt PGHOST=127.0.0.1, PGPORT và PGUSER phù hợp. Sau `npm ci`, `npm run build` và `npm ci --prefix cloudflare --ignore-scripts`, chạy `bash supabase/tests/run-current.sh` rồi `bash cloudflare/run-local.sh`. Bộ thứ hai dùng Python 3.12, Node 24 và Miniflare. Không trỏ đến production. `bash supabase/tests/run-local.sh` chỉ kiểm tra logic lịch sử đến 007. Dùng `wrangler deploy --dry-run --config wrangler.qa.jsonc` để kiểm tra đóng gói.

## Điều kiện còn thiếu

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.

Chưa chuyển production. Xem [đối soát](DATA_RECONCILIATION.md) và [phục hồi](ROLLBACK_GUIDE.md).
