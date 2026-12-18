# Business Rules (giữ nguyên từ hệ thống PostgreSQL, migration 001–012)

| Mã | Quy tắc | Nơi thực thi (mới) |
|---|---|---|
| BR-01 | Tồn kho không bao giờ âm | `CHECK (stock_quantity >= 0)` + `domain/stock.ts` |
| BR-02 | Tạo đơn trừ tồn ngay (giữ hàng); sửa đơn cộng/trừ phần chênh; không đủ tồn thì từ chối trừ khi bật cho phép vượt tồn | `syncOrderStock(strict=true)` |
| BR-03 | Giao thành công: đồng bộ phần giữ còn thiếu nhưng không bao giờ trừ quá tồn (không chặn), chốt giá vốn bình quân hiện tại vào dòng đơn | `deliverOrder` |
| BR-04 | Mỗi đơn chỉ giao một lần, hủy một lần; đơn đã giao/hủy không sửa | kiểm tra trạng thái + khóa `rev` |
| BR-05 | Hủy đơn hoàn kho đúng phần còn đang giữ (đã bán − đã hoàn), không hoàn thừa | `cancelOrder` + `heldByProduct` |
| BR-06 | Đơn đã ở trạng thái Đang giao/Thành công hoặc đã có `shipped_at` luôn được coi là đã gửi | `cancelOrder` |
| BR-07 | Hủy đơn có thể ghi "khách mất cọc" (forfeit) hoặc "hoàn cọc" (refund) bằng toàn bộ số tiền ròng đã thu | `cancelOrder` |
| BR-08 | Không ghi nhận thu thêm cho đơn đã hủy; hoàn/giữ không vượt tiền ròng đã thu | trigger `guard_payment_cancelled`, `guard_payment_refund` |
| BR-09 | Trạng thái thanh toán: đơn hủy → refund_due nếu còn tiền ròng > 0, refunded nếu đã thu và trả hết, unpaid; đơn khác → unpaid/partial/paid/overpaid so với tiền hàng còn lại + phí ship khách trả | `recalcPaymentStatus` |
| BR-10 | Trả hàng chỉ cho đơn đã giao; tổng trả không vượt số đã mua; hoàn kho theo giá vốn lúc bán | `returnItems` |
| BR-11 | Giá vốn lô = round(giá CNY × tỷ giá + ship nội địa CNY × tỷ giá ÷ tổng SL đơn + cân/cái × giá cân/kg) | `unitCostRational` |
| BR-12 | Giá vốn bình quân khi nhập = round((tồn × giá vốn + SL × giá lô) ÷ (tồn + SL)) | `receiveImport` |
| BR-13 | Tính lại giá vốn theo cân chỉ cho đơn đã nhập kho; điều chỉnh bình quân theo phần còn tồn | `recostImport` |
| BR-14 | Xóa đơn nhập: chỉ owner, chỉ khi bật công tắc; đơn đã nhập kho thì trả lại tồn và đảo giá vốn, từ chối nếu tồn hiện tại không đủ; lưu toàn bộ đơn vào audit `DELETE_ORDER` | `deleteImport` |
| BR-15 | Sửa đơn nhập chỉ khi Đã đặt/Đang về; nhập kho/hủy là thao tác riêng | `saveImportOrder`, `setImportStatus` |
| BR-16 | Mã đơn tự sinh theo ngày giờ Việt Nam: DH-/NH-YYMMDD-NNN, duy nhất trong cửa hàng | `nextCode` (+ thử lại khi trùng) |
| BR-17 | Khóa phiên bản (`version`) cho sửa sản phẩm, khách, đơn, đơn nhập; sai phiên bản → 40001 | routes + domain |
| BR-18 | Điều chỉnh kho chỉ owner, delta ≠ 0, không làm tồn âm | `/products/:id/adjust` |
| BR-19 | Loại sản phẩm: 1–60 ký tự, không trùng (không phân biệt hoa thường, Unicode); 3 loại mặc định khi tạo cửa hàng | routes + trigger `seed_categories` |
| BR-20 | Cửa hàng luôn còn ít nhất một owner; owner không tự gỡ mình | trigger `guard_store_members_*` + route |
| BR-21 | Doanh thu chỉ tính đơn Thành công theo ngày giao (UTC+7); lợi nhuận và báo cáo theo `src/lib/accounting.ts` (không đổi) | frontend |
| BR-22 | Không chuyển dữ liệu sang cửa hàng khác; thanh toán/chi phí phải cùng cửa hàng với đơn | trigger `guard_*` |
