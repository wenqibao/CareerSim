import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryLedger } from '../../src/inventoryLedger.js';

test('出库超量时库存不变，重新提交合法数量可成功', () => {
  const ledger = createInventoryLedger([{ sku: 'A', quantity: 3, reorderPoint: 1 }]);
  assert.equal(ledger.adjustStock('A', -4).ok, false);
  assert.equal(ledger.getStock('A'), 3);
  assert.equal(ledger.adjustStock('A', -3).quantity, 0);
});

test('拒绝非法变动和未知商品', () => {
  const ledger = createInventoryLedger([{ sku: 'A', quantity: 3, reorderPoint: 1 }]);
  for (const delta of [0, 0.5, '2', NaN]) assert.equal(ledger.adjustStock('A', delta).ok, false);
  assert.equal(ledger.adjustStock('B', 1).ok, false);
  assert.equal(ledger.getStock('A'), 3);
});
