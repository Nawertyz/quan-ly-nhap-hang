// The actor must come from a verified server session. No client role is accepted.
export async function readProduct(db, actorId, storeId, productId) {
  return db.prepare(`
    SELECT p.id, p.sku, p.name, p.stock_quantity, CAST(p.selling_price_vnd AS TEXT) AS selling_price_vnd
    FROM products p
    JOIN store_members m ON m.store_id = p.store_id
    WHERE m.user_id = ? AND p.store_id = ? AND p.id = ?
  `).bind(actorId, storeId, productId).first()
}
