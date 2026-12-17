# Naw Store | Hồ sơ kiểm thử

Báo cáo ngày 17/12/2026 ghi nhận kết quả của bản thử nghiệm 2.0 sử dụng Worker, D1 cục bộ và Chromium. Nhánh này giữ mã ứng dụng gốc và bổ sung hồ sơ QA. Kết quả dưới đây chỉ áp dụng cho bản 2.0 trong gói bàn giao riêng.

## Phạm vi

Đạt 103 bài giao diện và công thức, 38 bài API và 11 kịch bản E2E. Đã so sánh 382 thao tác trên PostgreSQL và D1 cục bộ. Hai hệ thống cùng chấp nhận 164 thao tác, cùng từ chối 218 thao tác. Chưa chuyển dữ liệu thật.

## Tình huống kiểm thử

Ghi nhận số tồn sau khi giữ hàng. Chuyển đơn chờ giao sang đã giao. Đối chiếu tồn kho sau giao để xác nhận hệ thống không trừ hàng lần hai.

## Xác minh

[Xem kết quả từng kịch bản](qa/e2e.json). Chạy lệnh sau bằng Node.js 22 trở lên tại thư mục gốc.

```sh
node --test qa/verify.test.mjs
```

Lệnh kiểm tra tính đầy đủ của báo cáo và minh họa điều kiện nghiệp vụ bằng dữ liệu giả lập. Để chạy lại toàn bộ E2E cần bản 2.0 và cơ sở dữ liệu thử riêng.
