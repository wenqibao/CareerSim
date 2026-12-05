// Agent 协作面：Agent 状态、运行轨迹、消息、导师求助、事件时间线、能力评价。
import { all, get, run } from '../db/index.mjs';
import { err } from '../core/errors.mjs';
import { requireUser } from '../core/auth.mjs';
import { config } from '../config.mjs';
import { newId, nowIso, safeJsonParse } from '../core/util.mjs';
import { emitEvent } from '../core/events.mjs';
import { requireSession, recordAction, listActions } from '../services/sessions.mjs';
import { agentList, getAgent } from '../agents/registry.mjs';
import { redactHidden, redactDeep } from '../core/redaction.mjs';
import { getAgentRun, mapAgentRun } from '../agents/runtime.mjs';
import { sharedToolCall } from '../agents/trace.mjs';
import { createJob } from '../services/jobs.mjs';
import { evaluateSession, buildReportSummary, latestReport, listReportsForStudent } from '../services/evaluation.mjs';
import { publicUser } from '../core/auth.mjs';

export const agenticRoutes = [
  {
    method: 'GET',
    path: '/sessions/:id/agents',
    summary: '五类 Agent 状态与最近运行',
    tags: ['Agent'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const runs = all(
        'SELECT * FROM agent_runs WHERE session_id = ? ORDER BY started_at DESC',
        session.id,
      );
      const latestByAgent = new Map();
      for (const runRow of runs) {
        if (!latestByAgent.has(runRow.agent)) latestByAgent.set(runRow.agent, runRow);
      }
      const agents = agentList().map((agent) => {
        const latest = latestByAgent.get(agent.key);
        return {
          ...agent,
          status: latest ? latest.status : 'idle',
          mode: latest ? latest.mode : config.llm.mode,
          last_run: latest
            ? {
                id: latest.id,
                trigger_type: latest.trigger_type,
                status: latest.status,
                steps: latest.steps,
                started_at: latest.started_at,
                finished_at: latest.finished_at,
              }
            : null,
          total_runs: runs.filter((r) => r.agent === agent.key).length,
        };
      });
      return ctx.ok({
        agents,
        model_mode: config.llm.mode,
        note:
          config.llm.mode === 'rule'
            ? '当前未配置模型，Agent 以规则模式运行（决策依据真实数据，界面与日志标注 mode=rule）'
            : '当前以真实模型运行',
      });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/agent-runs',
    summary: 'Agent 运行记录',
    tags: ['Agent'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const rows = all(
        'SELECT * FROM agent_runs WHERE session_id = ? ORDER BY started_at DESC LIMIT 100',
        session.id,
      );
      const runs = rows.map(mapAgentRun);
      return ctx.ok({ runs: user.role === 'student' ? redactDeep(runs.map(item => ({ ...item,
        input_summary: '', output_summary: item.mode === 'rule' ? item.output_summary : '',
        error: item.error ? '本轮运行未完成。' : null,
      })), session.id) : runs });
    },
  },
  {
    method: 'GET',
    path: '/agent-runs/:id',
    summary: '单次运行详情（含工具调用）',
    tags: ['Agent'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const runRow = getAgentRun(ctx.params.id);
      if (!runRow) throw err.notFound('运行不存在');
      const session = requireSession(runRow.session_id, user);
      if (user.role !== 'student') return ctx.ok({ run: runRow });
      const run = redactDeep({
        ...runRow,
        input_summary: '',
        output_summary: runRow.mode === 'rule' ? runRow.output_summary : '',
        error: runRow.error ? '本轮运行未完成，请由经理查看异常详情。' : null,
        tool_calls: runRow.tool_calls.map(sharedToolCall),
        messages: runRow.messages.filter(message => message.visibility === 'shared'),
      }, session.id);
      return ctx.ok({ run });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/messages',
    summary: '会话消息（学员仅见共享消息）',
    tags: ['Agent'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const rows = all(
        'SELECT * FROM agent_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT 300',
        session.id,
      );
      const messages = rows
        .filter((row) => user.role !== 'student' || row.visibility === 'shared')
        .map((row) => ({
          id: row.id,
          agent: row.agent,
          agent_name: getAgent(row.agent)?.name ?? row.agent,
          role: row.role,
          // 学生视角统一脱敏：隐藏用例名不得出现在共享消息中
          content: user.role === 'student' ? redactHidden(row.content, session.id) : row.content,
          meta: safeJsonParse(row.meta, {}),
          run_id: row.run_id,
          created_at: row.created_at,
        }));
      return ctx.ok({ messages });
    },
  },
  {
    method: 'POST',
    path: '/sessions/:id/mentor/messages',
    summary: '请求技术导师帮助（202 + job_id）',
    tags: ['Agent'],
    auth: true,
    body: { message: 'string', ticket_id: 'string', level: 'L1|L2|L3|L4' },
    status: 202,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      if (user.role !== 'student') throw err.forbidden('求助由学员发起');
      const question = String(ctx.requireBody('message')).trim();
      if (question.length < 4) throw err.invalid('请把问题描述清楚（至少 4 个字符）');
      if (question.length > 800) throw err.invalid('问题描述过长（最多 800 字符）');
      const level = /^L[1-4]$/.test(String(ctx.body.level ?? '')) ? ctx.body.level : 'L2';
      if (session.mode === 'assessment' && ['L3', 'L4'].includes(level)) {
        throw err.invalid('考核模式仅支持 L1 和 L2 指导。', 'MENTOR_LEVEL_UNAVAILABLE');
      }
      const ticketId = ctx.body.ticket_id ? String(ctx.body.ticket_id) : null;
      // 求助限流：10 分钟内最多 10 次，避免刷满 Agent 调用与消息表
      const recent = get(
        "SELECT COUNT(*) AS c FROM student_actions WHERE session_id = ? AND action = 'HELP_REQUESTED' AND created_at >= ?",
        session.id,
        new Date(Date.now() - 10 * 60_000).toISOString(),
      );
      if (Number(recent?.c ?? 0) >= 10) {
        throw err.conflict('求助过于频繁，请先按已有指导自查', 'HELP_THROTTLED');
      }
      const job = createJob({ type: 'MENTOR_HELP', sessionId: session.id, refType: 'session', refId: session.id });
      const messageId = newId('hq');
      run(
        `INSERT INTO agent_messages (id, session_id, agent, role, content, run_id, visibility, meta, created_at)
         VALUES (?, ?, 'student', 'student', ?, NULL, 'shared', ?, ?)`,
        messageId,
        session.id,
        question,
        JSON.stringify({ ticket_id: ticketId, level }),
        nowIso(),
      );
      recordAction(session.id, user.id, 'HELP_REQUESTED', 'message', messageId, { level, ticket_id: ticketId });
      const event = emitEvent({
        type: 'STUDENT_HELP_REQUESTED',
        sessionId: session.id,
        ticketId,
        payload: { question, level, ticket_id: ticketId, message_id: messageId },
        dedupeKey: `STUDENT_HELP_REQUESTED:${messageId}`,
        jobId: job,
      });
      return ctx.accepted({ event_id: event.id, job_id: job, status: 'queued', poll: `${config.apiPrefix}/jobs/${job}` });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/events',
    summary: '事件时间线',
    tags: ['Agent'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const rows = all(
        'SELECT * FROM business_events WHERE session_id = ? ORDER BY created_at ASC LIMIT 300',
        session.id,
      );
      const eventsPayload = {
        events: rows.map((row) => ({
          id: row.id,
          type: row.type,
          ticket_id: row.ticket_id,
          status: row.status,
          attempts: row.attempts,
          parent_event_id: row.parent_event_id,
          payload: safeJsonParse(row.payload, {}),
          error: row.error,
          created_at: row.created_at,
          processed_at: row.processed_at,
        })),
        actions: listActions(session.id, 200).map((a) => ({
          action: a.action,
          target_type: a.target_type,
          target_id: a.target_id,
          detail: safeJsonParse(a.detail, {}),
          created_at: a.created_at,
        })),
      };
      return ctx.ok(user.role === 'student' ? redactDeep(eventsPayload, session.id) : eventsPayload);
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/evaluation',
    summary: '评价与证据覆盖',
    tags: ['评价'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const evaluation = evaluateSession(session.id);
      const report = latestReport(session.id);
      const payload = {
        evaluation,
        report,
        summary_preview: report ? report.summary : buildReportSummary(evaluation),
        rules_version: evaluation.rules_version,
      };
      return ctx.ok(user.role === 'student' ? redactDeep(payload, session.id) : payload);
    },
  },
  {
    method: 'GET',
    path: '/students/me/profile',
    summary: '当前学员能力画像',
    tags: ['评价'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      if (user.role !== 'student') throw err.forbidden('该接口供学员使用');
      const profile = get(
        'SELECT * FROM skill_profiles WHERE student_id = ? ORDER BY updated_at DESC LIMIT 1',
        user.id,
      );
      return ctx.ok({
        student: publicUser(user),
        profile: profile
          ? {
              version: profile.version,
              scores: safeJsonParse(profile.scores, {}),
              coverage: safeJsonParse(profile.coverage, {}),
              updated_at: profile.updated_at,
            }
          : null,
        reports: listReportsForStudent(user.id),
      });
    },
  },
];
