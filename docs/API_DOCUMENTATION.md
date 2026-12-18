# API Documentation

Base: cùng tên miền với giao diện, tiền tố `/api`. JSON UTF-8.
- Mọi request **ghi** (POST/PUT/PATCH/DELETE) phải có header `X-Naw-Client: 1` (chống CSRF), thiếu → 403.
- Xác thực bằng cookie `naw_session` (HttpOnly, SameSite=Strict, Secure trên HTTPS).
- Lỗi: `{ "code": "<mã>", "message": "<tiếng Việt>" }`.

| HTTP | code | Ý nghĩa |
|---|---|---|
| 400 | 22023 / invalid_credentials | Dữ liệu không hợp lệ / sai đăng nhập |
| 401 | 28000 | Chưa đăng nhập / phiên hết hạn |
| 403 | 42501 | Không có quyền |
| 404 | P0002 | Không tìm thấy |
| 409 | 23514 / 23505 / 40001 | Vi phạm quy tắc / trùng / dữ liệu vừa đổi ở thiết bị khác |
| 429 | too_many_attempts | Đăng nhập sai quá nhiều |

Quyền: **M** = thành viên (mọi vai trò), **W** = owner/staff, **O** = owner.

## Tài khoản
| Method | Path | Quyền | Body / Kết quả |
|---|---|---|---|
| POST | /auth/login | – | `{email, password}` → `{user:{id,email}}` + cookie |
| POST | /auth/logout | – | thu hồi phiên |
| GET | /auth/session | – | `{user}` hoặc `{user:null}` |
| POST | /me/password | đăng nhập | `{current_password, new_password}`; đăng xuất thiết bị khác |
| GET | /me/membership | đăng nhập | `{role, store}` hoặc `null` |
| GET/PATCH | /me/profile | đăng nhập | `{display_name?, avatar_url?}` |
| POST | /stores | đăng nhập | `{name}` – chỉ khi hệ thống chưa có cửa hàng |
| GET | /health | – | `{ok, migrations, time}` |

## Cửa hàng
| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| PATCH | /stores/:sid | O | `{name, default_low_stock_threshold, allow_oversell, allow_delete_imports}` |
| GET | /stores/:sid/changes | M | `{seq}` – đồng bộ thiết bị |
| GET | /stores/:sid/members | M | `[{user_id, role, display_name}]` |
| POST | /stores/:sid/members | O | `{email, role, password?, display_name?}` |
| DELETE | /stores/:sid/members/:uid | O | |
| POST | /stores/:sid/members/:uid/password | O | `{password}` (không áp dụng cho owner) |
| GET | /stores/:sid/notifications | M | `{lowStock, pendingOrders}` |
| GET | /stores/:sid/reports/period?from&to | M | `{orders, pendingOrders, openOrders, payments, expenses, imports, products}` |

## Sản phẩm & loại
| GET | /stores/:sid/products | M | |
| POST | /stores/:sid/products | W | `{sku, name, category?, image_url?, reference_price_cny?, reference_rate_vnd_per_cny?, selling_price_vnd, low_stock_threshold, is_active}` |
| POST | /stores/:sid/products/bulk | W | `{products:[…]}` tất cả hoặc không |
| PATCH | /products/:id | W | như trên + `expected_version` |
| PUT | /products/:id/image | W | `{image_url}` |
| POST | /products/:id/adjust | O | `{delta, note?}` |
| GET | /products/:id/movements | M | 100 dòng gần nhất |
| GET/POST | /stores/:sid/categories | M / O | `{name}` |
| PATCH/DELETE | /categories/:id | O | đổi tên / xóa (`{affected}`) |

## Khách hàng & chi phí
| GET/POST | /stores/:sid/customers | M / W | `{name, phone?, address?, notes?}` |
| PATCH | /customers/:id | W | + `expected_version` |
| GET | /stores/:sid/expenses?from&to | M | |
| POST | /stores/:sid/expenses | W | `{category, amount_vnd, expense_date, note?}` |
| PATCH / DELETE | /expenses/:id | W / O | |

## Đơn nhập (thay các hàm PL/pgSQL)
| GET | /stores/:sid/imports · /imports/:id | M | kèm `import_order_items` |
| POST | /stores/:sid/imports/save | W | save_import_order – payload giống bản gốc (`id?`, `expected_version?`, `items[]`) |
| POST | /imports/:id/receive | W | receive_import_order |
| POST | /imports/:id/status | W | `{status: ordered|shipping}` |
| POST | /imports/:id/fees | W | update_import_fees |
| POST | /imports/:id/recost | W | recost_import_order `{consignment_per_kg_vnd, weights[], expected_version}` |
| POST | /imports/:id/cancel | W | cancel_import_order |
| DELETE | /imports/:id | O | delete_import_order |

## Đơn bán
| GET | /stores/:sid/orders · /orders/:id | M | kèm `customers`, `sales_order_items`, `payments` |
| POST | /stores/:sid/orders/save | W | save_sales_order (`→ {id}`) |
| POST | /orders/:id/ship | W | mark_order_shipping |
| POST | /orders/:id/deliver | W | deliver_sales_order |
| POST | /orders/:id/cancel | W | `{reason?, shipped?, deposit_action?: keep|refund}` |
| POST | /orders/:id/shipped | W | `{shipped}` |
| POST | /orders/:id/returns | W | `{items:[{item_id, quantity}], note?}` |
| POST | /orders/:id/payments | W | `{kind?, amount_vnd, payment_method?, payment_date?, note?}` |
| PATCH | /orders/:id/shipping-info | W | `{carrier_name, tracking_number, actual_shipping_cost_vnd, notes, expected_version}` |

## Ảnh
| POST | /files/:bucket (multipart `scope`, `file`) | product-images: W của cửa hàng `scope`; avatars: chính người dùng | `→ {path}` |
| GET | /files/:bucket/:scope/:name | thành viên cùng cửa hàng | ảnh, cache private 1 ngày |
| DELETE | /files/:bucket/:scope/:name | product-images: O; avatars: chính người dùng | |
