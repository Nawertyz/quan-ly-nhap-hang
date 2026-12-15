# Nghiệm thu kỹ thuật · Naw Store

**REJECTED — chưa đủ điều kiện phát hành.** Không có release SHA hoặc phê duyệt chuyển production.

**Naw Store · 15/12/2026 · qa/cloudflare-readiness**

[Nguồn main](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/89479e3a65714c97a457a46d3a87ae71a64ddb7f) `89479e3a65714c97a457a46d3a87ae71a64ddb7f`
[Mã được kiểm tra](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/3b46d6e639148ca9e4e735e7ac72644ba6d23418) `3b46d6e639148ca9e4e735e7ac72644ba6d23418`

[GitHub Actions](https://github.com/Nawertyz/quan-ly-nhap-hang/actions/runs/49457765202) — success

## Hiện trạng và thay đổi

React, Vite và Supabase Auth, PostgreSQL, Storage. Client vẫn dùng Supabase. 15 bảng public, 43 hàm, 37 policy và 30 trigger theo pg_dump local. Hai bucket logic product-images và avatars.

Bổ sung schema D1, xuất snapshot read-only, kiểm tra thành viên theo ID ở hàm đọc sản phẩm (chưa tích hợp xác thực session), test giữ tồn và workflow. Nâng react-router-dom 7.18.7. Các test SQL cũ dùng DB tạm riêng và chuyển lỗi về CI.

[Danh sách diff theo tệp](https://github.com/Nawertyz/quan-ly-nhap-hang/compare/89479e3a65714c97a457a46d3a87ae71a64ddb7f...3b46d6e639148ca9e4e735e7ac72644ba6d23418)

- `supabase/tests/21_reservations.sql`
- `supabase/tests/run-current.sh`
- `cloudflare/schema.sql`
- `cloudflare/columns.json`
- `cloudflare/products.mjs`
- `cloudflare/rehearse.mjs`
- `cloudflare/export.py`
- `wrangler.jsonc`
- `cloudflare/worker.mjs`
- `cloudflare/run-local.sh`
- `cloudflare/package.json`
- `cloudflare/package-lock.json`
- `wrangler.qa.jsonc`
- `.gitignore`
- `.github/workflows/qa.yml`
- `package.json`
- `package-lock.json`
- `supabase/tests/run-local.sh`
- `supabase/tests/20_concurrency.sh`

## Kiểm tra và dữ liệu

7 nhóm kiểm tra có mã, 6 PASS, 0 FAIL, 1 BLOCKED. Tỷ lệ đạt trong nhóm đã chạy 100.0%. Tỷ lệ thực thi nhóm 85.7%. Không dùng các tỷ lệ này để suy ra độ bao phủ hệ thống.

| Phạm vi | Kết quả | Trạng thái |
| --- | --- | --- |
| Frontend | 103/103, jsdom cảnh báo scrollTo | PASS |
| Tồn kho | Đạt cả từ chối bán vượt và Shopee Express | PASS |
| Lịch sử | 170 OK và 1 đơn giao, tồn 0 | PASS |
| Dữ liệu | 55/55 trên DB mới | PASS |
| SPA | Khớp cả hai | PASS |
| Remote | 16 bảng, 17 index, 0 lỗi FK | PASS |
| Chuyển dữ liệu | Không có bản sao nguồn | BLOCKED |

Test 10 cũ yêu cầu trừ tồn lúc giao và FAIL ở ca 6 khi chạy trên 012. README và 011 yêu cầu giữ hàng khi tạo. Giữ test cũ cho 007, thêm test mới cho 012. Chưa có đủ regression của 008–012.

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.

Không có kết luận an toàn toàn hệ thống hoặc hiệu năng production. Không ngừng dịch vụ cũ.

[Kiểm thử](TEST_REPORT.md) · [Truy vết](TRACEABILITY_MATRIX.md) · [Lỗi](DEFECT_REPORT.md) · [Migration](MIGRATION_REPORT.md) · [Đối soát](DATA_RECONCILIATION.md) · [Rollback](ROLLBACK_GUIDE.md)
