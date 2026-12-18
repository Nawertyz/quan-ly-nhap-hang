# Data Reconciliation

Công cụ: `worker/scripts/migration/export-supabase.mjs` (tạo manifest) và `reconcile.mjs` (so với D1).

- **Số dòng** của 16 bảng nghiệp vụ.
- **Checksum SHA-256** không phụ thuộc thứ tự dòng: mỗi dòng → mảng giá trị dạng text (sau quy đổi đơn vị), sắp xếp, băm.
  Bất kỳ sai khác nào ở ID, tiền, tồn, trạng thái, ngày giờ (đến mili giây), ghi chú… đều làm checksum khác.
- **6 tổng nghiệp vụ**: tổng tồn, giá trị tồn (tồn × giá vốn), tiền ròng đã thu, tiền hàng đơn chưa hủy, tổng chi phí, tổng biến động kho (phải bằng tổng tồn).

Kết quả chạy thử: `MIGRATION_REPORT.md` mục 5 – tất cả KHỚP.
Dữ liệu thật: **chưa chạy** (BLOCKED – chưa có quyền Supabase). Khi chạy, lưu đầu ra `reconcile.mjs` vào `docs/evidence/`.

Lưu ý quy đổi: thời điểm PostgreSQL có micro giây được làm tròn xuống mili giây (đủ cho mọi so sánh theo ngày/khoảng của ứng dụng);
CNY/tỷ giá/cân được nhân hệ số và làm tròn đúng thang của cột numeric gốc nên không mất dữ liệu.
