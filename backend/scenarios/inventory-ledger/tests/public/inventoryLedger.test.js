import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryLedger } from '../../src/inventoryLedger.js';

test('常规入库和出库更新同一 SKU', () => {
  const ledger = createInventoryLedger([{ sku: 'BOX', quantity: 6, reorderPoint: 2 }]);
  assert.deepEqual(ledger.adjustStock('BOX', 4), { ok: true, quantity: 10 });
  assert.equal(ledger.adjustStock('BOX', -3).quantity, 7);
  assert.equal(ledger.getStock('BOX'), 7);
});

test('未知 SKU 可以查询且不会自动入账', () => {
  const ledger = createInventoryLedger();
  assert.equal(ledger.getStock('BOX'), null);
  assert.equal(ledger.adjustStock('BOX', 2).ok, false);
});
