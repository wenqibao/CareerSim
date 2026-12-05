// ISS-B-025 真实模型验证：模型模式下变更链必须由客户需求驱动。
// 前置：backend/.env 配置了 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL（OpenAI 兼容接口）。
// 运行： node tools/verify-iss-b-025-model.mjs
// 与规则模式回归的区别：PM 与客户 Agent 都走真实模型，验证模型自主决策下链路仍然正确。
import fs from 'node:fs';
import path from 'node:path';

process.env.DB_PATH = 'data/iss025-model.db';
process.env.DATA_DIR = 'data/iss025-model';
for (const suffix of ['', '-wal', '-shm']) {
  fs.rmSync(path.join(process.cwd(), 'data', `iss025-model.db${suffix}`), { force: true });
}

const { config, ensureDirs } = await import('../src/config.mjs');
const { openDb, get, closeDb } = await import('../src/db/index.mjs');
const { seedDatabase } = await import('../src/seed.mjs');
const { getProjectByCode } = await import('../src/services/projects.mjs');
const { createSession } = await import('../src/services/sessions.mjs');
const ticketService = await import('../src/services/tickets.mjs');
const { registerAllHandlers } = await import('../src/agents/handlers.mjs');
const { emitEvent, waitForIdle } = await import('../src/core/events.mjs');

if (!config.llm.apiKey) {
  process.stdout.write('BLOCKED  未配置 LLM_API_KEY，跳过真实模型验证\n');
  process.exit(0);
}

ensureDirs();
openDb(config.dbPath);
seedDatabase();
registerAllHandlers();

const project = getProjectByCode('WEATHER-CONSOLE');
const student = get("SELECT * FROM users WHERE username = 'student01'");
const session = createSession({ projectId: project.id, studentId: student.id });

const devTemplate = get('SELECT * FROM task_templates WHERE project_id = ? AND code = ?', project.id, 'DEV-001');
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

// 关键：不给任何预先存在的变更工单，让模型在 TICKET_ACCEPTED 时自行决定动作
emitEvent({
  type: 'TICKET_ACCEPTED',
  sessionId: session.id,
  ticketId: dev.id,
  payload: { ticket_id: dev.id, code: dev.code },
  dedupeKey: `TICKET_ACCEPTED:${dev.id}`,
});

const idle = await waitForIdle({ timeoutMs: 300_000 });

const changeEvent = get(
  "SELECT * FROM business_events WHERE session_id = ? AND type = 'REQUIREMENT_CHANGE_READY'",
  session.id,
);
const customerRun = get(
  "SELECT * FROM agent_runs WHERE session_id = ? AND agent = 'customer' ORDER BY started_at DESC LIMIT 1",
  session.id,
);
const pmRuns = get("SELECT COUNT(*) AS c FROM agent_runs WHERE session_id = ? AND agent = 'pm'", session.id);
const requirement = get('SELECT * FROM requirements WHERE session_id = ? ORDER BY created_at DESC LIMIT 1', session.id);
const changeTicket = ticketService.listTickets(session.id).find((t) => t.type === 'change');

const checks = [
  ['事件队列排空', idle === true],
  ['REQUIREMENT_CHANGE_READY 已登记', Boolean(changeEvent)],
  ['REQUIREMENT_CHANGE_READY 处理成功', changeEvent?.status === 'done'],
  ['客户 Agent 真实模型运行', customerRun?.mode === 'model'],
  ['客户 Agent 运行成功', customerRun?.status === 'succeeded'],
  ['客户需求已创建', Boolean(requirement)],
  ['变更工单已创建', Boolean(changeTicket)],
  ['变更工单已关联客户需求', Boolean(changeTicket?.requirement_id) && changeTicket.requirement_id === requirement?.id],
  ['项目经理至少运行两次（验收 + 需求变更）', Number(pmRuns?.c ?? 0) >= 2],
];

let failed = 0;
for (const [name, ok] of checks) {
  process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${name}\n`);
  if (!ok) failed += 1;
}
process.stdout.write(`model: ${config.llm.model}；pm_runs=${pmRuns?.c ?? 0}\n`);
process.stdout.write(`结果：${checks.length - failed}/${checks.length} 通过，失败 ${failed}\n`);
closeDb();
process.exit(failed === 0 ? 0 : 1);
