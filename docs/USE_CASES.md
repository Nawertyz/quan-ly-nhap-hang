# Use Cases

```mermaid
flowchart LR
  Owner((Owner)) --- UC1[Đăng nhập / đổi mật khẩu]
  Staff((Staff)) --- UC1
  Viewer((Viewer)) --- UC1
  Owner --- UC2[Quản lý thành viên & cài đặt]
  Owner --- UC3[Điều chỉnh kho / xóa đơn nhập / loại sản phẩm]
  Staff --- UC4[Nhập hàng & nhập kho]
  Staff --- UC5[Tạo, giao, hủy đơn; thanh toán; trả hàng]
  Staff --- UC6[Sản phẩm, khách, chi phí]
  Viewer --- UC7[Xem tổng quan & báo cáo]
  Owner --- UC4 & UC5 & UC6 & UC7
  Staff --- UC7
```

## UC-05 Tạo đơn bán (luồng chính)
- **Tác nhân**: Owner/Staff. **Tiền điều kiện**: đã đăng nhập, là thành viên có quyền ghi.
1. Chọn khách có sẵn hoặc nhập tên khách mới. 2. Thêm sản phẩm, số lượng, giá. 3. Nhập phí ship, cọc. 4. Lưu.
5. Hệ thống tạo đơn mã DH-YYMMDD-NNN, giữ hàng (trừ tồn), ghi cọc, tính trạng thái thanh toán trong **một batch**.
- **Ngoại lệ**: không đủ tồn → "Không đủ tồn kho cho "X" (còn a, cần thêm b)."; thiết bị khác vừa sửa → thử lại tự động, sau 4 lần báo VERSION_CONFLICT; sản phẩm của cửa hàng khác → 403.

## UC-06 Giao thành công
1. Mở đơn Đã tạo/Đang giao → Giao thành công. 2. Hệ thống đồng bộ phần giữ, chốt giá vốn, đổi trạng thái, tính thanh toán.
- **Ngoại lệ**: đơn đã giao/hủy → thông báo trạng thái; hai người bấm cùng lúc → chỉ một lần thành công.

## UC-07 Hủy đơn
1. Chọn lý do, đã gửi hàng chưa, xử lý cọc (giữ / hoàn / để sau). 2. Hệ thống hoàn kho phần đang giữ, ghi forfeit/refund, đổi trạng thái.

## UC-04 Nhập kho
1. Mở đơn nhập Đã đặt/Đang về → Nhập kho. 2. Hệ thống tính giá vốn từng dòng (BR-11), cập nhật tồn và bình quân (BR-12), ghi lịch sử kho.

## UC-02 Thêm thành viên
1. Owner nhập email + vai trò. 2a. Email đã có tài khoản → cấp quyền. 2b. Chưa có → nhập tên + mật khẩu ban đầu → tạo tài khoản và cấp quyền.
- **Ngoại lệ**: tự thêm chính mình; mật khẩu yếu; người không phải owner → 403.
