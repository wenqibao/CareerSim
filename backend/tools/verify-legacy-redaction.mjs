// 旧库回归：用修复前代码生成的真实 legacy DB，验证学生出口不再泄露隐藏断言
// 用法： node tools/verify-legacy-redaction.mjs <legacy.db 绝对路径>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(here, '..', '..');
const dbPath = process.argv[2];
if (!dbPath) {
  process.stderr.write('用法: node tools/verify-legacy-redaction.mjs <legacy.db>\n');
  process.exit(2);
}
process.env.DB_PATH = dbPath;
process.env.LLM_BASE_URL = '';
process.env.LLM_API_KEY = '';
process.env.LLM_MODEL = '';

const { startServer } = await import('../src/server.mjs');
const { config } = await import('../src/config.mjs');
const { closeDb, all } = await import('../src/db/index.mjs');

const { server, port } = await startServer({ port: 0, dbPath });
const base = `http://127.0.0.1:${port}${config.apiPrefix}`;
const lines = [];
const log = (t = '') => {
  lines.push(t);
  process.stdout.write(`${t}\n`);
};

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
  return { status: res.status, data: json?.data ?? null };
}

const login = await api('POST', '/auth/login', { body: { username: 'student01', password: 'Student@123' } });
const token = login.data?.access_token;
if (!token) {
  process.stderr.write('登录失败\n');
  process.exit(2);
}

const sessionIds = all('SELECT DISTINCT r.session_id AS id FROM test_results tr JOIN test_runs r ON r.id = tr.run_id').map((r) => r.id);
const hiddenNames = all(
  `SELECT DISTINCT tr.case_name AS name FROM test_results tr WHERE tr.hidden = 1 AND tr.case_name IS NOT NULL`,
).map((r) => r.name);
const hiddenMsgs = all(
  `SELECT DISTINCT tr.message AS m FROM test_results tr WHERE tr.hidden = 1 AND tr.status = 'fail' AND tr.message IS NOT NULL`,
).map((r) => r.m).filter((m) => m && m.length > 20);

log('# 旧库学生出口脱敏验证');
log(`db: ${dbPath}`);
log(`sessions: ${sessionIds.length}, hidden_names: ${hiddenNames.length}, hidden_failed_messages: ${hiddenMsgs.length}`);
log('');

let nameHits = 0;
let msgHits = 0;
let checkedRuns = 0;

for (const sessionId of sessionIds) {
  const bodies = [];
  for (const ep of [`/sessions/${sessionId}/tickets`, `/sessions/${sessionId}/messages`, `/sessions/${sessionId}/agent-runs`, `/sessions/${sessionId}/events`, `/sessions/${sessionId}/test-runs`]) {
    const r = await api('GET', ep, { token });
    bodies.push(JSON.stringify(r));
  }
  const runs = await api('GET', `/sessions/${sessionId}/agent-runs`, { token });
  for (const run of runs.data?.runs ?? []) {
    const d = await api('GET', `/agent-runs/${run.id}`, { token });
    bodies.push(JSON.stringify(d));
    checkedRuns += 1;
  }
  const text = bodies.join('\n');
  nameHits += hiddenNames.filter((n) => n && text.includes(n)).length;
  msgHits += hiddenMsgs.filter((m) => text.includes(m) || text.includes(m.slice(0, 60))).length;
}

log(`runs_checked: ${checkedRuns}`);
log(`name_hits: ${nameHits}`);
log(`message_hits: ${msgHits}`);
log(`RESULT: ${nameHits === 0 && msgHits === 0 ? 'PASS' : 'FAIL'}`);

const outDir = path.join(workspaceRoot, 'docs', 'evidence');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, 'legacy-redaction.json'),
  `${JSON.stringify({ db: dbPath, sessions: sessionIds.length, hidden_names: hiddenNames.length, hidden_failed_messages: hiddenMsgs.length, runs_checked: checkedRuns, name_hits: nameHits, message_hits: msgHits, result: nameHits === 0 && msgHits === 0 ? 'PASS' : 'FAIL', generated_at: new Date().toISOString() }, null, 2)}\n`,
  'utf8',
);
fs.writeFileSync(path.join(outDir, 'legacy-redaction.txt'), `${lines.join('\n')}\n`, 'utf8');

server.close();
await new Promise((r) => setTimeout(r, 200));
closeDb();
process.exit(nameHits === 0 && msgHits === 0 ? 0 : 1);
