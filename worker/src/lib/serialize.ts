/**
 * Maps D1 rows to the JSON shapes the frontend already uses (src/types/index.ts), i.e. the shapes PostgREST
 * returned from Supabase: decimals as numbers, booleans as true/false, internal columns removed.
 */
import { fromScaled } from './decimal';
import type { Row } from './db';

const b = (v: unknown): boolean => v === 1 || v === true;
const omit = (row: Row, ...keys: string[]): Row => {
  const out: Row = { ...row };
  for (const k of keys) delete out[k];
  return out;
};

export function store(row: Row): Row {
  return {
    ...row,
    is_demo: b(row.is_demo),
    allow_oversell: b(row.allow_oversell),
    allow_delete_imports: b(row.allow_delete_imports),
  };
}

export function product(row: Row): Row {
  const out = omit(row, 'rev', 'reference_price_cny_x100', 'reference_rate_x10000');
  out.reference_price_cny = fromScaled(row.reference_price_cny_x100 as number | null, 2);
  out.reference_rate_vnd_per_cny = fromScaled(row.reference_rate_x10000 as number | null, 4);
  out.is_active = b(row.is_active);
  return out;
}

export function importItem(row: Row): Row {
  const out = omit(row, 'unit_price_cny_x100', 'weight_g', 'position');
  out.unit_price_cny = fromScaled(row.unit_price_cny_x100 as number, 2);
  out.weight_kg = fromScaled(row.weight_g as number, 3);
  return out;
}

export function importOrder(row: Row, items?: Row[]): Row {
  const out = omit(row, 'rev', 'exchange_rate_x10000', 'domestic_shipping_cny_x100', 'total_weight_g');
  out.exchange_rate_vnd_per_cny = fromScaled(row.exchange_rate_x10000 as number, 4);
  out.domestic_shipping_cny = fromScaled(row.domestic_shipping_cny_x100 as number, 2);
  out.total_weight_kg = fromScaled(row.total_weight_g as number | null, 3);
  if (items) out.import_order_items = items.map(importItem);
  return out;
}

export function payment(row: Row): Row {
  return { ...row, is_deposit: b(row.is_deposit) };
}

export function salesItem(row: Row): Row {
  return omit(row, 'position');
}

export function salesOrder(row: Row, customer: Row | null, items: Row[], payments: Row[]): Row {
  const out = omit(row, 'rev');
  out.customers = customer ? { id: customer.id, name: customer.name, phone: customer.phone, address: customer.address } : null;
  out.sales_order_items = items.map(salesItem);
  out.payments = payments.map(payment);
  return out;
}
