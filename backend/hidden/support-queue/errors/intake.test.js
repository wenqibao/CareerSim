import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSupportQueue } from '../../src/supportQueue.js';

test('校验必填字段与优先级，归一化重复编号', () => {
  const queue = createSupportQueue();
  assert.equal(queue.accept({ code: '  ', title: '咨询', priority: 'P1' }), false);
  assert.equal(queue.accept({ code: 'R1', title: '咨询', priority: 'urgent' }), false);
  assert.equal(queue.accept({ code: ' R1 ', title: ' 退款咨询 ', priority: 'P1' }), true);
  assert.equal(queue.accept({ code: 'R1', title: '重复记录', priority: 'P2' }), false);
  assert.deepEqual(queue.listOpen(), [{ code: 'R1', title: '退款咨询', priority: 'P1' }]);
});

test('首次工单关闭后不应作为未受理记录重新添加', () => {
  const queue = createSupportQueue();
  const ticket = { code: 'R1', title: '申请回访', priority: 'P2' };
  assert.equal(queue.accept(ticket), true);
  assert.equal(queue.close('R1'), true);
  assert.equal(queue.accept(ticket), false);
});
