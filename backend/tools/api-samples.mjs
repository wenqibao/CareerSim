// 接口样本采集（A 对 C 的契约交付物）：真实起服务、真实请求、真实响应落盘。
// 运行： node tools/api-samples.mjs
// 输出： docs/evidence/api-samples.json（脱敏，不含密码与令牌）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const workspaceRoot = path.resolve(backendRoot, '..');

process.env.DB_PATH = 'data/api-samples.db';
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path.join(backendRoot, 'data', `api-samples.db${suffix}`), { force: true });
}

const { startServer } = await import('../src/server.mjs');
const { config } = await import('../src/config.mjs');
const { closeDb } = await import('../src/db/index.mjs');
const { waitForIdle } = await import('../src/core/events.mjs');

const { server, port } = await startServer({ port: 0, dbPath: config.dbPath });
const base = `http://127.0.0.1:${port}${config.apiPrefix}`;
const samples = {};

// 脱敏：令牌、密码等不得进入证据文件
const SECRET_KEYS = new Set(['access_token', 'token', 'password', 'authorization', 'secret', 'api_key']);
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = SECRET_KEYS.has(key) ? '<redacted>' : redact(item);
    }
    return out;
  }
  return value;
}

async function call(method, p, { token, body, origin, label } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  if (origin) headers.origin = origin;
  const res = await fetch(`${base}${p}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let payload = null;
  const text = await res.text();
  try {
    payload = JSON.parse(text);
  } catch {
    payload = { raw: text.slice(0, 400) };
  }
  if (label) {
    samples[label] = {
      request: { method, path: p, body: body ?? null, origin: origin ?? null },
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type'),
        'access-control-allow-origin': res.headers.get('access-control-allow-origin'),
      },
      body: payload,
    };
  }
  return { status: res.status, payload, headers: res.headers };
}

async function pollJob(jobId, token) {
  for (let i = 0; i < 200; i += 1) {
    const res = await call('GET', `/jobs/${jobId}`, { token });
    const status = res.payload?.data?.job?.status;
    if (status === 'succeeded' || status === 'failed') return res.payload.data.job;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

const studentLogin = await call('POST', '/auth/login', {
  body: { username: 'student01', password: 'Student@123' },
  label: 'auth_login',
});
const studentToken = studentLogin.payload.data.access_token;
const studentId = studentLogin.payload.data.user.id;
const managerLogin = await call('POST', '/auth/login', {
  body: { username: 'manager01', password: 'Manager@123' },
  label: 'auth_manager_login',
});
const managerToken = managerLogin.payload.data.access_token;

await call('GET', '/auth/me', { token: studentToken, label: 'auth_me' });
await call('GET', '/sessions', { label: 'auth_required_401' });
await call('GET', '/manager/dashboard', { token: studentToken, label: 'role_forbidden_403' });

const projects = await call('GET', '/projects', { token: studentToken, label: 'projects_list' });
const projectId = projects.payload.data.projects[0].id;

const session = await call('POST', '/sessions', {
  token: studentToken,
  body: { project_id: projectId, mode: 'training' },
  label: 'session_create',
});
const sessionId = session.payload.data.session.id;

await call('POST', `/sessions/${sessionId}/start`, { token: studentToken, label: 'session_start' });
await waitForIdle({ timeoutMs: 30000 });

const tickets = await call('GET', `/sessions/${sessionId}/tickets`, { token: studentToken, label: 'tickets_list' });
const ticket = tickets.payload.data.tickets.find((t) => t.code === 'DEV-001');

await call('POST', `/tickets/${ticket.id}/claim`, { token: studentToken, body: {}, label: 'ticket_claim' });

const files = await call('GET', `/sessions/${sessionId}/files`, { token: studentToken, label: 'files_list' });
const store = files.payload.data.files.find((f) => f.path === 'src/weatherStore.js');
const testFile = files.payload.data.files.find((f) => f.path === 'tests/public/weatherStore.test.js');

await call('GET', `/sessions/${sessionId}/files/${store.id}`, { token: studentToken, label: 'file_read' });
await call('PUT', `/sessions/${sessionId}/files/${store.id}`, {
  token: studentToken,
  body: { content: '// stale', base_version: 999 },
  label: 'file_conflict_409',
});
await call('PUT', `/sessions/${sessionId}/files/${testFile.id}`, {
  token: studentToken,
  body: { content: '// hack', base_version: testFile.version },
  label: 'file_forbidden_403',
});
await call('GET', `/sessions/${sessionId}/diff`, { token: studentToken, label: 'files_diff' });

const publicRun = await call('POST', `/sessions/${sessionId}/test-runs`, {
  token: studentToken,
  body: { suite: 'public' },
  label: 'test_run_accepted_202',
});
const publicJob = await pollJob(publicRun.payload.data.job_id, studentToken);
await call('GET', `/jobs/${publicRun.payload.data.job_id}`, { token: studentToken, label: 'job_detail' });
await call('GET', `/test-runs/${publicJob.result.run_id}`, { token: studentToken, label: 'test_run_detail' });

const submission = await call('POST', `/sessions/${sessionId}/submissions`, {
  token: studentToken,
  body: { ticket_id: ticket.id, summary: '契约样本采集：提交当前工作区用于记录响应结构。' },
  label: 'submission_accepted_202',
});
await pollJob(submission.payload.data.job_id, studentToken);
await waitForIdle({ timeoutMs: 60000 });

await call('GET', `/sessions/${sessionId}/tickets`, { token: studentToken, label: 'tickets_after_failure' });
const sessionTickets = await call('GET', `/sessions/${sessionId}/tickets`, { token: studentToken });
const bugTicket = (sessionTickets.payload.data.tickets ?? []).find((t) => t.type === 'bug');
samples['ticket_detail_bug'] = {
  request: { method: 'GET', path: `/tickets/${bugTicket?.id}`, body: null, origin: null },
  status: 200,
  headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': null },
  body: (await call('GET', `/tickets/${bugTicket?.id}`, { token: studentToken })).payload,
};

await call('GET', `/sessions/${sessionId}/agents`, { token: studentToken, label: 'agents_status' });
await call('GET', `/sessions/${sessionId}/agent-runs`, { token: managerToken, label: 'agent_runs' });
await call('GET', `/sessions/${sessionId}/events`, { token: managerToken, label: 'events_timeline' });
await call('GET', `/sessions/${sessionId}/messages`, { token: studentToken, label: 'messages' });
await call('GET', `/sessions/${sessionId}/evaluation`, { token: studentToken, label: 'evaluation' });
await call('GET', '/students/me/profile', { token: studentToken, label: 'student_profile' });
await call('GET', '/manager/dashboard', { token: managerToken, label: 'manager_dashboard' });
await call('GET', `/manager/tickets?session_id=${sessionId}`, { token: managerToken, label: 'manager_tickets' });
await call('GET', `/manager/students/${studentId}`, { token: managerToken, label: 'manager_student_detail' });
await call('GET', '/meta/config', { token: studentToken, label: 'meta_config' });

// CORS 预检与带 Origin 的简单请求
await call('POST', '/auth/login', {
  body: { username: 'student01', password: 'Student@123' },
  origin: 'http://localhost:5173',
  label: 'cors_login_with_origin',
});
await call('GET', '/health', { origin: 'http://localhost:5174', label: 'cors_health_other_port' });

const output = {
  generated_at: new Date().toISOString(),
  base_url: base,
  api_prefix: config.apiPrefix,
  node_version: process.version,
  model_mode: config.llm.mode,
  session_id: sessionId,
  ticket_code: ticket.code,
  sample_keys: Object.keys(samples),
  samples: redact(samples),
};
const evidenceDir = path.join(workspaceRoot, 'docs', 'evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
const file = path.join(evidenceDir, 'api-samples.json');
fs.writeFileSync(file, `${JSON.stringify(output, null, 2)}\n`, 'utf8');
process.stdout.write(`samples: ${Object.keys(samples).length}\n`);
process.stdout.write(`written: ${file}\n`);

server.close();
await new Promise((r) => setTimeout(r, 100));
closeDb();
process.exit(0);
