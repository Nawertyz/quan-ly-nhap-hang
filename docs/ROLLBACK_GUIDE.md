# Phục hồi · Naw Store

Không chuyển production trong đợt này. Giữ [mốc gốc](https://github.com/Nawertyz/quan-ly-nhap-hang/commit/89479e3a65714c97a457a46d3a87ae71a64ddb7f) để dựng lại bản so sánh ở môi trường biệt lập. Nếu cần rút bản QA, ngừng phát hành và tạo revert theo từng commit trên nhánh riêng. Không ghi đè nhánh gốc hoặc khôi phục secret đã lộ.

Bảo toàn RLS, Auth, Storage, logic tồn kho và RPC. Cần đối soát toàn bộ dữ liệu thật, xác minh binding Worker từ xa và phục hồi với dữ liệu mới. Audit npm còn 2 High và 5 Moderate.

Trước khi đổi hệ thống, lưu cấu hình riêng, bản dữ liệu, tài nguyên và phiên bản ứng dụng. Thử phục hồi ở môi trường cách ly rồi chạy [các ca đối chiếu](TRACEABILITY_MATRIX.md). Nếu có ghi mới sau chuyển đổi, tạm khóa ghi có phê duyệt, xuất chênh lệch, đối chiếu khóa và lịch sử, nhập có kiểm soát rồi xác nhận kết quả trước khi chuyển lưu lượng về. Chưa diễn tập rollback production.
