// 端到端自测（A-08）：从登录到交付评价，全链路走真实 HTTP 与真实测试执行。
// 运行： node tools/e2e.mjs
// 输出： docs/evidence/e2e-run.json + 控制台断言摘要 + 退出码
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const workspaceRoot = path.resolve(backendRoot, '..');

// 独立数据库，避免污染演示库
// 自测固定使用规则决策模式，保证确定性与可重复；真实模型验证见 tools/verify-model.mjs
process.env.LLM_BASE_URL = '';
process.env.LLM_API_KEY = '';
process.env.LLM_MODEL = '';
process.env.DB_PATH = 'data/e2e.db';
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path.join(backendRoot, 'data', `e2e.db${suffix}`), { force: true });
}

const { startServer } = await import('../src/server.mjs');
const { config } = await import('../src/config.mjs');
const { detectDocker } = await import('../src/testing/isolation.mjs');
const { waitForIdle } = await import('../src/core/events.mjs');

const { closeDb } = await import('../src/db/index.mjs');

const startedAt = Date.now();
const assertions = [];
const steps = [];
const failures = [];

function check(name, condition, detail = null) {
  const record = { name, ok: Boolean(condition), detail };
  assertions.push(record);
  if (!record.ok) failures.push(record);
  process.stdout.write(`${record.ok ? 'PASS' : 'FAIL'}  ${name}${record.ok || !detail ? '' : `  → ${JSON.stringify(detail)}`}\n`);
  return record.ok;
}

function step(name, info = {}) {
  steps.push({ name, at: Date.now() - startedAt, ...info });
  process.stdout.write(`\n=== ${name} ===\n`);
}

const { server, port } = await startServer({ port: 0, dbPath: config.dbPath });
const base = `http://127.0.0.1:${port}${config.apiPrefix}`;
process.stdout.write(`server ready: ${base}\n`);

async function api(method, p, { token, body } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${p}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = { code: 'NO_BODY', message: 'empty response' };
  }
  return { status: res.status, ...json };
}

async function login(username, password) {
  const res = await api('POST', '/auth/login', { body: { username, password } });
  if (res.status !== 200) throw new Error(`登录失败 ${username}: ${JSON.stringify(res)}`);
  return res.data.access_token;
}

async function pollJob(jobId, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await api('GET', `/jobs/${jobId}`, { token: studentToken });
    if (res.data?.job?.status === 'succeeded' || res.data?.job?.status === 'failed') return res.data.job;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`job 超时: ${jobId}`);
}

async function idle(label) {
  const ok = await waitForIdle({ timeoutMs: 90000 });
  if (!ok) check(`事件队列在 ${label} 后清空`, false, { pending: 'timeout' });
  return ok;
}

async function ticketsOf(sessionId, token) {
  const res = await api('GET', `/sessions/${sessionId}/tickets`, { token });
  return res.data.tickets;
}

async function findFile(sessionId, token, filePath) {
  const res = await api('GET', `/sessions/${sessionId}/files`, { token });
  return res.data.files.find((f) => f.path === filePath);
}

async function writeFile(sessionId, token, filePath, content) {
  const meta = await findFile(sessionId, token, filePath);
  const res = await api('PUT', `/sessions/${sessionId}/files/${meta.id}`, {
    token,
    body: { content, base_version: meta.version },
  });
  if (res.status !== 200) throw new Error(`写文件失败 ${filePath}: ${JSON.stringify(res)}`);
  return res.data.file;
}

async function submit(sessionId, token, ticketId, summary) {
  const res = await api('POST', `/sessions/${sessionId}/submissions`, {
    token,
    body: { ticket_id: ticketId, summary },
  });
  if (res.status !== 202) throw new Error(`提交失败: ${JSON.stringify(res)}`);
  const job = await pollJob(res.data.job_id);
  await idle('提交处理');
  return { submission: res.data.submission, job };
}

async function claim(sessionId, token, ticketId) {
  const res = await api('POST', `/tickets/${ticketId}/claim`, { token, body: {} });
  if (res.status !== 200) throw new Error(`领单失败: ${JSON.stringify(res)}`);
  return res.data.ticket;
}

const studentToken = await login('student01', 'Student@123');
const managerToken = await login('manager01', 'Manager@123');
process.stdout.write('登录成功: student01 / manager01\n');

// ---------------------------------------------------------------- 1. 权限
step('认证与权限');
{
  const noAuth = await api('GET', '/sessions');
  check('未认证访问被拒绝（401）', noAuth.status === 401, noAuth);
  const badPwd = await api('POST', '/auth/login', { body: { username: 'student01', password: 'wrong' } });
  check('错误密码被拒绝（401）', badPwd.status === 401, badPwd.status);
  const studentHitManager = await api('GET', '/manager/dashboard', { token: studentToken });
  check('学员访问经理端被拒绝（403）', studentHitManager.status === 403, studentHitManager.status);
  const managerHitStudent = await api('GET', '/students/me/profile', { token: managerToken });
  check('经理访问学员专属接口被拒绝（403）', managerHitStudent.status === 403, managerHitStudent.status);
  const health = await api('GET', '/health');
  check('健康检查可用', health.status === 200 && health.data.db_ready === true);
}

// ---------------------------------------------------------------- 2. 建档
step('项目与会话');
const projects = await api('GET', '/projects', { token: studentToken });
check('项目列表可用', projects.status === 200 && projects.data.projects.length >= 1);
const project = projects.data.projects[0];
const created = await api('POST', '/sessions', {
  token: studentToken,
  body: { project_id: project.id, mode: 'training' },
});
check('创建会话成功（201）', created.status === 201, created);
const sessionId = created.data.session.id;
const duplicateDraft = await api('POST', '/sessions', { token: studentToken, body: { project_id: project.id, mode: 'training' } });
check('同项目同模式的待开始会话拒绝重复创建', duplicateDraft.status === 409
  && duplicateDraft.code === 'SESSION_ALREADY_EXISTS' && duplicateDraft.details?.session_id === sessionId);
const started = await api('POST', `/sessions/${sessionId}/start`, { token: studentToken, body: {} });
check('启动会话成功', started.status === 200 && started.data.session.status === 'running', started);
await idle('会话启动');
const duplicateRunning = await api('POST', '/manager/sessions', {
  token: managerToken, body: { project_id: project.id, student_id: created.data.session.student_id, mode: 'training' },
});
check('经理分配与学生创建共用运行中去重规则', duplicateRunning.status === 409 && duplicateRunning.details?.status === 'running');
const { run: writeFixture } = await import('../src/db/index.mjs');
const legacyDraft = 'test-legacy-duplicate-session';
writeFixture(`INSERT INTO training_sessions (id, project_id, student_id, mode, status, phase, created_at)
              VALUES (?, ?, ?, 'training', 'created', 'setup', ?)`, legacyDraft, project.id, created.data.session.student_id, new Date().toISOString());
try {
  const legacyStart = await api('POST', `/sessions/${legacyDraft}/start`, { token: studentToken, body: {} });
  check('旧版重复草稿无法重复启动实训', legacyStart.status === 409 && legacyStart.details?.session_id === sessionId);
} finally {
  writeFixture('DELETE FROM training_sessions WHERE id = ?', legacyDraft);
}

let tickets = await ticketsOf(sessionId, studentToken);
const dev1 = tickets.find((t) => t.code === 'DEV-001');
check('PM 自动派发 DEV-001', Boolean(dev1), tickets.map((t) => t.code));
check('DEV-001 处于待领取', dev1?.status === 'pending', dev1?.status);

// 工单来源事件可追溯（B 的 ISS-B-20261204T064908Z-a7e163-01 回归）
const startEvents = await api('GET', `/sessions/${sessionId}/events`, { token: studentToken });
const startedEvent = (startEvents.data.events ?? []).find((e) => e.type === 'SESSION_STARTED');
check(
  'PM 创建的工单记录来源事件（source_event_id）',
  Boolean(dev1?.source_event_id) && dev1.source_event_id === startedEvent?.id,
  { ticket_source: dev1?.source_event_id ?? null, session_started_event: startedEvent?.id ?? null },
);

const files = await api('GET', `/sessions/${sessionId}/files`, { token: studentToken });
check('工作区已播种（含源码与公开测试）', files.data.files.length >= 5, files.data.files.length);
const storeFile = files.data.files.find((f) => f.path === 'src/weatherStore.js');
check('工作区包含 src/weatherStore.js', Boolean(storeFile));

// 版本冲突保护（不写入任何内容）
const conflict = await api('PUT', `/sessions/${sessionId}/files/${storeFile.id}`, {
  token: studentToken,
  body: { content: '// stale write', base_version: 999 },
});
check(
  '文件版本冲突返回 409 并带最新内容',
  conflict.status === 409 && Boolean(conflict.details?.current_content),
  conflict.status,
);

// ---------------------------------------------------------------- 3. 公开自测
step('公开测试（初始缺陷）');
const publicRunReq = await api('POST', `/sessions/${sessionId}/test-runs`, {
  token: studentToken,
  body: { suite: 'public' },
});
check('公开测试返回 202 + job_id', publicRunReq.status === 202 && Boolean(publicRunReq.data.job_id));
const publicJob = await pollJob(publicRunReq.data.job_id);
check('公开测试真实执行完成', publicJob.status === 'succeeded', publicJob);
check('初始代码公开测试通过', publicJob.result?.status === 'passed', publicJob.result);
const publicRun = await api('GET', `/test-runs/${publicJob.result.run_id}`, { token: studentToken });
check('学员可见公开用例明细', publicRun.data.run.results.length >= 3, publicRun.data.run.results.length);

// ---------------------------------------------------------------- 4. 第一轮失败
step('第一轮提交：真实测试失败 → 缺陷 → 返工');
const claimDev1 = await claim(sessionId, studentToken, dev1.id);
check('领取 DEV-001 后进入进行中', claimDev1.status === 'in_progress', claimDev1.status);
const round1 = await submit(sessionId, studentToken, dev1.id, '提交当前工作区状态，验证验收流程与基线用例的失败情况。');
check('提交返回真实测试结果', round1.job.status === 'succeeded', round1.job);
const afterFailure = await api('GET', `/sessions/${sessionId}/submissions`, { token: studentToken });
check('真实测试失败后提交进入拒绝终态', afterFailure.data?.submissions?.find(s => s.id === round1.submission.id)?.status === 'rejected');
check(
  '提交任务的 job.result 含 run_id 与统计',
  Boolean(round1.job.result?.run_id) && typeof round1.job.result?.failed === 'number',
  round1.job.result,
);
tickets = await ticketsOf(sessionId, studentToken);
const dev1After = tickets.find((t) => t.code === 'DEV-001');
check('初始代码验收失败（DEV-001 转返工）', dev1After.status === 'rework', dev1After.status);
const bug1 = tickets.find((t) => t.type === 'bug');
check('QA 自动创建缺陷工单', Boolean(bug1), tickets.map((t) => `${t.code}:${t.status}`));
check('缺陷工单关联父工单并置为 P0', bug1?.priority === 'P0' && bug1?.parent_ticket_id === dev1.id, bug1?.priority);
const bugText = `${bug1?.title ?? ''}|${bug1?.description ?? ''}`;
// 学生可见出口全量交叉比对：任何接口返回都不得包含隐藏用例名
{
  const { all: dbAll } = await import('../src/db/index.mjs');
  const hiddenNames = dbAll(
    `SELECT DISTINCT tr.case_name AS name FROM test_results tr JOIN test_runs r ON r.id = tr.run_id
      WHERE r.session_id = ? AND tr.hidden = 1 AND tr.case_name IS NOT NULL`,
    sessionId,
  ).map((r) => r.name);
  const detail = await api('GET', '/tickets/' + bug1.id, { token: studentToken });
  const msgs = await api('GET', '/sessions/' + sessionId + '/messages', { token: studentToken });
  const listAgain = await api('GET', '/sessions/' + sessionId + '/tickets', { token: studentToken });
  const runsList = await api('GET', '/sessions/' + sessionId + '/agent-runs', { token: studentToken });
  const events = await api('GET', '/sessions/' + sessionId + '/events', { token: studentToken });
  const testRuns = await api('GET', '/sessions/' + sessionId + '/test-runs', { token: studentToken });
  const runIds = (runsList.data?.runs ?? []).slice(0, 5).map((r) => r.id);
  const runDetails = [];
  for (const id of runIds) runDetails.push(await api('GET', '/agent-runs/' + id, { token: studentToken }));
  const visible = JSON.stringify({ detail, msgs, listAgain, runsList, events, testRuns, runDetails });
  const hits = hiddenNames.filter((n) => n && visible.includes(n));
  check('学生可见出口零隐藏用例名（工单/消息/运行/事件/测试）', hiddenNames.length > 0 && hits.length === 0, {
    hidden_total: hiddenNames.length,
    leaked: hits.slice(0, 5),
  });
  // 旧库存量：模拟修复前的历史行，读取时也必须脱敏
  const legacyName = hiddenNames[0];
  const { run: dbRun2 } = await import('../src/db/index.mjs');
  dbRun2('INSERT INTO agent_messages (id, session_id, agent, role, content, visibility, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    'msg_legacy_leak', sessionId, 'qa', 'agent', '历史记录命中 ' + legacyName, 'shared', '{}', new Date().toISOString());
  const legacyMsgs = await api('GET', '/sessions/' + sessionId + '/messages', { token: studentToken });
  check('旧库存量读取同样脱敏', !JSON.stringify(legacyMsgs).includes(legacyName), { leaked: JSON.stringify(legacyMsgs).includes(legacyName) });
  // 隐藏断言正文：不能出现在学生可见的工具结果里
  const hiddenMsgs = dbAll(
    "SELECT DISTINCT tr.message AS m FROM test_results tr JOIN test_runs r ON r.id = tr.run_id WHERE r.session_id = ? AND tr.hidden = 1 AND tr.status = 'fail' AND tr.message IS NOT NULL",
    sessionId,
  ).map((r) => r.m).filter((m) => m && m.length > 20);
  const msgHits = hiddenMsgs.filter((m) => visible.includes(m.slice(0, 60)));
  check('学生可见出口不含隐藏断言正文', hiddenMsgs.length > 0 && msgHits.length === 0, {
    hidden_msgs: hiddenMsgs.length,
    leaked: msgHits.length,
  });
  // 旧库中的运行详情（含历史 tool_calls.result JSON 字符串）也必须脱敏
  const legacyRunId = 'run_legacy_leak';
  dbRun2(
    'INSERT INTO agent_runs (id, session_id, agent, trigger_type, mode, status, steps, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    legacyRunId,
    sessionId,
    'qa',
    'CODE_SUBMITTED',
    'rule',
    'succeeded',
    1,
    new Date().toISOString(),
  );
  dbRun2(
    'INSERT INTO tool_calls (id, run_id, session_id, agent, tool_name, args, ok, result, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    'tc_legacy_leak',
    legacyRunId,
    sessionId,
    'qa',
    'get_test_output',
    '{}',
    1,
    JSON.stringify({ results: [{ name: legacyName, status: 'fail', message: hiddenMsgs[0] ?? 'AssertionError: expected 1 to equal 2' }] }),
    new Date().toISOString(),
  );
  const legacyRun = await api('GET', '/agent-runs/' + legacyRunId, { token: studentToken });
  const legacyText = JSON.stringify(legacyRun);
  const legacyCall = (legacyRun.data?.run?.tool_calls ?? [])[0] ?? {};
  let legacyPayload = null;
  try {
    legacyPayload = typeof legacyCall.result === 'string' ? JSON.parse(legacyCall.result) : (legacyCall.result ?? null);
  } catch {
    legacyPayload = null;
  }
  const legacyMsg = legacyPayload?.results?.[0]?.message ?? '';
  const legacyTail = String(hiddenMsgs[0] ?? '').replaceAll(legacyName, '').slice(0, 30);
  check(
    '旧库 tool_calls.result（JSON 字符串）解析后脱敏',
    Boolean(legacyCall.result) && legacyMsg.includes('隐藏用例') && !legacyText.includes(legacyName) && (!legacyTail || !legacyText.includes(legacyTail)),
    { msg: legacyMsg.slice(0, 40), leakedName: legacyText.includes(legacyName) },
  );
}
check(
  '缺陷工单不泄露隐藏用例名称（学员可见字段）',
  !/[A-Z]\d+\s/.test(bugText) && !bugText.includes('连续切换城市') && !bugText.includes('hidden'),
  bugText.slice(0, 80),
);

const failedRun = await api('GET', `/sessions/${sessionId}/test-runs`, { token: managerToken });
const firstFailed = failedRun.data.runs.find((r) => r.status === 'failed');
check('存在真实失败测试记录', Boolean(firstFailed), failedRun.data.runs.map((r) => r.status));
const masked = await api('GET', `/test-runs/${firstFailed.id}`, { token: studentToken });
const hiddenCases = masked.data.run.results.filter((r) => r.case_name === '隐藏用例' || r.case_name.startsWith('hidden_case_#'));
check('隐藏用例对学员脱敏（不泄露用例名与消息）', hiddenCases.length > 0 && hiddenCases.every((c) => !c.message || c.message.includes('隐藏用例')), hiddenCases.map((c) => c.message).slice(0, 2));

// 导师协作：真实求助 → 导师读取测试证据与差异 → 分级指导
step('导师协作（真实求助链路）');
const mentorReq = await api('POST', `/sessions/${sessionId}/mentor/messages`, {
  token: studentToken,
  body: { message: '竞态 错误处理 自测：连续切换城市时结果不稳定，我该怎么定位？', level: 'L2', ticket_id: dev1.id },
});
check('导师求助返回 202', mentorReq.status === 202, mentorReq.status);
const mentorJob = await pollJob(mentorReq.data.job_id);
check('导师 Agent 执行完成', mentorJob.status === 'succeeded', mentorJob);
const messages = await api('GET', `/sessions/${sessionId}/messages`, { token: studentToken });
const hint = messages.data.messages.find((m) => m.agent === 'mentor' && m.meta?.hint_level);
check('导师给出分级指导（L2）', Boolean(hint) && hint.meta.hint_level === 'L2', hint?.meta?.hint_level);
check('指导内容引用真实测试证据', Boolean(hint) && /测试|用例|通过/.test(hint.content), hint?.content?.slice(0, 60));

// 学员可见的知识命中：同一次导师运行，学生详情必须能看到资料名与摘录（ISS-B-026）
const mentorRuns = await api('GET', `/sessions/${sessionId}/agent-runs`, { token: studentToken });
const mentorRun = (mentorRuns.data.runs ?? []).find((r) => r.agent === 'mentor' && r.status === 'succeeded');
const mentorDetail = mentorRun
  ? await api('GET', `/agent-runs/${mentorRun.id}`, { token: studentToken })
  : { data: null };
const knowledgeCall = (mentorDetail.data?.run?.tool_calls ?? []).find((c) => c.tool_name === 'search_knowledge' && c.ok);
const knowledgeMatches = knowledgeCall?.result?.matches ?? [];
check('学员可见导师的知识命中列表', Array.isArray(knowledgeMatches) && knowledgeMatches.length > 0, knowledgeMatches.length);
check(
  '知识命中含文件名与摘录且不含路径',
  knowledgeMatches.every((m) => typeof m.file === 'string' && m.file.length > 0 && !m.file.includes('/') && !m.file.includes('\\') && typeof m.snippet === 'string'),
  knowledgeMatches.map((m) => m.file),
);
check(
  '知识命中保留真实计数',
  Number(knowledgeCall?.result?.total) === knowledgeMatches.length,
  { total: knowledgeCall?.result?.total, shown: knowledgeMatches.length },
);

// ---------------------------------------------------------------- 5. 部分修复
step('第二轮：只修竞态（部分修复）');
const stage1 = fs.readFileSync(path.join(backendRoot, 'hidden', 'weather-console', 'reference', 'stage1_race.js'), 'utf8');
await claim(sessionId, studentToken, bug1.id);
await writeFile(sessionId, studentToken, 'src/weatherStore.js', stage1);
const round2 = await submit(sessionId, studentToken, bug1.id, '按请求序号丢弃过期响应，修复竞态；错误处理另行处理。');
check('部分修复提交执行成功', round2.job.status === 'succeeded', round2.job);
tickets = await ticketsOf(sessionId, studentToken);
check('DEV-001 验收通过', tickets.find((t) => t.code === 'DEV-001').status === 'done', tickets.find((t) => t.code === 'DEV-001').status);
check('缺陷工单闭环为已完成', tickets.find((t) => t.id === bug1.id).status === 'done');
check('PM 顺序派发 DEV-002', Boolean(tickets.find((t) => t.code === 'DEV-002')));
const chgTicket = tickets.find((t) => t.code === 'CHG-001');
check('客户 Agent 发布需求变更 CHG-001', Boolean(chgTicket));
const chgEvents = await api('GET', `/sessions/${sessionId}/events`, { token: studentToken });
const changedEvent = (chgEvents.data.events ?? []).find((e) => e.type === 'REQUIREMENT_CHANGED');
check(
  'CHG-001 关联需求（requirement_id 与事件一致）',
  Boolean(chgTicket?.requirement_id) && chgTicket.requirement_id === changedEvent?.payload?.requirement_id,
  { ticket_requirement: chgTicket?.requirement_id ?? null, event_requirement: changedEvent?.payload?.requirement_id ?? null },
);

// ---------------------------------------------------------------- 6. 第二轮失败与修复
step('第三轮：DEV-002 错误处理');
tickets = await ticketsOf(sessionId, studentToken);
const dev2 = tickets.find((t) => t.code === 'DEV-002');
await claim(sessionId, studentToken, dev2.id);
await submit(sessionId, studentToken, dev2.id, '错误处理尚未改动，先提交验证基线用例的失败范围。');
tickets = await ticketsOf(sessionId, studentToken);
check('DEV-002 未修复时验收失败', tickets.find((t) => t.code === 'DEV-002').status === 'rework');
const bug2 = tickets.filter((t) => t.type === 'bug').find((t) => t.parent_ticket_id === dev2.id);
check('DEV-002 产生独立缺陷工单', Boolean(bug2));

const stage2 = fs.readFileSync(path.join(backendRoot, 'hidden', 'weather-console', 'reference', 'stage2_errors.js'), 'utf8');
await claim(sessionId, studentToken, bug2.id);
await writeFile(sessionId, studentToken, 'src/weatherStore.js', stage2);
await submit(sessionId, studentToken, bug2.id, '区分城市不存在与上游异常，失败时复位 loading 并提供 retryLast 重试入口。');
tickets = await ticketsOf(sessionId, studentToken);
check('DEV-002 修复后验收通过', tickets.find((t) => t.code === 'DEV-002').status === 'done', tickets.find((t) => t.code === 'DEV-002').status);

// ---------------------------------------------------------------- 7. 变更需求
step('第四轮：变更需求 CHG-001（最近查询记录）');
tickets = await ticketsOf(sessionId, studentToken);
const chg = tickets.find((t) => t.code === 'CHG-001');
await claim(sessionId, studentToken, chg.id);
await submit(sessionId, studentToken, chg.id, '最近查询记录尚未实现，先提交确认变更验收用例的失败范围。');
tickets = await ticketsOf(sessionId, studentToken);
check('CHG-001 未实现时验收失败', tickets.find((t) => t.code === 'CHG-001').status === 'rework');
const bug3 = tickets.filter((t) => t.type === 'bug').find((t) => t.parent_ticket_id === chg.id);
check('CHG-001 产生缺陷工单', Boolean(bug3));

const full = fs.readFileSync(path.join(backendRoot, 'hidden', 'weather-console', 'reference', 'weatherStore.js'), 'utf8');
await claim(sessionId, studentToken, bug3.id);
await writeFile(sessionId, studentToken, 'src/weatherStore.js', full);
await submit(sessionId, studentToken, bug3.id, '实现最近查询记录：最新在前、去重、最多 5 条，失败不写入。');
tickets = await ticketsOf(sessionId, studentToken);
check('CHG-001 实现后验收通过', tickets.find((t) => t.code === 'CHG-001').status === 'done', tickets.find((t) => t.code === 'CHG-001').status);

// ---------------------------------------------------------------- 8. 交付与评价
step('交付与能力评价');
await idle('全部验收');
const sessionDetail = await api('GET', `/sessions/${sessionId}`, { token: studentToken });
check('会话进入已完成', sessionDetail.data.session.status === 'completed', sessionDetail.data.session.status);
const duplicateComplete = await api('POST', '/sessions', { token: studentToken, body: { project_id: project.id, mode: 'training' } });
check('已结项会话拒绝同模式重复创建', duplicateComplete.status === 409 && duplicateComplete.details?.status === 'completed');
tickets = await ticketsOf(sessionId, studentToken);
check('生成交付记录工单 DELIVER-001', tickets.some((t) => t.code === 'DELIVER-001'), tickets.map((t) => t.code));

const evaluation = await api('GET', `/sessions/${sessionId}/evaluation`, { token: studentToken });
const evalData = evaluation.data.evaluation;
check('评价报告已生成', Boolean(evaluation.data.report), evaluation.data.report?.id);
check('评价含 6 个维度', evalData.dimensions.length === 6, evalData.dimensions.length);
check('缺证据维度标记未评估（不为 0）', evalData.dimensions.every((d) => d.evaluated || d.score === null));
check('评价覆盖率可追溯', typeof evalData.coverage.percent === 'number', evalData.coverage);

const profile = await api('GET', '/students/me/profile', { token: studentToken });
check('学员画像已更新', Boolean(profile.data.profile) && profile.data.profile.version >= 1, profile.data.profile?.version);

// ---------------------------------------------------------------- 9. Agent 真实性
step('Agent 与事件追溯');
const agentRuns = await api('GET', `/sessions/${sessionId}/agent-runs`, { token: managerToken });
const runs = agentRuns.data.runs;
const firstAssignment = runs.find(item => item.agent === 'pm' && item.trigger_type === 'SESSION_STARTED');
const assignmentTrace = await api('GET', `/agent-runs/${firstAssignment?.id}`, { token: studentToken });
const assignmentSteps = assignmentTrace.data?.run?.tool_calls ?? [];
check('历史与当前工具调用可查看顺序和业务结果', assignmentSteps[0]?.step === 1
  && /任务模板/.test(assignmentSteps[0].outcome) && assignmentSteps.some(call => /DEV-001/.test(call.outcome) && !call.args));
for (const agent of ['pm', 'qa', 'mentor', 'customer', 'evaluator']) {
  if (agent === 'mentor') continue;
  check(`Agent ${agent} 有真实运行记录`, runs.some((r) => r.agent === agent), runs.map((r) => r.agent));
}
check('Agent 运行模式如实标注', runs.every((r) => ['rule', 'model'].includes(r.mode)));
check('Agent 运行有终止状态', runs.every((r) => ['succeeded', 'failed', 'terminated'].includes(r.status)));

const runDetail = await api('GET', `/agent-runs/${runs[0].id}`, { token: managerToken });
check('运行详情包含真实工具调用', runDetail.data.run.tool_calls.length >= 1, runDetail.data.run.tool_calls.length);

const events = await api('GET', `/sessions/${sessionId}/events`, { token: managerToken });
const eventTypes = new Set(events.data.events.map((e) => e.type));
for (const type of ['SESSION_STARTED', 'CODE_SUBMITTED', 'TEST_FAILED', 'BUG_CREATED', 'TICKET_ACCEPTED', 'REQUIREMENT_CHANGED', 'TRAINING_COMPLETED', 'PROFILE_UPDATED']) {
  check(`事件 ${type} 已发生`, eventTypes.has(type));
}
check('事件无失败状态（全部处理完成）', events.data.events.every((e) => e.status === 'done'), events.data.events.filter((e) => e.status !== 'done').map((e) => e.type));

// ---------------------------------------------------------------- 10. 双端一致
step('经理端与双端一致性');
const dashboard = await api('GET', '/manager/dashboard', { token: managerToken });
check('驾驶舱返回真实统计', dashboard.status === 200 && dashboard.data.metrics.sessions_total >= 1, dashboard.data.metrics);
check('驾驶舱测试通过率有数据', dashboard.data.metrics.test_runs_total >= 4, dashboard.data.metrics.test_runs_total);

const managerTickets = await api('GET', `/manager/tickets?session_id=${sessionId}`, { token: managerToken });
const studentTickets = await ticketsOf(sessionId, studentToken);
check('同一会话工单在两端一致', managerTickets.data.tickets.length === studentTickets.length, {
  manager: managerTickets.data.tickets.length,
  student: studentTickets.length,
});

const intervention = await api('PATCH', `/manager/tickets/${studentTickets[0].id}`, {
  token: managerToken,
  body: { priority: 'P1', reason: '联调演示：调整优先级' },
});
check('经理人工干预成功并留痕', intervention.status === 200, intervention.status);
const forbiddenStatus = await api('PATCH', `/manager/tickets/${studentTickets[0].id}`, {
  token: managerToken,
  body: { status: 'done', reason: '尝试跳过验收' },
});
check('经理不得直接改工单状态', forbiddenStatus.status === 403, forbiddenStatus.status);

// A-ISS-006 回归：不可把工单指派给会话外学员
const allStudents = await api('GET', '/manager/students', { token: managerToken });
const outsider = (allStudents.data.students ?? []).find((s) => s.username === 'student02');
const badAssign = await api('PATCH', `/manager/tickets/${studentTickets[0].id}`, {
  token: managerToken,
  body: { assignee_id: outsider?.id, reason: '联调：指派给会话外学员' },
});
check('经理不得把工单指派给会话外学员（422）', badAssign.status === 422, badAssign.status);

const managerReports = await api('GET', '/manager/reports', { token: managerToken });
check('经理端可查看评价报告', managerReports.data.reports.length >= 1, managerReports.data.reports.length);
const managerPlan = await api('GET', `/manager/reports?session_id=${sessionId}`, { token: managerToken });
const reportPlan = managerPlan.data?.recommendations ?? [];
check('双端使用同一份有证据、练法和验收标准的建议', reportPlan.length === 3
  && reportPlan.every(item => item.reason && item.actions.length >= 2 && item.success)
  && JSON.stringify(reportPlan) === JSON.stringify(evaluation.data.recommendations));

const studentDetail = await api('GET', `/manager/students/${(await api('GET', '/auth/me', { token: studentToken })).data.user.id}`, {
  token: managerToken,
});
check('经理端查看学员详情与画像', studentDetail.data.sessions.length >= 1 && Boolean(studentDetail.data.profile));

step('训练删除权限和可见性');
const inventory = projects.data.projects.find(item => item.code === 'INVENTORY-LEDGER');
const training = (await api('POST', '/sessions', { token: studentToken, body: { project_id: inventory.id, mode: 'training' } })).data.session;
const assessment = (await api('POST', '/sessions', { token: studentToken, body: { project_id: inventory.id, mode: 'assessment' } })).data.session;
const assessed = await api('DELETE', '/sessions/' + assessment.id, { token: studentToken });
check('考核无删除权限且记录仍存在', !assessment.can_delete && assessed.status === 403
  && (await api('GET', '/sessions/' + assessment.id, { token: studentToken })).status === 200);
const otherToken = await login('student02', 'Student@123');
const otherDelete = await api('DELETE', '/sessions/' + training.id, { token: otherToken });
const managerDelete = await api('DELETE', '/sessions/' + training.id, { token: managerToken });
check('他人及经理不能删除这条训练', otherDelete.status === 403 && managerDelete.status === 403);
const assigned = (await api('POST', '/manager/sessions', {
  token: managerToken, body: { project_id: project.id, student_id: outsider.id, mode: 'training' },
})).data.session;
check('学员不能删除经理分配的训练', !assigned.can_delete
  && (await api('DELETE', '/sessions/' + assigned.id, { token: otherToken })).status === 403);
const { createJob, updateJob } = await import('../src/services/jobs.mjs');
const busyJob = createJob({ type: 'PUBLIC_TEST', sessionId: training.id });
const busy = await api('DELETE', '/sessions/' + training.id, { token: studentToken });
check('异步任务存在时拒绝删除训练', busy.status === 409 && busy.code === 'SESSION_DELETE_BUSY');
updateJob(busyJob, { status: 'succeeded' });
await api('POST', `/sessions/${training.id}/start`, { token: studentToken, body: {} });
await idle('用于复验删除的训练启动');
const originalTickets = (await ticketsOf(training.id, studentToken)).length;
const removed = await api('DELETE', `/sessions/${training.id}`, { token: studentToken });
const [after, managerAfter, removedTicketList] = await Promise.all([
  api('GET', '/sessions', { token: studentToken }), api('GET', '/manager/sessions', { token: managerToken }),
  api('GET', `/manager/tickets?session_id=${training.id}`, { token: managerToken }),
]);
check('自建训练删除后双端列表、工单和详情同步隐藏', training.can_delete && originalTickets > 0 && removed.data?.deleted
  && !after.data.sessions.some(s => s.id === training.id) && !managerAfter.data.sessions.some(s => s.id === training.id)
  && removedTicketList.data?.tickets?.length === 0 && (await api('GET', `/sessions/${training.id}`, { token: studentToken })).status === 404);
const recreated = await api('POST', '/sessions', { token: studentToken, body: { project_id: inventory.id, mode: 'training' } });
check('已删除的训练可以重新创建而考核原记录保留', recreated.status === 201 && recreated.data.session.id !== training.id
  && after.data.sessions.some(s => s.id === assessment.id));

// 受信任测试资产保护（安全探针放在评价生成之后，避免污染学员评分证据）
const finalFiles = await api('GET', `/sessions/${sessionId}/files`, { token: studentToken });
const testFile = finalFiles.data.files.find((f) => f.path === 'tests/public/weatherStore.test.js');
const testEdit = await api('PUT', `/sessions/${sessionId}/files/${testFile.id}`, {
  token: studentToken,
  body: { content: '// 试图修改验收用例', base_version: testFile.version },
});
check('学员修改受信任测试文件被拒绝（403）', testEdit.status === 403, testEdit.status);

// 登出后令牌失效
const logout = await api('POST', '/auth/logout', { token: managerToken, body: {} });
check('退出登录成功', logout.status === 200 && logout.data.revoked === true);
const afterLogout = await api('GET', '/manager/dashboard', { token: managerToken });
check('退出后令牌立即失效（401）', afterLogout.status === 401, afterLogout.status);

// ---------------------------------------------------------------- 汇总
const summaryToken = await login('manager01', 'Manager@123');
// 受控失败调用：验证运行摘要能表达部分失败（B 要求 partial 断言）
{
  const { run: dbRun, get: dbGet } = await import('../src/db/index.mjs');
  const runId = 'run_partial_selfcheck';
  dbRun(
    `INSERT INTO agent_runs (id, session_id, agent, trigger_type, mode, status, steps, started_at)
     VALUES (?, ?, 'pm', 'SESSION_STARTED', 'rule', 'succeeded', 1, ?)`,
    runId,
    sessionId,
    new Date().toISOString(),
  );
  dbRun(
    `INSERT INTO tool_calls (id, run_id, session_id, agent, tool_name, args, ok, error, created_at)
     VALUES (?, ?, ?, 'pm', 'assign_ticket', '{}', 0, 'not a student', ?)`,
    'tc_partial_selfcheck',
    runId,
    sessionId,
    new Date().toISOString(),
  );
  const freshManager = await login('manager01', 'Manager@123');
  const res = await api('GET', '/agent-runs/' + runId, { token: freshManager });
  const runPayload = res.data ? res.data.run : null;
  check(
    'agent run 暴露部分失败（partial / tool_error_count）',
    runPayload?.partial === true && runPayload?.tool_error_count === 1,
    { partial: runPayload?.partial ?? null, errors: runPayload?.tool_error_count ?? null, status: res.status },
  );
}

const { execFileSync } = await import('node:child_process');
const isoDocker = detectDocker();
let isoImageId = '';
if (isoDocker.available) {
  try {
    isoImageId = execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', config.isolation.image], { encoding: 'utf8' }).trim();
  } catch {
    isoImageId = '';
  }
}
const summary = {
  isolation: {
    mode: config.isolation.mode,
    backend: config.isolation.mode === 'container' ? 'docker' : 'permission',
    image: config.isolation.image,
    image_id: isoImageId,
    docker_version: isoDocker.version ?? '',
    commit: (() => {
      try {
        return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: path.resolve(backendRoot, '..'), encoding: 'utf8' }).trim();
      } catch {
        return '';
      }
    })(),
  },
  started_at: new Date(startedAt).toISOString(),
  duration_ms: Date.now() - startedAt,
  base_url: base,
  session_id: sessionId,
  total: assertions.length,
  passed: assertions.filter((a) => a.ok).length,
  failed: failures.length,
  assertions,
  steps,
  tickets: (await ticketsOf(sessionId, studentToken)).map((t) => ({
    code: t.code,
    type: t.type,
    status: t.status,
    priority: t.priority,
  })),
  test_runs: (await api('GET', `/sessions/${sessionId}/test-runs`, { token: summaryToken })).data.runs.map((r) => ({
    suite: r.suite,
    kind: r.kind,
    status: r.status,
    total: r.total,
    passed: r.passed,
    failed: r.failed,
  })),
  events: (await api('GET', `/sessions/${sessionId}/events`, { token: summaryToken })).data.events.map((e) => e.type),
  evaluation: {
    total_score: evalData.total_score,
    coverage: evalData.coverage,
    dimensions: evalData.dimensions.map((d) => ({ name: d.name, score: d.score, evaluated: d.evaluated })),
  },
  agent_runs: runs.map((r) => ({ agent: r.agent, mode: r.mode, status: r.status, steps: r.steps })),
};

const evidenceDir = path.join(workspaceRoot, 'docs', 'evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, 'e2e-run.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');


process.stdout.write(`\n结果：${summary.passed}/${summary.total} 通过，失败 ${summary.failed}\n`);
if (failures.length) {
  process.stdout.write(`失败断言:\n${failures.map((f) => ` - ${f.name} ${JSON.stringify(f.detail)}`).join('\n')}\n`);
}
process.stdout.write(`证据: docs/evidence/e2e-run.json\n`);

server.close();
await new Promise((resolve) => setTimeout(resolve, 200));
closeDb();
process.exit(failures.length === 0 ? 0 : 1);
