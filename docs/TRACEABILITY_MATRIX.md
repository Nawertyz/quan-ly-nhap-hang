# Requirements Traceability Matrix

| Yêu cầu | User Story | Thiết kế / Mã | Kiểm thử | Kết quả |
|---|---|---|---|---|
| FR-01 Đăng nhập/đăng xuất/phiên | US-2.1 | routes/account.ts, lib/auth.ts | TC-AUTH-01..06, E2E-01,02,09 | PASS |
| FR-02 Đổi mật khẩu | US-2.2 | /me/password | TC-AUTH-08 | PASS |
| FR-03 Tạo cửa hàng đầu tiên | US-1.1 | POST /stores | TC-RBAC-03 | PASS |
| FR-04 Thành viên | US-2.3, 2.4 | routes/store.ts members | TC-MEM-01 | PASS |
| FR-05 Cài đặt | US-1.1 | PATCH /stores/:sid | TC-IMP-03, TC-RBAC-02, parity `settings` | PASS |
| FR-06 Sản phẩm, ảnh, Excel | US-5.1 | products routes, files.ts | TC-CAT-*, TC-FILE-01, E2E-04, frontend tests | PASS |
| FR-07 Loại sản phẩm | US-5.2 | categories routes | TC-CAT-01 | PASS |
| FR-08 Điều chỉnh kho | US-3.x | /products/:id/adjust | TC-RBAC-02, E2E-11, parity `adjust` | PASS |
| FR-09 Đơn nhập | US-3.1..3.4 | domain/imports.ts | TC-IMP-01..03, parity 8 loại | PASS |
| FR-10 Tạo/sửa đơn | US-4.1 | saveSalesOrder | TC-ORD-02, TC-CON-01,03, parity | PASS |
| FR-11 Giao/hủy | US-4.2, 4.3 | deliverOrder, cancelOrder, setShipped | TC-ORD-01,04, TC-CON-02, E2E-06, parity | PASS |
| FR-12 Thanh toán | US-4.4 | addPayment, recalcPaymentStatus, triggers | TC-ORD-01, parity `payment` | PASS |
| FR-13 Trả hàng | US-4.5 | returnItems | TC-ORD-03, parity | PASS |
| FR-14 Vận chuyển | US-4.x | updateShippingInfo | business.test, parity `shippingInfo` | PASS |
| FR-15 Khách hàng | US-5.3 | customers routes | E2E-05 | PASS |
| FR-16 Chi phí | US-5.3 | expenses routes | TC-RBAC-02, E2E-07 | PASS |
| FR-17 Báo cáo | US-5.4 | reports/period + src/lib/accounting.ts | business.test, E2E-08, frontend tests | PASS |
| FR-18 Thông báo | US-5.4 | /notifications | business.test | PASS |
| FR-19 Đồng bộ | US-5.5 | store_changes, lib/realtime.ts | business.test (seq tăng) | PASS |
| FR-20 Audit | – | trigger audit + _ctx | business.test, TC-IMP-03 | PASS |
| FR-21 In | – | PrintPage (không đổi) | frontend tests | PASS |
| NFR-01 Bảo mật | EPIC-2 | lib/auth.ts, _headers | SECURITY_REPORT | PASS |
| NFR-02 Toàn vẹn | – | ADR-02, CHECK | TC-CON-*, parity | PASS |
| NFR-03 Chính xác tiền | – | ADR-03 | unit decimal, parity | PASS |
| NFR-04 Hiệu năng | – | chỉ mục, json_each | PERFORMANCE_REPORT | PASS (cục bộ) |
| NFR-05 Điện thoại | US-4.6 | layout | E2E-10 | PASS |
| NFR-06 Tiếp cận | US-7.2 | tokens | UI_UX_DESIGN | PASS |
| NFR-07 Gói Free | US-1.2 | wrangler.jsonc | rà soát cấu hình | PASS |
| NFR-08 Một nguồn dữ liệu | US-1.1 | D1 naw-store | không còn Supabase client | PASS |
| Triển khai Internet | US-1.3 | DEPLOYMENT | – | BLOCKED |
| Chuyển dữ liệu thật | US-6.2 | MIGRATION_REPORT | reconcile (thử) | BLOCKED (dữ liệu thật) |
