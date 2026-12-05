export function createInventoryLedger(items = []) {
  const stock = new Map(items.map(item => [item.sku, { ...item }]));

  function getStock(sku) {
    return stock.get(sku)?.quantity ?? null;
  }

  function adjustStock(sku, delta) {
    const item = stock.get(sku);
    if (!item) return { ok: false, reason: 'UNKNOWN_SKU' };
    item.quantity += delta;
    return { ok: true, quantity: item.quantity };
  }

  function listLowStock() {
    return [];
  }

  return { getStock, adjustStock, listLowStock };
}
