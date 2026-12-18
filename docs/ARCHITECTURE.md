# Architecture

```mermaid
flowchart LR
  B[Trình duyệt / điện thoại<br/>React SPA] -- "HTTPS cùng tên miền<br/>cookie HttpOnly + X-Naw-Client" --> W
  subgraph CF[Cloudflare – gói Free]
    W[Worker naw-store<br/>Hono] -->|/api/*| R[routes/*]
    W -->|còn lại| A[Static Assets<br/>dist/ + _headers]
    R --> D[domain/*<br/>sales, imports, stock]
    D --> L[lib/db Tx<br/>batch nguyên tử]
    L --> DB[(D1 naw-store<br/>SQLite)]
  end
```

- **Một Worker** phục vụ giao diện và API ⇒ không cần CORS, cookie `SameSite=Strict` dùng được.
- **routes/** kiểm tra phiên + vai trò, đọc/validate input, gọi **domain/** (port 1-1 của các hàm PL/pgSQL), domain dựng **một batch** D1.
- **Trigger SQLite** giữ phần ràng buộc trước đây nằm trong trigger PostgreSQL: audit (kèm người thao tác qua bảng `_ctx`), không chuyển cửa hàng, owner cuối cùng, thanh toán đơn hủy/hoàn vượt, loại mặc định.

## Quyết định kiến trúc (ADR)

**ADR-01 – Workers + D1 thay Supabase.** Yêu cầu một database chính thức duy nhất trên Cloudflare. D1 đáp ứng quy mô cửa hàng (5 GB Free). Hono cho định tuyến nhẹ (< 120 KB bundle).

**ADR-02 – Đồng thời không có SELECT FOR UPDATE.** D1 không có giao dịch tương tác nhưng `batch()` là nguyên tử. Mỗi thao tác: đọc → quyết định trong TypeScript → ghi một batch. Mọi dòng mà quyết định phụ thuộc vào được ghi kèm điều kiện `rev = <đã đọc>` và câu `INSERT INTO _assert (ok) VALUES (changes() = 1)`; bảng `_assert` có `CHECK (ok = 1)` nên nếu dòng đã bị đổi, cả batch rollback và thao tác chạy lại với dữ liệu mới (tối đa 4 lần → 409 VERSION_CONFLICT). Đã kiểm chứng: 5 đơn tranh nhau 1 sản phẩm cuối → đúng 1 thành công; 4 lần giao đồng thời → 1 lần; batch lỗi trên D1 remote rollback cả câu trước đó.

**ADR-03 – Số thập phân.** SQLite không có `numeric`. CNY lưu ×100, tỷ giá ×10000, cân nặng theo gram (số nguyên). Công thức giá vốn tính bằng phân số BigInt chính xác rồi làm tròn "half away from zero" như `round(numeric)`. Kết quả trùng PostgreSQL trên 5.214 thao tác ngẫu nhiên.

**ADR-04 – Xác thực.** Phiên 256 bit ngẫu nhiên trong cookie HttpOnly/Secure/SameSite=Strict, chỉ lưu SHA-256 của token. Mật khẩu PBKDF2-SHA256 20.000 vòng (WebCrypto, vừa hạn mức CPU gói Free). Hash bcrypt từ Supabase được chấp nhận một lần rồi nâng cấp (`ALLOW_LEGACY_BCRYPT=1`; tắt sau khi mọi người đã đăng nhập lại). Chống CSRF bằng header tùy biến bắt buộc cho mọi request ghi. Giới hạn 8 lần sai/15 phút theo email.

**ADR-05 – Ảnh trong D1.** R2 cần kích hoạt gói (có thông tin thanh toán) ⇒ trái yêu cầu "không phát sinh chi phí". Ảnh lưu BLOB trong bảng `files` (≤1,9 MB do giới hạn 2 MB/dòng của D1), trình duyệt tự nén ảnh lớn. Kiểm tra định dạng thật bằng magic bytes, phục vụ kèm `Content-Security-Policy: sandbox`, `nosniff`, ETag. Khi chủ sở hữu đồng ý dùng R2, chỉ cần thay `routes/files.ts`.

**ADR-06 – Đồng bộ thay Realtime.** Mỗi batch ghi tăng `store_changes.seq`; client hỏi `/changes` mỗi 10 giây khi tab đang hiện và khi quay lại tab (1 lượt đọc D1). Không dùng WebSocket/Durable Objects để ở gói Free.

**ADR-07 – Giữ hệ thống cũ làm chuẩn đối chiếu.** `supabase/` không bị xóa: dùng cho kiểm thử parity và để rollback cho tới khi chủ sở hữu đồng ý chuyển đổi chính thức.

## Ánh xạ thành phần Supabase → mới
| Supabase | Mới |
|---|---|
| auth.users, Supabase Auth | `users`, `sessions`, `login_attempts`, `routes/account.ts` |
| RLS (`is_store_member`, `can_write`, `is_store_owner`) | `requireMember/requireWrite/requireOwner` (`lib/auth.ts`) |
| PostgREST select/insert/update | REST endpoints `routes/*.ts` |
| 56 hàm PL/pgSQL + trigger | `domain/*.ts` + trigger SQLite + `recalcPaymentStatus` |
| Storage buckets | bảng `files`, `routes/files.ts` |
| Realtime | `store_changes` + `src/lib/realtime.ts` |
