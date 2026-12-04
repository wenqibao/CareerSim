// A-ISS-006 定向复现与修复验证（对应 B 的 REQ-B-B-20261204T044209Z-92e4b1-01）
// 复现 B 的原始序列，并验证修复后：跨会话改派被拒、合法指派可用、原学员主流程不被阻断。
// 运行： node tools/repro-a-iss-006.mjs
// 输出： docs/evidence/repro-a-iss-006.txt
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const workspaceRoot = path.resolve(backendRoot, '..');

// 自测固定使用规则决策模式，保证确定性与可重复；真实模型验证见 tools/verify-model.mjs
process.env.LLM_BASE_URL = '';
process.env.LLM_API_KEY = '';
process.env.LLM_MODEL = '';
process.env.DB_PATH = 'data/repro-iss006.db';
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path.join(backendRoot, 'data', `repro-iss006.db${suffix}`), { force: true });
}

const { startServer } = await import('../src/server.mjs');
const { config } = await import('../src/config.mjs');
const { closeDb } = await import('../src/db/index.mjs');
const { waitForIdle } = await import('../src/core/events.mjs');

const lines = [];
const results = [];
function log(text = '') {
  lines.push(text);
  process.stdout.write(`${text}\n`);
}
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  → ${detail}`}`);
}

const { server, port } = await startServer({ port: 0, dbPath: config.dbPath });
const base = `http://127.0.0.1:${port}${config.apiPrefix}`;
log(`# A-ISS-006 定向复现（修复后）`);
log(`base_url: ${base}`);
log(`node: ${process.version}`);
log(`generated_at: ${new Date().toISOString()}`);
log('');

async function api(method, p, { token, body } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${p}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, body: json };
}

async function login(username, password) {
  const res = await api('POST', '/auth/login', { body: { username, password } });
  return { token: res.body?.data?.access_token, user: res.body?.data?.user };
}

const s1 = await login('student01', 'Student@123');
const s2 = await login('student02', 'Student@123');
const mgr = await login('manager01', 'Manager@123');
log(`student01=${s1.user.id}  student02=${s2.user.id}  manager=${mgr.user.id}`);

const projects = await api('GET', '/projects', { token: s1.token });
const projectId = projects.body.data.projects[0].id;
const session = await api('POST', '/sessions', { token: s1.token, body: { project_id: projectId, mode: 'training' } });
const sessionId = session.body.data.session.id;
await api('POST', `/sessions/${sessionId}/start`, { token: s1.token });
await waitForIdle({ timeoutMs: 30000 });
log(`session=${sessionId}`);

const tickets = await api('GET', `/sessions/${sessionId}/tickets`, { token: s1.token });
const dev1 = tickets.body.data.tickets.find((t) => t.code === 'DEV-001');
log(`DEV-001=${dev1.id} assignee=${dev1.assignee_id} status=${dev1.status}`);

// 步骤 1：B 的原始攻击序列——经理跨会话改派
const crossAssign = await api('PATCH', `/manager/tickets/${dev1.id}`, {
  token: mgr.token,
  body: { assignee_id: s2.user.id, reason: 'cross-session probe (B repro)' },
});
log('');
log('## 步骤1：跨会话改派');
log(`status=${crossAssign.status} code=${crossAssign.body?.code} details=${JSON.stringify(crossAssign.body?.details)}`);
check('跨会话改派被拒绝（期望 422）', crossAssign.status === 422, `实际 ${crossAssign.status}`);
check('错误码为 ASSIGNEE_NOT_IN_SESSION', crossAssign.body?.code === 'ASSIGNEE_NOT_IN_SESSION', crossAssign.body?.code);

const afterAttack = await api('GET', `/tickets/${dev1.id}`, { token: s1.token });
check(
  '被拒后工单负责人未被改写',
  afterAttack.body?.data?.ticket?.assignee_id === dev1.assignee_id,
  `${afterAttack.body?.data?.ticket?.assignee_id} vs ${dev1.assignee_id}`,
);

// 步骤 2：合法同会话指派仍可用
const legalAssign = await api('PATCH', `/manager/tickets/${dev1.id}`, {
  token: mgr.token,
  body: { assignee_id: s1.user.id, priority: 'P0', reason: 'same-session assign (legal)' },
});
log('');
log('## 步骤2：同会话指派');
log(`status=${legalAssign.status} code=${legalAssign.body?.code}`);
check('同会话合法指派成功（期望 200）', legalAssign.status === 200, `实际 ${legalAssign.status}`);
check(
  '合法指派后负责人为 student01',
  legalAssign.body?.data?.ticket?.assignee_id === s1.user.id,
  legalAssign.body?.data?.ticket?.assignee_id,
);

// 步骤 3：原学员主流程不再被阻断——领取并提交
const claim = await api('POST', `/tickets/${dev1.id}/claim`, { token: s1.token, body: {} });
check('student01 可正常领取工单', claim.status === 200, `实际 ${claim.status}`);

const submit = await api('POST', `/sessions/${sessionId}/submissions`, {
  token: s1.token,
  body: { ticket_id: dev1.id, summary: 'A-ISS-006 修复验证：提交未修改代码，用于确认主流程不再被 403 阻断。' },
});
check('student01 提交不再 403（期望 202）', submit.status === 202, `实际 ${submit.status} code=${submit.body?.code}`);

if (submit.status === 202) {
  const jobId = submit.body.data.job_id;
  let job = null;
  for (let i = 0; i < 200; i += 1) {
    const res = await api('GET', `/jobs/${jobId}`, { token: s1.token });
    job = res.body?.data?.job;
    if (job?.status === 'succeeded' || job?.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await waitForIdle({ timeoutMs: 60000 });
  log('');
  log('## 步骤3：提交与验收链');
  log(`job=${JSON.stringify(job && { status: job.status, result: job.result })}`);
  const finalTicket = await api('GET', `/tickets/${dev1.id}`, { token: s1.token });
  log(`DEV-001 status after submit=${finalTicket.body?.data?.ticket?.status}`);
  const bug = await api('GET', `/sessions/${sessionId}/tickets`, { token: s1.token });
  const bugTickets = (bug.body?.data?.tickets ?? []).filter((t) => t.type === 'bug');
  log(`bug tickets=${bugTickets.map((t) => `${t.code}:${t.status}`).join(',') || 'none'}`);
  check('提交后产生真实测试结果并进入返工链', ['rework', 'done'].includes(finalTicket.body?.data?.ticket?.status), finalTicket.body?.data?.ticket?.status);
}

const passed = results.filter((r) => r.ok).length;
log('');
log(`# 结果：${passed}/${results.length} 通过`);
const failed = results.filter((r) => !r.ok);
if (failed.length) log(`失败项：${failed.map((f) => f.name).join('；')}`);

const evidenceDir = path.join(workspaceRoot, 'docs', 'evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
const file = path.join(evidenceDir, 'repro-a-iss-006.txt');
fs.writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
process.stdout.write(`written: ${file}\n`);

server.close();
await new Promise((r) => setTimeout(r, 100));
closeDb();
process.exit(failed.length === 0 ? 0 : 1);
