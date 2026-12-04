// 真实模型验证（G21）：在独立库上依次触发五类 Agent，记录 mode=model、工具调用与业务状态变化。
// 用法： node tools/verify-model.mjs
// 输出： docs/evidence/model-verification.json / .txt（不含密钥）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const workspaceRoot = path.resolve(backendRoot, '..');

process.env.DB_PATH = 'data/model-verify.db';
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path.join(backendRoot, 'data', `model-verify.db${suffix}`), { force: true });
}

const { startServer } = await import('../src/server.mjs');
const { config } = await import('../src/config.mjs');
const { closeDb, all, get } = await import('../src/db/index.mjs');
const { waitForIdle } = await import('../src/core/events.mjs');
const { runAgent } = await import('../src/agents/runtime.mjs');
const { getSession } = await import('../src/services/sessions.mjs');

if (config.llm.mode !== 'model') {
  process.stderr.write('LLM 未配置，无法验证真实模型（config.llm.mode != model）\n');
  process.exit(2);
}

const { server, port } = await startServer({ port: 0, dbPath: config.dbPath });
const base = `http://127.0.0.1:${port}${config.apiPrefix}`;
const lines = [];
function log(t = '') {
  lines.push(t);
  process.stdout.write(`${t}\n`);
}

log('# 真实模型验证（G21）');
log(`generated_at: ${new Date().toISOString()}`);
log(`model_mode: ${config.llm.mode}`);
log(`base_url: ${config.llm.baseUrl}`);
log(`model: ${config.llm.model}`);
log(`node: ${process.version}`);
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

const login = await api('POST', '/auth/login', { body: { username: 'student01', password: 'Student@123' } });
const token = login.body?.data?.access_token;
const projects = await api('GET', '/projects', { token });
const projectId = projects.body.data.projects[0].id;
const created = await api('POST', '/sessions', { token, body: { project_id: projectId, mode: 'training' } });
const sessionId = created.body.data.session.id;
log(`session: ${sessionId}`);

const startedAt = Date.now();
await api('POST', `/sessions/${sessionId}/start`, { token });
await waitForIdle({ timeoutMs: 180000 });
log(`PM(SESSION_STARTED) 处理完成：${Date.now() - startedAt}ms`);

const tickets = await api('GET', `/sessions/${sessionId}/tickets`, { token });
const dev1 = tickets.body.data.tickets.find((t) => t.code === 'DEV-001');
log(`DEV-001: ${dev1?.id ?? 'NONE'} status=${dev1?.status} source_event_id=${dev1?.source_event_id ?? 'NULL'}`);

if (dev1) {
  await api('POST', `/tickets/${dev1.id}/claim`, { token, body: {} });
  const submit = await api('POST', `/sessions/${sessionId}/submissions`, {
    token,
    body: { ticket_id: dev1.id, summary: '真实模型验证：提交当前工作区，触发 QA 模型运行。' },
  });
  log(`submit: ${submit.status}`);
  if (submit.status === 202) {
    const jobId = submit.body.data.job_id;
    for (let i = 0; i < 600; i += 1) {
      const job = await api('GET', `/jobs/${jobId}`, { token });
      const st = job.body?.data?.job?.status;
      if (st === 'succeeded' || st === 'failed') break;
      await new Promise((r) => setTimeout(r, 200));
    }
    await waitForIdle({ timeoutMs: 180000 });
    log(`QA(CODE_SUBMITTED) 处理完成：${Date.now() - startedAt}ms`);
  }
}

const help = await api('POST', `/sessions/${sessionId}/mentor/messages`, {
  token,
  body: { message: '连续切换城市时结果不稳定，我该怎么定位？', level: 'L2', ticket_id: dev1?.id },
});
log(`mentor request: ${help.status}`);
if (help.status === 202) {
  const jobId = help.body.data.job_id;
  for (let i = 0; i < 600; i += 1) {
    const job = await api('GET', `/jobs/${jobId}`, { token });
    const st = job.body?.data?.job?.status;
    if (st === 'succeeded' || st === 'failed') break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await waitForIdle({ timeoutMs: 180000 });
  log(`Mentor(STUDENT_HELP_REQUESTED) 处理完成：${Date.now() - startedAt}ms`);
}

// 客户与评估：直接调用运行时（受控触发，不依赖前面流程是否走到变更/结项）
const session = getSession(sessionId);
log('');
log('## 受控直接触发（Customer / Evaluator）');
const customerRun = await runAgent({
  agentKey: 'customer',
  session,
  trigger: { type: 'REQUIREMENT_CHANGE_READY', payload: { reason: 'G21 verification' } },
  payload: { reason: 'G21 verification' },
});
log(`customer: status=${customerRun.status} steps=${customerRun.steps} mode=${customerRun.mode}`);
const evaluatorRun = await runAgent({
  agentKey: 'evaluator',
  session,
  trigger: { type: 'TRAINING_COMPLETED', payload: {} },
  payload: {},
});
log(`evaluator: status=${evaluatorRun.status} steps=${evaluatorRun.steps} mode=${evaluatorRun.mode}`);
await waitForIdle({ timeoutMs: 120000 });
log('后续事件处理完成');

// 汇总
const runs = all('SELECT * FROM agent_runs WHERE session_id = ? ORDER BY started_at ASC', sessionId);
const summary = runs.map((r) => {
  const calls = all('SELECT tool_name, ok, error FROM tool_calls WHERE run_id = ? ORDER BY created_at ASC', r.id);
  return {
    agent: r.agent,
    trigger_type: r.trigger_type,
    mode: r.mode,
    status: r.status,
    steps: r.steps,
    error: r.error,
    tool_calls: calls.map((c) => ({ name: c.tool_name, ok: Boolean(c.ok), error: c.error })),
    tool_count: calls.length,
    started_at: r.started_at,
    finished_at: r.finished_at,
  };
});

const byAgent = {};
for (const r of summary) {
  if (!byAgent[r.agent]) byAgent[r.agent] = [];
  byAgent[r.agent].push(r);
}

const evidence = {
  generated_at: new Date().toISOString(),
  model_mode: config.llm.mode,
  base_url: config.llm.baseUrl,
  model: config.llm.model,
  node: process.version,
  session_id: sessionId,
  agents: Object.fromEntries(
    Object.entries(byAgent).map(([agent, list]) => [
      agent,
      {
        runs: list.length,
        any_model_mode: list.some((r) => r.mode === 'model'),
        max_tools: Math.max(...list.map((r) => r.tool_count)),
        statuses: list.map((r) => r.status),
        details: list,
      },
    ]),
  ),
  tickets: all('SELECT code, status, source_event_id FROM tickets WHERE session_id = ?', sessionId),
  checks: {},
};

evidence.checks = {
  all_five_agents_ran: ['customer', 'pm', 'mentor', 'qa', 'evaluator'].every((a) => Boolean(byAgent[a])),
  all_mode_model: summary.every((r) => r.mode === 'model'),
  every_agent_has_tool_call: ['customer', 'pm', 'mentor', 'qa', 'evaluator'].every((a) =>
    (byAgent[a] ?? []).some((r) => r.tool_count > 0),
  ),
  no_failed_run: summary.every((r) => r.status !== 'failed'),
  ticket_created: evidence.tickets.some((t) => t.code === 'DEV-001'),
};

log('');
log('## 汇总');
for (const [agent, list] of Object.entries(byAgent)) {
  log(`${agent}: runs=${list.length} mode=${[...new Set(list.map((r) => r.mode))].join('/')} tools=${list.map((r) => r.tool_count).join('/')} status=${list.map((r) => r.status).join('/')}`);
}
log('');
for (const [k, v] of Object.entries(evidence.checks)) log(`CHECK ${k}: ${v}`);

const evidenceDir = path.join(workspaceRoot, 'docs', 'evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, 'model-verification.json'), `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
fs.writeFileSync(path.join(evidenceDir, 'model-verification.txt'), `${lines.join('\n')}\n`, 'utf8');
process.stdout.write(`written: docs/evidence/model-verification.json\n`);

server.close();
await new Promise((r) => setTimeout(r, 200));
closeDb();
process.exit(Object.values(evidence.checks).every(Boolean) ? 0 : 1);
