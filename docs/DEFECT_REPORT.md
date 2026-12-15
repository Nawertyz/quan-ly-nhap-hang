# Phát hiện · Naw Store

**D1 · High**

Test 10 cũ yêu cầu trừ tồn lúc giao và FAIL ở ca 6 khi chạy trên 012. README và 011 yêu cầu giữ hàng khi tạo. Giữ test cũ cho 007, thêm test mới cho 012. Chưa có đủ regression của 008–012.

Bổ sung schema D1, xuất snapshot read-only, kiểm tra thành viên theo ID ở hàm đọc sản phẩm (chưa tích hợp xác thực session), test giữ tồn và workflow. Nâng react-router-dom 7.18.7. Các test SQL cũ dùng DB tạm riêng và chuyển lỗi về CI.

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.

[Phạm vi thay đổi](https://github.com/Nawertyz/quan-ly-nhap-hang/compare/89479e3a65714c97a457a46d3a87ae71a64ddb7f...3b46d6e639148ca9e4e735e7ac72644ba6d23418) · [Kiểm tra lại](TEST_REPORT.md)
