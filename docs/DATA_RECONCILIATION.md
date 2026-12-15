# Đối soát · Naw Store

**Naw Store · 15/12/2026 · qa/cloudflare-readiness**

[Nguồn main](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/89479e3a65714c97a457a46d3a87ae71a64ddb7f) `89479e3a65714c97a457a46d3a87ae71a64ddb7f`
[Mã được kiểm tra](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/3b46d6e639148ca9e4e735e7ac72644ba6d23418) `3b46d6e639148ca9e4e735e7ac72644ba6d23418`

[GitHub Actions](https://github.com/Nawertyz/quan-ly-nhap-hang/actions/runs/49457765202) — success

Đối chiếu từng trường sau khi chuẩn hóa UTC, JSON, số nguyên VND và CNY ×100, kg ×1000, tỷ giá ×10000. auth_identities chỉ mang UUID. Không có hash hay phiên. Hai lần chạy độc lập với tập thử nghiệm khác nhau.

| Bảng | PG mở rộng | D1 local | PG tái lập | D1 local | Sai lệch |
| --- | --- | --- | --- | --- | --- |
| auth_identities | 5 | 5 | 2 | 2 | 0 |
| profiles | 5 | 5 | 2 | 2 | 0 |
| stores | 3 | 3 | 2 | 2 | 0 |
| store_members | 5 | 5 | 2 | 2 | 0 |
| suppliers | 1 | 1 | 1 | 1 | 0 |
| product_categories | 9 | 9 | 6 | 6 | 0 |
| products | 2 | 2 | 1 | 1 | 0 |
| customers | 2 | 2 | 1 | 1 | 0 |
| import_orders | 3 | 3 | 1 | 1 | 0 |
| import_order_items | 3 | 3 | 1 | 1 | 0 |
| sales_orders | 2 | 2 | 2 | 2 | 0 |
| sales_order_items | 2 | 2 | 2 | 2 | 0 |
| payments | 1 | 1 | 1 | 1 | 0 |
| expenses | 1 | 1 | 1 | 1 | 0 |
| stock_movements | 6 | 6 | 4 | 4 | 0 |
| audit_logs | 42 | 42 | 26 | 26 | 0 |

Tổng 92/92 và 55/55 dòng. So sánh cả số lần xuất hiện của từng dòng. Đã phục hồi pg_dump bằng pg_restore ở DB thử nghiệm khác và so sánh tệp xuất sau sắp xếp. Trên D1 remote đã đếm 16 bảng và 17 chỉ mục, ghi hai dòng QA rồi JOIN stores và expenses. Tên Kiểm thử QA, số tiền dạng TEXT 9007199254740993, 0 lỗi FK. Không chuyển 92 dòng lên remote. Chưa có snapshot production, số dòng thiếu, trùng và sai lệch production chưa biết.
