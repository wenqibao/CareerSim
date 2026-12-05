import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSupportQueue } from '../../src/supportQueue.js';

test('待办按优先级及同级受理顺序呈现', () => {
  const queue = createSupportQueue();
  for (const [code, priority] of [['R1', 'P3'], ['R2', 'P1'], ['R3', 'P1'], ['R4', 'P2']]) {
    queue.accept({ code, priority, title: '待处理请求' });
  }
  queue.close('R2');
  assert.deepEqual(queue.listOpen().map(x => x.code), ['R3', 'R4', 'R1']);
});
