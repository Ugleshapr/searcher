/**
 * Упорядоченный список складов.
 * Порядок обязан совпадать с automation/warehouses.json и колонками
 * Остаток_* в base.csv / полем Item.stock в Rust.
 */
export const WAREHOUSES = [
  { key: 'msk', label: 'Москва', apiId: 2 },
  { key: 'nsk', label: 'Новосибирск', apiId: 146 },
  { key: 'ekb', label: 'Екатеринбург', apiId: 313 },
  { key: 'smr', label: 'Самара', apiId: 351 },
];

export const MOSCOW_WAREHOUSE_KEY = 'msk';

export function getItemStock(item) {
  if (Array.isArray(item?.__stock) && item.__stock.length >= WAREHOUSES.length) {
    return WAREHOUSES.map((_, i) => Math.max(0, Number(item.__stock[i]) || 0));
  }
  const qty = Math.max(0, Number(item?.__qty) || 0);
  return WAREHOUSES.map((_, i) => (i === 0 ? qty : 0));
}
