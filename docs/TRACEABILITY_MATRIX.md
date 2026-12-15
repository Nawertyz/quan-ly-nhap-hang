# Test cases và truy vết · Naw Store

Các mục là tiêu chí kỹ thuật suy ra từ mã và phạm vi kiểm tra. Mã yêu cầu chỉ dùng trong hồ sơ này. Minh chứng tại [Test Report](TEST_REPORT.md).

| ID | Chức năng | Nguồn | Ca | Thao tác | Kỳ vọng | Thực tế | Trạng thái | Lỗi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| R4-1 | Frontend | tests | T4-1 | npm test | Không lỗi | 103/103, jsdom cảnh báo scrollTo | PASS | — |
| R4-2 | Tồn kho | supabase/tests/21_reservations.sql | T4-2 | run-current.sh trên 001–012 | Giữ hàng, hủy hoàn tồn, giao không trừ lại | Đạt cả từ chối bán vượt và Shopee Express | PASS | — |
| R4-3 | Lịch sử | supabase/tests/20_concurrency.sh | T4-3 | run-local.sh | 1 đơn thắng | 170 OK và 1 đơn giao, tồn 0 | PASS | — |
| R4-4 | Dữ liệu | cloudflare/run-local.sh | T4-4 | Xuất và nhập D1 cục bộ | Không sai lệch | 55/55 trên DB mới | PASS | — |
| R4-5 | SPA | cloudflare/rehearse.mjs | T4-5 | Đọc / và /orders | Khớp index.html | Khớp cả hai | PASS | — |
| R4-6 | Remote | cloudflare/schema.sql | T4-6 | Đếm bảng và JOIN hai dòng | Đủ schema, chính xác tiền | 16 bảng, 17 index, 0 lỗi FK | PASS | — |
| R4-7 | Chuyển dữ liệu | src/lib/supabase.ts | T4-7 | Đối soát production | Đủ dữ liệu, quyền và storage | Không có bản sao nguồn | BLOCKED | — |
