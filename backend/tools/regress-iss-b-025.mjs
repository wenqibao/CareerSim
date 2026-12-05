// ISS-B-025 回归：模型模式下项目经理抢先建变更工单时，客户 Agent 仍必须被触发。
// 运行： node tools/regress-iss-b-025.mjs
// 场景：直接构造“基线开发工单已通过 + 已存在一条未关联需求的变更工单”（模拟模型模式 PM 抢建），
//       再发出 TICKET_ACCEPTED，断言 REQUIREMENT_CHANGE_READY 仍被登记、客户 Agent 运行、
//       需求被创建、既有变更工单被补写 requirement_id。
import fs from 'node:fs';
import path from 'node:path';

process.env.LLM_BASE_URL = '';
process.env.LLM_API_KEY = '';
process.env.LLM_MODEL = '';
process.env.DB_PATH = 'data/iss025.db';
process.env.DATA_DIR = 'data/iss025';
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path.join(process.cwd(), 'data', `iss025.db${suffix}`), { force: true });
}

const { config, ensureDirs } = await import('../src/config.mjs');
const { openDb, all, get, closeDb } = await import('../src/db/index.mjs');
const { seedDatabase } = await import('../src/seed.mjs');
const { getProjectByCode } = await import('../src/services/projects.mjs');
const { createSession } = await import('../src/services/sessions.mjs');
const ticketService = await import('../src/services/tickets.mjs');
const { registerAllHandlers } = await import('../src/agents/handlers.mjs');
const { emitEvent, waitForIdle } = await import('../src/core/events.mjs');

ensureDirs();
openDb(config.dbPath);
seedDatabase();
registerAllHandlers();

const project = getProjectByCode('WEATHER-CONSOLE');
const student = get("SELECT * FROM users WHERE username = 'student01'");
const session = createSession({ projectId: project.id, studentId: student.id });

const devTemplate = get('SELECT * FROM task_templates WHERE project_id = ? AND code = ?', project.id, 'DEV-001');
const chgTemplate = get('SELECT * FROM task_templates WHERE project_id = ? AND code = ?', project.id, 'CHG-001');

// 基线开发工单：已通过验收
const dev = ticketService.createTicket({
  sessionId: session.id,
  createdBy: 'pm',
  code: devTemplate.code,
  title: devTemplate.title,
  type: devTemplate.type,
  priority: devTemplate.priority,
  description: devTemplate.description,
  acceptanceCriteria: [],
  acceptanceSuite: devTemplate.acceptance_suite,
  orderIndex: devTemplate.order_index,
  status: 'done',
  assigneeId: student.id,
});

// 模拟模型模式下的 PM：抢在客户之前创建变更工单，且没有关联任何需求
ticketService.createTicket({
  sessionId: session.id,
  createdBy: 'pm',
  code: chgTemplate.code,
  title: chgTemplate.title,
  type: chgTemplate.type,
  priority: chgTemplate.priority,
  description: chgTemplate.description,
  acceptanceCriteria: [],
  acceptanceSuite: chgTemplate.acceptance_suite,
  orderIndex: chgTemplate.order_index,
  status: 'pending',
  assigneeId: student.id,
});

emitEvent({
  type: 'TICKET_ACCEPTED',
  sessionId: session.id,
  ticketId: dev.id,
  payload: { ticket_id: dev.id, code: dev.code },
  dedupeKey: `TICKET_ACCEPTED:${dev.id}`,
});

const idle = await waitForIdle({ timeoutMs: 60_000 });

const changeEvent = get(
  "SELECT * FROM business_events WHERE session_id = ? AND type = 'REQUIREMENT_CHANGE_READY'",
  session.id,
);
const customerRun = get(
  "SELECT * FROM agent_runs WHERE session_id = ? AND agent = 'customer' ORDER BY started_at DESC LIMIT 1",
  session.id,
);
const requirement = get('SELECT * FROM requirements WHERE session_id = ? ORDER BY created_at DESC LIMIT 1', session.id);
const changeTicket = ticketService.listTickets(session.id).find((t) => t.type === 'change');

const checks = [
  ['事件队列排空', idle === true],
  ['REQUIREMENT_CHANGE_READY 已登记', Boolean(changeEvent)],
  ['REQUIREMENT_CHANGE_READY 处理成功', changeEvent?.status === 'done'],
  ['客户 Agent 已运行', Boolean(customerRun)],
  ['客户 Agent 运行成功', customerRun?.status === 'succeeded'],
  ['客户需求已创建', Boolean(requirement)],
  ['既有变更工单已补写需求关联', Boolean(changeTicket?.requirement_id)],
  ['变更工单需求与客户需求一致', changeTicket?.requirement_id === requirement?.id],
];

let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}\n`);
  if (!ok) failed += 1;
}
process.stdout.write(`结果：${checks.length - failed}/${checks.length} 通过，失败 ${failed}\n`);
closeDb();
process.exit(failed === 0 ? 0 : 1);

