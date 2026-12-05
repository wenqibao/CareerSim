import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSupportQueue } from '../../src/supportQueue.js';

test('客服可以受理和关闭工单', () => {
  const queue = createSupportQueue();
  const ticket = { code: 'SR-001', title: '更新收件信息', priority: 'P2' };
  assert.equal(queue.accept(ticket), true);
  assert.deepEqual(queue.listOpen(), [ticket]);
  assert.equal(queue.close(ticket.code), true);
  assert.deepEqual(queue.listOpen(), []);
});
