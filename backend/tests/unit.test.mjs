// A 开发自测（单元级）：纯函数、安全边界与认证原语。
// 运行： node tests/unit.test.mjs
// 说明：不使用 `node --test` 目录发现模式（本机沙箱限制子进程管道），单文件直接执行。
import test from 'node:test';
import assert from 'node:assert/strict';
import { lineDiff, sha256, newId, truncate, safeJsonParse } from '../src/core/util.mjs';
import { hashPassword, verifyPassword } from '../src/core/auth.mjs';
import { safeRelativePath } from '../src/services/files.mjs';
import { parseTap, summarize } from '../src/testing/tap.mjs';
import { evaluateSession, DIMENSIONS } from '../src/services/evaluation.mjs';
import { shouldOfferRequirementChange } from '../src/agents/handlers.mjs';
import { sharedToolCall, shareKnowledgeMatches } from '../src/agents/trace.mjs';
import { openDb } from '../src/db/index.mjs';

// 用内存库承载涉及查询的单元测试（schema 自动建立）
openDb(':memory:');

test('lineDiff 统计新增与删除行', () => {
  const d = lineDiff('a\nb\nc', 'a\nx\nc');
  assert.equal(d.removed, 1);
  assert.equal(d.added, 1);
  assert.ok(d.lines.includes('-b'));
  assert.ok(d.lines.includes('+x'));
});

test('lineDiff 相同内容无差异', () => {
  const d = lineDiff('same', 'same');
  assert.equal(d.added, 0);
  assert.equal(d.removed, 0);
});

test('ID 具备前缀且不重复', () => {
  const a = newId('tkt');
  const b = newId('tkt');
  assert.match(a, /^tkt_[0-9a-z]{8}$/);
  assert.notEqual(a, b);
});

test('sha256 稳定', () => {
  assert.equal(sha256('abc'), sha256('abc'));
  assert.equal(sha256('abc').length, 64);
});

test('密码哈希可校验且错误密码不通过', () => {
  const { hash, salt, iterations } = hashPassword('Student@123');
  const user = { password_hash: hash, password_salt: salt, password_iter: iterations };
  assert.equal(verifyPassword('Student@123', user), true);
  assert.equal(verifyPassword('Student@124', user), false);
});

test('密码哈希使用随机盐', () => {
  const a = hashPassword('same-password');
  const b = hashPassword('same-password');
  assert.notEqual(a.hash, b.hash);
  assert.notEqual(a.salt, b.salt);
});

test('safeRelativePath 拒绝路径穿越与绝对路径', () => {
  assert.equal(safeRelativePath('src/weatherStore.js'), 'src/weatherStore.js');
  assert.throws(() => safeRelativePath('../etc/passwd'));
  assert.throws(() => safeRelativePath('/etc/passwd'));
  assert.throws(() => safeRelativePath('C:\\Windows\\win.ini'));
});

test('TAP 解析识别通过与失败用例', () => {
  const tap = [
    'TAP version 13',
    'ok 1 - 正常查询',
    '  ---',
    '  duration_ms: 1.2',
    '  ---',
    'not ok 2 - 竞态用例',
    '  ---',
    '  duration_ms: 2.5',
    "  error: 'Expected values to be strictly equal'",
    '  ---',
    '1..2',
  ].join('\n');
  const results = parseTap(tap);
  assert.equal(results.length, 2);
  assert.equal(results[0].status, 'pass');
  assert.equal(results[1].status, 'fail');
  assert.match(results[1].message, /Expected values/);
  assert.deepEqual(summarize(results), { total: 2, passed: 1, failed: 1 });
});

test('评价维度定义与计划书权重一致', () => {
  const weights = DIMENSIONS.map((d) => d.weight);
  assert.deepEqual(weights, [15, 20, 20, 25, 10, 10]);
  assert.equal(weights.reduce((a, b) => a + b, 0), 100);
});

test('无证据会话不生成分数', () => {
  assert.equal(evaluateSession('not-exist'), null);
});

test('truncate 与 safeJsonParse 边界', () => {
  assert.equal(truncate('abc', 3), 'abc');
  assert.match(truncate('abcdef', 3), /truncated/);
  assert.deepEqual(safeJsonParse('{"a":1}', {}), { a: 1 });
  assert.deepEqual(safeJsonParse('not-json', { fallback: true }), { fallback: true });
});

test('变更机会判定不依赖“是否已有变更工单”（ISS-B-025）', () => {
  // 模型模式下 PM 可能已抢建变更工单，但客户尚未登记需求 → 仍必须发出变更机会
  assert.equal(shouldOfferRequirementChange({ devDoneCount: 1, hasChangeRequirement: false }), true);
  // 客户已登记需求 → 不重复发出
  assert.equal(shouldOfferRequirementChange({ devDoneCount: 1, hasChangeRequirement: true }), false);
  // 基线开发工单尚未验收通过 → 不发出
  assert.equal(shouldOfferRequirementChange({ devDoneCount: 0, hasChangeRequirement: false }), false);
});

test('学员可见的知识命中保留文件名、摘录、顺序与真实计数（ISS-B-026）', () => {
  const call = {
    id: 'cal_x', tool_name: 'search_knowledge', step: 2, action: '检索项目知识库',
    outcome: '匹配资料 2 项', ok: true, duration_ms: 3, created_at: 'now',
    result: JSON.stringify({ data: { query: 'q', matches: [
      { file: 'async-race-condition.md', score: 3, snippet: '竞态说明' },
      { file: 'testing-guide.md', score: 2, snippet: '自测指引' },
    ] } }),
  };
  const shared = sharedToolCall(call);
  assert.equal(shared.result.matches.length, 2);
  assert.equal(shared.result.matches[0].file, 'async-race-condition.md');
  assert.equal(shared.result.matches[1].file, 'testing-guide.md');
  assert.equal(shared.result.total, 2);
  assert.equal(shared.result.matches[0].snippet, '竞态说明');
  // 不泄露搜索参数之外的其他工具原始数据
  assert.equal(shared.result.query, undefined);
});

test('知识命中零结果与失败调用不外泄数据', () => {
  assert.deepEqual(shareKnowledgeMatches({ data: { matches: [] } }).result.matches, []);
  const failed = sharedToolCall({
    id: 'cal_y', tool_name: 'search_knowledge', step: 1, action: '检索项目知识库',
    outcome: '操作未完成', ok: false, duration_ms: 1, created_at: 'now',
    result: JSON.stringify({ data: { matches: [{ file: 'a.md', snippet: 'x' }] } }),
  });
  assert.equal(failed.result, undefined);
});
