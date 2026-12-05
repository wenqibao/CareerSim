import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryLedger } from '../../src/inventoryLedger.js';

test('补货清单以实时库存和阈值排序', () => {
  const ledger = createInventoryLedger([
    { sku: 'C', quantity: 2, reorderPoint: 2 }, { sku: 'A', quantity: 2, reorderPoint: 3 },
    { sku: 'B', quantity: 1, reorderPoint: 1 }, { sku: 'D', quantity: 9, reorderPoint: 2 },
  ]);
  assert.deepEqual(ledger.listLowStock(), [
    { sku: 'B', quantity: 1 }, { sku: 'A', quantity: 2 }, { sku: 'C', quantity: 2 },
  ]);
  ledger.adjustStock('B', 1);
  assert.deepEqual(ledger.listLowStock().map(x => x.sku), ['A', 'C']);
});
