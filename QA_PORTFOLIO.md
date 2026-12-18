# Naw Store | Hồ sơ kiểm thử

## Giao đơn mà không trừ hàng hai lần

**Điều kiện** — Chạy bản demo với dữ liệu thử riêng theo [README](README.md). Dùng Chromium và D1 cục bộ.

**Thực hiện** — Đơn mẫu Lê Quang Huy có một sản phẩm XM-1202 đã giữ hàng. Ghi nhận tồn kho, mở đơn và xác nhận giao.

**Tiêu chí chấp nhận** — Trạng thái API đổi từ pending sang delivered. Tồn kho sau giao bằng trước giao.

**Đối chiếu** — E2E-06 trong [mã tự động](worker/scripts/e2e/run-e2e.mjs) và [kết quả E2E](docs/qa-20261217/e2e.json). [Ảnh giao diện](docs/qa-20261217/desktop-order-detail.png).

Đợt kiểm tra ngày 17/12/2026 đạt 103 kiểm thử giao diện và công thức, 38 API, 11 E2E. Kết quả phản ánh môi trường cục bộ. Chưa xác minh thanh toán, gửi thư hoặc chuyển dữ liệu khách hàng thật trên máy chủ.

## Chạy lại

Sau khi cài các phụ thuộc trong README, chạy từ thư mục gốc bằng Bash với Chrome đã cài. Bộ E2E tạo dữ liệu thử riêng.

```bash
OUT="$(mktemp -d)" bash worker/scripts/e2e/run-local.sh
```

## Từ yêu cầu đến nghiệm thu

1. [Yêu cầu](docs/SRS.md) · [User story](docs/PRODUCT_BACKLOG.md) · [Use case](docs/USE_CASES.md)
2. [Kiến trúc](docs/ARCHITECTURE.md) · [Cơ sở dữ liệu](docs/DATABASE_SCHEMA.md) · [API](docs/API_DOCUMENTATION.md)
3. [Kế hoạch](docs/TEST_PLAN.md) · [Ca kiểm thử](docs/TEST_CASES.md) · [Ma trận truy vết](docs/TRACEABILITY_MATRIX.md)
4. [Lỗi đã ghi nhận](docs/DEFECT_REPORT.md) · [Báo cáo gốc](docs/TEST_REPORT.md) · [Cấu hình CI](.github/workflows/ci.yml) · [Triển khai](docs/DEPLOYMENT.md)

[Số liệu Vitest](docs/qa-20261217/tests.txt) · [Đối chiếu 382 thao tác](docs/qa-20261217/parity.json)
