// 冒烟自检：启动服务 → 健康检查 → 登录 → 项目列表 → 退出。
// 用途：部署/联调前的 10 秒快速验证。node tools/smoke.mjs
import { startServer } from '../src/server.mjs';
import { config } from '../src/config.mjs';
import { closeDb } from '../src/db/index.mjs';

const { server, port } = await startServer({ port: 0, dbPath: config.dbPath });
const base = `http://127.0.0.1:${port}${config.apiPrefix}`;
let failed = 0;

function check(name, ok, detail = '') {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}\n`);
  if (!ok) failed += 1;
}

try {
  const health = await fetch(`${base}/health`).then((r) => r.json());
  check('健康检查', health.data?.db_ready === true, JSON.stringify(health));

  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'student01', password: 'Student@123' }),
  }).then((r) => r.json());
  check('学员登录', Boolean(login.data?.access_token), JSON.stringify(login).slice(0, 200));

  const managerLogin = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'manager01', password: 'Manager@123' }),
  }).then((r) => r.json());
  check('经理登录', Boolean(managerLogin.data?.access_token));

  const token = login.data.access_token;
  const projects = await fetch(`${base}/projects`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
  check('项目列表', (projects.data?.projects?.length ?? 0) >= 1);

  const agents = await fetch(`${base}/meta/agents`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
  check('五类 Agent 目录', agents.data?.agents?.length === 5);
} catch (error) {
  check('冒烟执行', false, error.stack);
} finally {
  server.close();
  await new Promise((resolve) => setTimeout(resolve, 100));
  closeDb();
  process.exit(failed === 0 ? 0 : 1);
}
