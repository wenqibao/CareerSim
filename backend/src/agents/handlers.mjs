// 事件 → Agent 的绑定（计划书 6.2 事件合同）。
// 关键约束：Agent 动作必须由事件触发，不依赖学员逐个点击或模拟对话。
import { registerHandler, emitEvent } from '../core/events.mjs';
import { get, run } from '../db/index.mjs';
import { newId, nowIso, toJson } from '../core/util.mjs';
import { runAgent } from './runtime.mjs';
import { getSession, completeSession } from '../services/sessions.mjs';
import { listTickets } from '../services/tickets.mjs';
import { getTemplates } from '../services/projects.mjs';

// 结项判定：模板中每个开发/变更工单都必须已创建并通过验收，避免“未来工单尚未创建”时误判完成
function isTrainingComplete(session, tickets) {
  const required = tickets.filter((t) => t.type !== 'delivery');
  if (required.length === 0) return false;
  if (!required.every((t) => t.status === 'done' || t.status === 'archived')) return false;
  const templates = getTemplates(session.project_id).filter((t) => t.type !== 'delivery');
  if (templates.length === 0) return false;
  return templates.every((tpl) => {
    const ticket = tickets.find((t) => t.code === tpl.code);
    return ticket && (ticket.status === 'done' || ticket.status === 'archived');
  });
}

function requireSessionById(sessionId) {
  const session = getSession(sessionId);
  if (!session) throw new Error(`会话不存在: ${sessionId}`);
  return session;
}

async function triggerAgent(agentKey, event, payload) {
  const run = await runAgent({
    agentKey,
    session: requireSessionById(event.session_id),
    trigger: { type: event.type, eventId: event.id, payload },
    payload,
  });
  if (run && run.status !== 'succeeded') {
    // 失败必须显式暴露：事件进入重试/失败，任务标记失败，不得静默视为成功
    throw new Error(`Agent ${agentKey} 运行${run.status}：${run.error ?? '未知原因'}`);
  }
  return run;
}

export function registerAllHandlers() {
  registerHandler('SESSION_STARTED', async ({ event, payload }) => {
    await triggerAgent('pm', event, payload);
  });

  registerHandler('TICKET_ASSIGNED', async ({ event, payload }) => {
    const ticket = payload.ticket_id ? get('SELECT * FROM tickets WHERE id = ?', payload.ticket_id) : null;
    if (!ticket) return;
    run(
      `INSERT INTO agent_messages (id, session_id, agent, role, content, run_id, visibility, meta, created_at)
       VALUES (?, ?, 'pm', 'system', ?, NULL, 'shared', ?, ?)`,
      newId('msg'),
      event.session_id,
      `【工单派发】${ticket.code} ${ticket.title}（优先级 ${ticket.priority}）。请在工单详情领取后开始处理。`,
      toJson({ kind: 'notification', ticket_id: ticket.id, event_id: event.id }),
      nowIso(),
    );
  });

  registerHandler('STUDENT_HELP_REQUESTED', async ({ event, payload }) => {
    await triggerAgent('mentor', event, payload);
  });

  registerHandler('CODE_SUBMITTED', async ({ event, payload }) => {
    const session = requireSessionById(event.session_id);
    const ticket = get('SELECT * FROM tickets WHERE id = ?', payload.ticket_id);
    if (ticket && ticket.status === 'in_review') {
      run("UPDATE tickets SET status = 'accepting', updated_at = ? WHERE id = ?", nowIso(), ticket.id);
    }
    const qaRun = await runAgent({
      agentKey: 'qa',
      session,
      trigger: { type: event.type, eventId: event.id, payload },
      payload,
    });
    if (qaRun && qaRun.status !== 'succeeded') {
      throw new Error(`QA 运行${qaRun.status}：${qaRun.error ?? '未知原因'}`);
    }

    const runRow = get(
      'SELECT * FROM test_runs WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1',
      payload.submission_id,
    );
    if (!runRow) return;
    // 让 202 任务的结果可被前端直接消费（与合同"job.result 含资源 ID"一致）
    if (event.job_id) {
      run(
        "UPDATE jobs SET result = ?, updated_at = ? WHERE id = ? AND status = 'running'",
        toJson({
          submission_id: payload.submission_id,
          run_id: runRow.id,
          status: runRow.status,
          total: runRow.total,
          passed: runRow.passed,
          failed: runRow.failed,
        }),
        nowIso(),
        event.job_id,
      );
    }
    if (runRow.status === 'failed') {
      run("UPDATE code_submissions SET status = 'rejected' WHERE id = ? AND session_id = ? AND status IN ('submitted', 'accepting')",
        payload.submission_id, session.id);
      emitEvent({
        type: 'TEST_FAILED',
        sessionId: event.session_id,
        ticketId: payload.ticket_id,
        payload: {
          run_id: runRow.id,
          submission_id: payload.submission_id,
          ticket_id: payload.ticket_id,
          failed: runRow.failed,
          total: runRow.total,
        },
        dedupeKey: `TEST_FAILED:${runRow.id}`,
        parentEventId: event.id,
      });
    }
  });

  registerHandler('TEST_FAILED', async ({ event, payload }) => {
    await triggerAgent('qa', event, payload);
  });

  registerHandler('BUG_CREATED', async ({ event, payload }) => {
    await triggerAgent('pm', event, payload);
  });

  registerHandler('TICKET_ACCEPTED', async ({ event, payload }) => {
    await triggerAgent('pm', event, payload);

    const tickets = listTickets(event.session_id);
    const hasChange = tickets.some((t) => t.type === 'change');
    const devDone = tickets.filter((t) => t.type === 'development' && t.status === 'done');

    // 达到变更条件：基线开发工单通过后，客户方可发布范围内的新需求
    if (!hasChange && devDone.length > 0) {
      emitEvent({
        type: 'REQUIREMENT_CHANGE_READY',
        sessionId: event.session_id,
        payload: { trigger_ticket: payload.code ?? null, reason: '基线能力已通过验收' },
        dedupeKey: `REQUIREMENT_CHANGE_READY:${event.session_id}`,
        parentEventId: event.id,
      });
    }

    // 结项条件：所有模板工单均已创建并验收通过（含变更），缺一不可
    const session = requireSessionById(event.session_id);
    if (isTrainingComplete(session, listTickets(event.session_id))) {
      emitEvent({
        type: 'TRAINING_COMPLETED',
        sessionId: event.session_id,
        payload: { session_id: event.session_id },
        dedupeKey: `TRAINING_COMPLETED:${event.session_id}`,
        parentEventId: event.id,
      });
    }
  });

  registerHandler('REQUIREMENT_CHANGE_READY', async ({ event, payload }) => {
    await triggerAgent('customer', event, payload);
  });

  registerHandler('REQUIREMENT_CHANGED', async ({ event, payload }) => {
    await triggerAgent('pm', event, payload);
  });

  registerHandler('TRAINING_COMPLETED', async ({ event }) => {
    await runAgent({
      agentKey: 'evaluator',
      session: requireSessionById(event.session_id),
      trigger: { type: event.type, eventId: event.id, payload: {} },
      payload: {},
    });
    completeSession(event.session_id);
  });

  registerHandler('PROFILE_UPDATED', async ({ event, payload }) => {
    await triggerAgent('pm', event, payload);
  });
}
