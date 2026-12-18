# Test Report – Naw Store 2.0 (16/12/2026)

| Bộ kiểm thử | Kết quả | Minh chứng |
|---|---|---|
| Frontend unit/component (Vitest) | **103/103 PASS** (11 tệp) | `evidence/frontend_vitest.txt` |
| API unit + tích hợp trên D1 cục bộ thật (workerd) | **38/38 PASS** (11 unit, 27 tích hợp) | `evidence/worker_vitest_coverage.txt` |
| Độ phủ API | Lines 86,8% · Statements 81,8% · Functions 88,6% · Branches 68,9% | 〃 |
| Parity PostgreSQL gốc ↔ Worker + D1 | **5.214 thao tác (9 bộ seed), 0 sai lệch** (1.952 cùng thành công, 2.248 cùng bị từ chối với thông báo y hệt, 1.014 cùng bị từ chối vì quyền); so toàn bộ trạng thái sau mỗi bước | `evidence/parity_pg_vs_d1.log` |
| D1 remote (Cloudflare) | Schema 89 câu lệnh; 7/7 phép thử hành vi PASS, đã dọn dữ liệu thử | `evidence/d1_remote_probe.json` |
| Chuyển dữ liệu (thử) | 16/16 bảng + 6/6 tổng nghiệp vụ KHỚP; đăng nhập bằng mật khẩu bcrypt cũ thành công | `MIGRATION_REPORT.md` |
| E2E Chrome (desktop 1366 + điện thoại 390) | **11/11 PASS**, 0 lỗi console, 0 HTTP 5xx, 0 tràn ngang | `evidence/e2e_local.json`, `screenshots/after/` |
| Typecheck (frontend + worker), ESLint | PASS | |
| npm audit (runtime) | Worker: 0 lỗ hổng · Frontend: chỉ còn nhánh `exceljs` (DEF-N11, chấp nhận) | |
| Baseline hệ thống cũ | Test SQL gốc: 11, 14, 15, 16 PASS; 10, 12, 13 lỗi (lỗi thời – DEF-N01/N02); Vitest gốc 103 PASS | `evidence/baseline_pg_sql_tests.log` |

## Phân bố thao tác parity
19 loại thao tác: tạo/sửa/nhập kho/đổi trạng thái/cập nhật phí/tính lại giá vốn/hủy/xóa đơn nhập, cài đặt cửa hàng,
tạo/sửa/đang giao/giao/hủy (3 cách xử lý cọc)/chỉnh cờ đã gửi đơn bán, thanh toán (thu/hoàn/giữ, cả số tiền vượt),
trả hàng, điều chỉnh kho, sửa vận chuyển; vai trò ngẫu nhiên owner/staff/viewer; tỷ giá 4 chữ số thập phân, giá CNY
2 chữ số, cân nặng đến 0,001 kg. So sánh sau mỗi bước: tồn, giá vốn, phiên bản, mọi trường đơn/dòng/thanh toán,
đơn nhập, dòng nhập (giá vốn), lịch sử kho (kể cả ghi chú và stock_after), khách hàng, cài đặt.

## E2E
| ID | Ca | Kết quả |
|---|---|---|
| E2E-01 | Đăng nhập sai → thông báo chung | PASS |
| E2E-02 | Owner đăng nhập, xem tổng quan | PASS |
| E2E-03 | 8 trang desktop: dữ liệu hiển thị, không lỗi, không tràn | PASS |
| E2E-04 | Thêm sản phẩm qua form | PASS |
| E2E-05 | Thêm khách hàng | PASS |
| E2E-06 | Giao thành công đơn đang chờ | PASS |
| E2E-07 | Ghi chi phí | PASS |
| E2E-08 | Báo cáo kỳ | PASS |
| E2E-09 | Đăng xuất thu hồi phiên (API trả 401) | PASS |
| E2E-10 | Staff trên điện thoại, 8 trang không tràn | PASS |
| E2E-11 | Staff bị máy chủ từ chối điều chỉnh kho & cài đặt | PASS |

## Chưa kiểm thử được
- Worker trên Internet (chưa triển khai – BLOCKED), dữ liệu Supabase thật (BLOCKED), Safari iOS thật.
