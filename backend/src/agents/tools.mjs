// Agent 工具集：全部是真实业务动作（读写数据库、执行测试、读取授权文件、发消息）。
// 每个工具声明参数结构与描述，既可被模型 function calling 调用，也可被规则决策器调用。
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.mjs';
import { all, get, run } from '../db/index.mjs';
import { newId, nowIso, safeJsonParse, toJson, truncate } from '../core/util.mjs';
import { redactHidden, redactDeep } from '../core/redaction.mjs';
import { err } from '../core/errors.mjs';
import { emitEvent } from '../core/events.mjs';
import * as fileService from '../services/files.mjs';
import * as ticketService from '../services/tickets.mjs';
import * as submissionService from '../services/submissions.mjs';
import * as sessionService from '../services/sessions.mjs';
import * as projectService from '../services/projects.mjs';
import * as evaluationService from '../services/evaluation.mjs';
import { runTests, getTestRun, listTestRunsForSession, SUITES } from '../testing/executor.mjs';

const MAX_FILE_CHARS = 8000;

export function agentSay(ctx, content, meta = {}, visibility = 'shared') {
  const id = newId('msg');
  const safeContent = visibility === 'shared' ? redactHidden(content, ctx.session?.id) : content;
  run(
    `INSERT INTO agent_messages (id, session_id, agent, role, content, run_id, visibility, meta, created_at)
     VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?)`,
    id,
    ctx.session.id,
    ctx.agent,
    String(safeContent).slice(0, 4000),
    ctx.runId ?? null,
    visibility,
    toJson({ ...meta, agent_mode: ctx.mode ?? 'rule' }),
    nowIso(),
  );
  return { message_id: id };
}

function requireTicket(ctx, ticketId) {
  let ticket = ticketService.getTicket(ticketId);
  if (!ticket) {
    // 允许用工单编号（如 DEV-001）引用：模型常拿编号当 ID，按会话内编号解析
    const byCode = ticketService.listTickets(ctx.session.id).filter((t) => t.code === ticketId);
    ticket = byCode[0] ?? null;
  }
  if (!ticket) throw err.notFound(`工单不存在: ${ticketId}`);
  if (ticket.session_id !== ctx.session.id) throw err.forbidden('工单不属于当前会话');
  return ticket;
}

// 解析被指派人：支持用户 ID 或用户名，必须是 active 学员，避免外键错误与乱指派
function resolveStudentId(value) {
  if (!value) return null;
  const user = get("SELECT * FROM users WHERE (id = ? OR username = ?) AND role = 'student'", String(value), String(value));
  if (!user) throw err.invalid(`被指派人不是有效学员: ${value}`, 'VALIDATION_FAILED', { value });
  if (user.status !== 'active') throw err.invalid(`学员已停用: ${value}`, 'VALIDATION_FAILED');
  return user.id;
}

function ok(data) {
  return data ?? { ok: true };
}

export const TOOLS = {
  // ------------------------------------------------------------------ 公共读
  get_project_state: {
    description: '读取当前实训会话的项目状态、工单列表与进度',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const tickets = ticketService.listTickets(ctx.session.id);
      return ok({
        session: {
          id: ctx.session.id,
          status: ctx.session.status,
          phase: ctx.session.phase,
          mode: ctx.session.mode,
          started_at: ctx.session.started_at,
        },
        progress: sessionService.sessionProgress(ctx.session.id),
        tickets: tickets.map((t) => ({
          id: t.id,
          code: t.code,
          title: t.title,
          type: t.type,
          status: t.status,
          priority: t.priority,
          acceptance_suite: t.acceptance_suite,
          assignee_id: t.assignee_id,
        })),
      });
    },
  },

  get_available_requirements: {
    description: '读取项目可提出的需求清单（模板范围内）与当前已激活需求',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const templates = projectService.getTemplates(ctx.session.project_id);
      const requirements = all('SELECT * FROM requirements WHERE session_id = ? ORDER BY created_at ASC', ctx.session.id);
      return ok({
        templates: templates
          .filter((t) => t.type === 'change')
          .map((t) => ({ code: t.code, title: t.title, acceptance: t.acceptance_criteria })),
        active_requirements: requirements.map((r) => ({
          id: r.id,
          code: r.code,
          title: r.title,
          status: r.status,
          acceptance_criteria: safeJsonParse(r.acceptance_criteria, []),
        })),
      });
    },
  },

  get_student_profile: {
    description: '读取当前学员的能力画像（可能为空）',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const row = evaluationService.latestProfileForStudent(ctx.session.student_id);
      return ok({ profile: row ? { version: row.version, scores: safeJsonParse(row.scores, {}) } : null });
    },
  },

  get_task_catalog: {
    description: '读取项目任务模板目录与已创建工单，用于决定下一个可交付工单',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const templates = projectService.getTemplates(ctx.session.project_id);
      const tickets = ticketService.listTickets(ctx.session.id);
      return ok({
        templates: templates.map((t) => ({
          code: t.code,
          title: t.title,
          type: t.type,
          priority: t.priority,
          acceptance_suite: t.acceptance_suite,
          acceptance_criteria: t.acceptance_criteria,
        })),
        existing_ticket_codes: tickets.map((t) => t.code),
        open_tickets: tickets
          .filter((t) => !['done', 'archived'].includes(t.status))
          .map((t) => ({ code: t.code, status: t.status, type: t.type })),
      });
    },
  },

  read_project_file: {
    description: '读取当前会话授权范围内的项目文件内容',
    parameters: {
      type: 'object',
      properties: { path: { type: 'string', description: '当前工作区的相对路径' } },
      required: ['path'],
    },
    async run(ctx, args) {
      const filePath = String(args.path ?? '');
      const file = fileService.readFileByPath(ctx.session.id, filePath);
      return ok({
        path: file.path,
        version: file.version,
        changed: file.changed,
        content: truncate(file.content, MAX_FILE_CHARS),
      });
    },
  },

  get_code_diff: {
    description: '读取工作区相对初始版本的代码差异',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const diff = fileService.diffWorkspace(ctx.session.id);
      return ok({
        workspace_version: diff.workspace_version,
        files: diff.files.map((f) => ({
          path: f.path,
          added: f.added,
          removed: f.removed,
          patch: truncate(f.patch, 3000),
        })),
        changed_files: diff.files.length,
          source_files: fileService.listFiles(ctx.session.id)
            .filter((file) => file.path.startsWith('src/') && file.path.endsWith('.js'))
            .map((file) => file.path),
      });
    },
  },

  get_test_summary: {
    description: '读取最近测试运行摘要（可按提交或运行 ID 定位）',
    parameters: {
      type: 'object',
      properties: {
        run_id: { type: 'string' },
        submission_id: { type: 'string' },
      },
    },
    async run(ctx, args) {
      let runRow = null;
      if (args.run_id) runRow = getTestRun(args.run_id);
      else if (args.submission_id) {
        runRow = getTestRun(
          get('SELECT id FROM test_runs WHERE submission_id = ? ORDER BY created_at DESC LIMIT 1', args.submission_id)
            ?.id ?? '',
        );
      } else {
        const row = get(
          'SELECT id FROM test_runs WHERE session_id = ? ORDER BY created_at DESC LIMIT 1',
          ctx.session.id,
        );
        runRow = row ? getTestRun(row.id) : null;
      }
      if (!runRow || runRow.session_id !== ctx.session.id) return ok({ run: null });
      return ok({
        run: {
          id: runRow.id,
          suite: runRow.suite,
          kind: runRow.kind,
          status: runRow.status,
          total: runRow.total,
          passed: runRow.passed,
          failed: runRow.failed,
          finished_at: runRow.finished_at,
        },
        // 隐藏用例：原名与断言正文都不外泄；只保留状态与归类信息
        results: runRow.results.map((r) => ({
          name: redactHidden(r.case_name, ctx.session.id),
          status: r.status,
          message: r.hidden ? '隐藏用例未通过（断言与期望仅 QA 与经理可见）' : redactHidden(truncate(r.message, 400), ctx.session.id),
        })),
      });
    },
  },

  get_student_actions: {
    description: '读取当前会话的学员行为记录（领取、保存、提交、求助等）',
    parameters: { type: 'object', properties: { limit: { type: 'number' } } },
    async run(ctx, args) {
      const rows = sessionService.listActions(ctx.session.id, Number(args.limit) || 30);
      return ok({
        actions: rows.map((a) => ({
          action: a.action,
          target_type: a.target_type,
          target_id: a.target_id,
          detail: safeJsonParse(a.detail, {}),
          at: a.created_at,
        })),
      });
    },
  },

  search_knowledge: {
    description: '在项目知识库中检索技术资料（竞态、错误处理、自测方法）',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
    async run(ctx, args) {
      const query = String(args.query ?? '').trim();
      const project = projectService.requireProject(ctx.session.project_id);
      const knowledgeDir = path.join(config.scenarioRoot, project.scenario_key, 'knowledge');
      if (!fs.existsSync(knowledgeDir)) return ok({ matches: [] });
      const tokens = query
        .split(/[\s,，。、]+/)
        .filter((t) => t.length >= 2)
        .slice(0, 6);
      const scored = [];
      for (const name of fs.readdirSync(knowledgeDir)) {
        if (!name.endsWith('.md')) continue;
        const content = fs.readFileSync(path.join(knowledgeDir, name), 'utf8');
        let score = 0;
        for (const token of tokens) {
          if (content.includes(token)) score += 1;
        }
        if (score > 0) {
          const idx = content.indexOf(tokens[0]);
          const start = Math.max(0, idx - 120);
          scored.push({ file: name, score, snippet: truncate(content.slice(start, start + 700), 700) });
        }
      }
      scored.sort((a, b) => b.score - a.score);
      return ok({ query, matches: scored.slice(0, 2) });
    },
  },

  // --------------------------------------------------------------- Customer
  create_requirement: {
    description: '在项目模板范围内提出并激活一项需求（会自动通知项目经理）',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        title: { type: 'string' },
        description: { type: 'string' },
        acceptance_criteria: { type: 'array', items: { type: 'string' } },
      },
      required: ['code', 'title', 'description'],
    },
    async run(ctx, args) {
      const existing = get(
        'SELECT * FROM requirements WHERE session_id = ? AND code = ?',
        ctx.session.id,
        args.code,
      );
      if (existing) {
        return ok({ requirement_id: existing.id, code: existing.code, deduped: true });
      }
      const id = newId('req');
      const now = nowIso();
      run(
        `INSERT INTO requirements
           (id, project_id, session_id, code, title, description, status, acceptance_criteria, created_by, created_at, activated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, 'customer', ?, ?)`,
        id,
        ctx.session.project_id,
        ctx.session.id,
        args.code,
        args.title,
        args.description,
        toJson(args.acceptance_criteria ?? []),
        now,
        now,
      );
      emitEvent({
        type: 'REQUIREMENT_CHANGED',
        sessionId: ctx.session.id,
        payload: { requirement_id: id, code: args.code, title: args.title },
        dedupeKey: `REQUIREMENT_CHANGED:${id}`,
      });
      agentSay(
        ctx,
        `【需求变更 ${args.code}】${args.title}\n背景：${args.description}\n验收要点：${(args.acceptance_criteria ?? []).join('；') || '按变更说明验收'}`,
        { requirement_id: id },
      );
      return ok({ requirement_id: id, code: args.code });
    },
  },

  clarify_requirement: {
    description: '对已有需求补充澄清说明',
    parameters: {
      type: 'object',
      properties: { requirement_id: { type: 'string' }, note: { type: 'string' } },
      required: ['requirement_id', 'note'],
    },
    async run(ctx, args) {
      const row = get('SELECT * FROM requirements WHERE id = ? AND session_id = ?', args.requirement_id, ctx.session.id);
      if (!row) throw err.notFound('需求不存在');
      run('UPDATE requirements SET description = ? WHERE id = ?', `${row.description}\n澄清：${args.note}`, row.id);
      agentSay(ctx, `【需求澄清 ${row.code}】${args.note}`, { requirement_id: row.id });
      return ok({ requirement_id: row.id });
    },
  },

  send_business_feedback: {
    description: '向学员与项目经理发送业务反馈',
    parameters: {
      type: 'object',
      properties: { message: { type: 'string' }, ticket_id: { type: 'string' } },
      required: ['message'],
    },
    async run(ctx, args) {
      agentSay(ctx, args.message, { ticket_id: args.ticket_id ?? null });
      return ok({ sent: true });
    },
  },

  // --------------------------------------------------------------------- PM
  create_ticket: {
    description: '按模板创建工单并（可选）指派给学员',
    parameters: {
      type: 'object',
      properties: {
        template_code: { type: 'string' },
        title: { type: 'string' },
        type: { type: 'string' },
        priority: { type: 'string' },
        description: { type: 'string' },
        acceptance_criteria: { type: 'array', items: { type: 'string' } },
        acceptance_suite: { type: 'string' },
        assignee_id: { type: 'string' },
        requirement_id: { type: 'string', description: '关联需求 ID（变更工单必填）' },
      },
    },
    async run(ctx, args) {
      let payload;
      let existing = null;
      if (args.template_code) {
        const template = projectService.getTemplateByCode(ctx.session.project_id, args.template_code);
        if (!template) throw err.notFound(`模板不存在: ${args.template_code}`);
        existing = ticketService.listTickets(ctx.session.id).find((t) => t.code === template.code) ?? null;
        payload = {
          code: template.code,
          title: template.title,
          type: template.type,
          priority: template.priority,
          description: template.description,
          acceptanceCriteria: template.acceptance_criteria,
          acceptanceSuite: template.acceptance_suite,
          orderIndex: template.order_index,
          status: template.type === 'delivery' ? 'done' : 'pending',
          assigneeId: resolveStudentId(args.assignee_id) ?? ctx.session.student_id,
        };
      } else {
        payload = {
          title: args.title,
          type: args.type ?? 'special',
          priority: args.priority ?? 'P1',
          description: args.description ?? '',
          acceptanceCriteria: args.acceptance_criteria ?? [],
          acceptanceSuite: args.acceptance_suite ?? 'baseline',
          assigneeId: resolveStudentId(args.assignee_id) ?? ctx.session.student_id,
        };
      }
      // 需求关联：仅接受本会话内存在的需求，避免伪造外键
      let requirementId = null;
      if (args.requirement_id) {
        const requirement = get('SELECT * FROM requirements WHERE id = ? AND session_id = ?', args.requirement_id, ctx.session.id);
        if (!requirement) throw err.notFound(`需求不存在或不属于当前会话: ${args.requirement_id}`);
        requirementId = requirement.id;
      }
      // 变更工单只能由客户需求驱动：模型模式下 PM 可能抢在客户之前建单（ISS-B-025）。
      // 缺少需求时拒绝；已存在的变更工单若未关联需求，补上关联，保证工单—需求—事件可追溯。
      if ((payload.type ?? 'special') === 'change') {
        if (!requirementId) {
          const latest = get(
            "SELECT id FROM requirements WHERE session_id = ? AND code LIKE 'CHG%' ORDER BY created_at DESC LIMIT 1",
            ctx.session.id,
          );
          requirementId = latest?.id ?? null;
        }
        if (!requirementId) {
          // 不抛错：抛错会让模型的工具调用失败并可能触发重试/终止整个运行。
          // 返回显式“跳过”结果，既阻止越权建单，也让 Agent 继续完成本轮的其余动作。
          return ok({
            skipped: true,
            requirement_required: true,
            code: payload.code ?? null,
            reason: '变更工单必须关联已登记的客户需求，请等待客户 Agent 登记需求后再创建',
          });
        }
      }
      if (existing) {
        if (requirementId && !existing.requirement_id) {
          run(
            'UPDATE tickets SET requirement_id = ?, source_event_id = COALESCE(source_event_id, ?), updated_at = ? WHERE id = ?',
            requirementId,
            ctx.trigger?.eventId ?? null,
            nowIso(),
            existing.id,
          );
        }
        return ok({
          ticket_id: existing.id,
          code: existing.code,
          deduped: true,
          requirement_id: requirementId ?? existing.requirement_id ?? null,
        });
      }
      const ticket = ticketService.createTicket({
        sessionId: ctx.session.id,
        createdBy: 'pm',
        // 记录工单来源事件与关联需求，满足 PDF 6/7/12 章的事件因果与需求追溯
        sourceEventId: ctx.trigger?.eventId ?? null,
        requirementId,
        ...payload,
      });
      if (ticket.assignee_id) {
        emitEvent({
          type: 'TICKET_ASSIGNED',
          sessionId: ctx.session.id,
          ticketId: ticket.id,
          payload: { ticket_id: ticket.id, code: ticket.code, assignee_id: ticket.assignee_id },
          dedupeKey: `TICKET_ASSIGNED:${ticket.id}`,
        });
      }
      return ok({ ticket_id: ticket.id, code: ticket.code, status: ticket.status });
    },
  },

  assign_ticket: {
    description: '把工单指派给学员并发出通知',
    parameters: {
      type: 'object',
      properties: { ticket_id: { type: 'string' }, assignee_id: { type: 'string' } },
      required: ['ticket_id'],
    },
    async run(ctx, args) {
      const ticket = requireTicket(ctx, args.ticket_id);
      const assigneeId = resolveStudentId(args.assignee_id) ?? ctx.session.student_id;
      ticketService.assignTicket(ticket.id, assigneeId);
      emitEvent({
        type: 'TICKET_ASSIGNED',
        sessionId: ctx.session.id,
        ticketId: ticket.id,
        payload: { ticket_id: ticket.id, code: ticket.code, assignee_id: assigneeId },
        dedupeKey: `TICKET_ASSIGNED:${ticket.id}:${assigneeId}`,
      });
      return ok({ ticket_id: ticket.id, assignee_id: assigneeId });
    },
  },

  update_ticket: {
    description: '调整工单优先级或补充说明（不得跳过验收直接完成）',
    parameters: {
      type: 'object',
      properties: {
        ticket_id: { type: 'string' },
        priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
        note: { type: 'string' },
      },
      required: ['ticket_id'],
    },
    async run(ctx, args) {
      const ticket = requireTicket(ctx, args.ticket_id);
      if (args.priority) {
        run('UPDATE tickets SET priority = ?, updated_at = ? WHERE id = ?', args.priority, nowIso(), ticket.id);
      }
      if (args.note) {
        run(
          'UPDATE tickets SET description = ?, updated_at = ? WHERE id = ?',
          `${ticket.description}\n[PM] ${args.note}`,
          nowIso(),
          ticket.id,
        );
      }
      return ok({ ticket_id: ticket.id, priority: args.priority ?? ticket.priority });
    },
  },

  create_rework_ticket: {
    description: '对缺陷工单安排返工：提升优先级并补充返工验收要求',
    parameters: {
      type: 'object',
      properties: { ticket_id: { type: 'string' }, reason: { type: 'string' } },
      required: ['ticket_id'],
    },
    async run(ctx, args) {
      const ticket = requireTicket(ctx, args.ticket_id);
      run('UPDATE tickets SET priority = ?, updated_at = ? WHERE id = ?', 'P0', nowIso(), ticket.id);
      const criteria = safeJsonParse(
        get('SELECT acceptance_criteria FROM tickets WHERE id = ?', ticket.id)?.acceptance_criteria,
        [],
      );
      const nextCriteria = criteria.includes('返工后须保持回归用例通过')
        ? criteria
        : [...criteria, '返工后须保持回归用例通过'];
      run(
        'UPDATE tickets SET acceptance_criteria = ?, updated_at = ? WHERE id = ?',
        toJson(nextCriteria),
        nowIso(),
        ticket.id,
      );
      agentSay(
        ctx,
        `【返工安排 ${ticket.code}】${args.reason ?? '缺陷修复'}\n请先看测试证据定位问题，修复后重新提交。`,
        { ticket_id: ticket.id, kind: 'rework' },
      );
      return ok({ ticket_id: ticket.id, priority: 'P0', acceptance_criteria: nextCriteria });
    },
  },

  recommend_next_task: {
    description: '根据本会话的评价证据读取下一项优先训练任务，可在能力报告中查看完整计划',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const evaluation = evaluationService.evaluateSession(ctx.session.id);
      const [next] = evaluationService.sessionRecommendations(ctx.session.id, evaluation);
      return ok({ focus: next.title, next });
    },
  },

  send_notification: {
    description: '向学员发送工单/进度通知',
    parameters: {
      type: 'object',
      properties: { message: { type: 'string' }, ticket_id: { type: 'string' } },
      required: ['message'],
    },
    async run(ctx, args) {
      agentSay(ctx, args.message, { ticket_id: args.ticket_id ?? null, kind: 'notification' });
      return ok({ sent: true });
    },
  },

  // ----------------------------------------------------------------- Mentor
  provide_hint: {
    description: '按 L1-L4 分级给出技术指导（考核模式最高 L2）',
    parameters: {
      type: 'object',
      properties: {
        level: { type: 'string', enum: ['L1', 'L2', 'L3', 'L4'] },
        content: { type: 'string' },
        ticket_id: { type: 'string' },
      },
      required: ['level', 'content'],
    },
    async run(ctx, args) {
      const level = String(args.level).toUpperCase();
      const allowedMax = ctx.session.mode === 'assessment' ? 'L2' : 'L4';
      if (Number(level.slice(1)) > Number(allowedMax.slice(1))) {
        throw err.forbidden(`考核模式仅允许 ${allowedMax} 及以下提示`);
      }
      const res = agentSay(ctx, `【${level} 指导】${args.content}`, {
        hint_level: level,
        ticket_id: args.ticket_id ?? null,
        kind: 'hint',
      });
      sessionService.recordAction(ctx.session.id, ctx.session.student_id, 'MENTOR_HINT_RECEIVED', 'message', res.message_id, {
        level,
      });
      return ok(res);
    },
  },

  // --------------------------------------------------------------------- QA
  get_submission: {
    description: '读取提交快照元信息与文件清单',
    parameters: {
      type: 'object',
      properties: { submission_id: { type: 'string' } },
      required: ['submission_id'],
    },
    async run(ctx, args) {
      const submission = submissionService.getSubmission(args.submission_id);
      if (!submission || submission.session_id !== ctx.session.id) throw err.notFound('提交不存在');
      const snapshot = submissionService.submissionSnapshot(submission.id) ?? [];
      return ok({
        submission: {
          id: submission.id,
          ticket_id: submission.ticket_id,
          attempt: submission.attempt,
          summary: submission.summary,
          workspace_version: submission.workspace_version,
          created_at: submission.created_at,
          status: submission.status,
        },
        files: snapshot.map((f) => ({ path: f.path, version: f.version, chars: f.content.length })),
      });
    },
  },

  select_test_suite: {
    description: '根据工单选择已批准的测试套件',
    parameters: {
      type: 'object',
      properties: { ticket_id: { type: 'string' } },
      required: ['ticket_id'],
    },
    async run(ctx, args) {
      const ticket = requireTicket(ctx, args.ticket_id);
      const suite = ticket.acceptance_suite;
      if (!SUITES[suite]) throw err.unavailable(`工单未配置验收套件: ${suite}`);
      return ok({ ticket_id: ticket.id, code: ticket.code, suite, reason: `工单 ${ticket.code} 的验收套件为 ${suite}` });
    },
  },

  run_tests: {
    description: '在隔离环境真实执行测试套件（提交快照或当前工作区）',
    parameters: {
      type: 'object',
      properties: {
        suite: { type: 'string' },
        ticket_id: { type: 'string' },
        submission_id: { type: 'string' },
      },
      required: ['suite'],
    },
    async run(ctx, args) {
      const suite = String(args.suite);
      if (!SUITES[suite]) throw err.invalid(`未知测试套件: ${suite}`);
      const ticket = args.ticket_id ? requireTicket(ctx, args.ticket_id) : null;
      if (ctx.trigger?.type === 'CODE_SUBMITTED' && (args.ticket_id !== ctx.trigger.payload.ticket_id || args.submission_id !== ctx.trigger.payload.submission_id)) {
        throw err.invalid('请使用本轮触发事件所关联的工单与提交。');
      }
      if (args.submission_id) {
        const submission = submissionService.getSubmission(args.submission_id);
        if (!ticket || submission?.session_id !== ctx.session.id || submission.ticket_id !== ticket.id || suite !== ticket.acceptance_suite) {
          throw err.invalid('验收必须使用本工单的提交快照与批准的测试套件。');
        }
      }
      const runRow = await runTests({
        sessionId: ctx.session.id,
        ticketId: args.ticket_id ?? null,
        submissionId: args.submission_id ?? null,
        suite,
        kind: args.submission_id ? 'submission' : 'public',
        createdBy: ctx.agent,
      });
      if (args.submission_id) {
        submissionService.attachTestRun(args.submission_id, runRow.id);
      }
      return ok({
        run_id: runRow.id,
        status: runRow.status,
        total: runRow.total,
        passed: runRow.passed,
        failed: runRow.failed,
        duration_ms: runRow.duration_ms,
        error_kind: runRow.error_kind,
      });
    },
  },

  get_test_output: {
    description: '读取某次测试运行的逐用例结果（含隐藏用例，仅 QA/经理可见）',
    parameters: {
      type: 'object',
      properties: { run_id: { type: 'string' } },
      required: ['run_id'],
    },
    async run(ctx, args) {
      const runRow = getTestRun(args.run_id);
      if (!runRow) throw err.notFound('测试运行不存在');
      if (runRow.session_id !== ctx.session.id) throw err.forbidden('运行不属于当前会话');
      return ok({
        run: { id: runRow.id, status: runRow.status, suite: runRow.suite, total: runRow.total, failed: runRow.failed },
        results: runRow.results.map((r) => ({
          name: r.hidden ? '隐藏用例' : r.case_name,
          status: r.status,
          message: r.hidden ? '隐藏用例未通过（断言与期望仅 QA 与经理可见）' : truncate(r.message, 600),
        })),
        output_excerpt: truncate(runRow.output_excerpt, 2000),
      });
    },
  },

  analyze_failure: {
    description: '分析失败用例，归类缺陷原因并给出影响文件',
    parameters: {
      type: 'object',
      properties: { run_id: { type: 'string' } },
      required: ['run_id'],
    },
    async run(ctx, args) {
      const runRow = getTestRun(args.run_id);
      if (!runRow) throw err.notFound('测试运行不存在');
      const failing = runRow.results.filter((r) => r.status === 'fail');
      const categories = new Map();
      for (const item of failing) {
        const text = `${item.case_name} ${item.message}`;
        let cause = '未归类失败';
        if (/竞态|覆盖|晚返回|最后一次请求|最新/.test(text)) cause = '异步竞态：旧响应覆盖最新状态';
        else if (/城市不存在|CITY_NOT_FOUND/.test(text)) cause = '业务错误提示与错误码映射不符';
        else if (/retryLast|重试/.test(text)) cause = '缺少可重试入口或重试参数错误';
        else if (/loading|加载/.test(text)) cause = '加载状态未复位';
        else if (/history|最近查询/.test(text)) cause = '最近查询记录未实现';
        else if (/Expected|AssertionError/.test(text)) cause = '断言不满足：行为与验收标准不一致';
        if (!categories.has(cause)) categories.set(cause, []);
        categories.get(cause).push(item.hidden ? '隐藏用例' : item.case_name);
      }
      const diff = fileService.diffWorkspace(ctx.session.id);
      return ok({
        run_id: runRow.id,
        suite: runRow.suite,
        failed: failing.length,
        categories: [...categories.entries()].map(([cause, cases]) => ({ cause, cases })),
        affected_files: diff.files.map((f) => f.path),
      });
    },
  },

  create_bug_ticket: {
    description: '创建缺陷工单并把父工单转为待返工',
    parameters: {
      type: 'object',
      properties: {
        parent_ticket_id: { type: 'string' },
        summary: { type: 'string' },
        evidence: { type: 'string' },
        run_id: { type: 'string' },
        detail: { type: 'string', description: '内部失败明细（不写入学员工单）' },
      },
      required: ['parent_ticket_id', 'summary'],
    },
    async run(ctx, args) {
      const parent = requireTicket(ctx, args.parent_ticket_id);
      // 幂等：同一父工单下已存在未关闭的同类缺陷时不重复创建
      const existing = get(
        "SELECT * FROM tickets WHERE session_id = ? AND type = 'bug' AND parent_ticket_id = ? AND status NOT IN ('done','archived') LIMIT 1",
        ctx.session.id,
        parent.id,
      );
      if (existing) {
        return ok({ bug_ticket_id: existing.id, code: existing.code, parent_status: parent.status, deduped: true });
      }
      const code = ticketService.nextTicketCode(ctx.session.id, 'bug');
      // 防御：学员可见字段不得出现隐藏用例名称（长括号枚举一律剥离）
      const safeSummary = redactHidden(
        String(args.summary ?? '测试失败')
          .replace(/（[^）]{12,}）/g, '')
          .replace(/\([^)]{12,}\)/g, '')
          .trim() || '测试失败',
        ctx.session.id,
      );
      const bug = ticketService.createTicket({
        sessionId: ctx.session.id,
        code,
        title: `缺陷：${safeSummary}`.slice(0, 120),
        type: 'bug',
        priority: 'P0',
        description: `${safeSummary}\n\n证据：${args.evidence ?? '见测试运行记录'}\n父工单：${parent.code}`,
        acceptanceCriteria: [
          '复现的失败用例必须通过',
          '回归用例保持通过',
          '提交说明需说明根因与修复方式',
        ],
        acceptanceSuite: parent.acceptance_suite,
        parentTicketId: parent.id,
        sourceEventId: ctx.trigger?.eventId ?? null,
        assigneeId: ctx.session.student_id,
        createdBy: 'qa',
        orderIndex: -1,
      });
      if (args.detail) {
        // 隐藏用例名称只作为内部消息保留，供 QA/经理诊断，学员不可见
        agentSay(ctx, `【缺陷明细·内部】${bug.code}：${args.detail}`, { bug_ticket_id: bug.id }, 'internal');
      }
      if (parent.status === 'accepting') {
        ticketService.transitionTicket(parent.id, 'fail_acceptance', {
          role: 'system',
          actorId: 'qa',
          reason: `真实测试失败，创建缺陷 ${bug.code}`,
        });
      }
      emitEvent({
        type: 'BUG_CREATED',
        sessionId: ctx.session.id,
        ticketId: bug.id,
        payload: {
          bug_ticket_id: bug.id,
          code: bug.code,
          parent_ticket_id: parent.id,
          parent_code: parent.code,
          summary: args.summary,
          run_id: args.run_id ?? null,
        },
        dedupeKey: `BUG_CREATED:${bug.id}`,
      });
      return ok({ bug_ticket_id: bug.id, code: bug.code, parent_status: 'rework' });
    },
  },

  submit_review: {
    description: '提交验收结论：全部强制验收通过才算通过',
    parameters: {
      type: 'object',
      properties: {
        ticket_id: { type: 'string' },
        run_id: { type: 'string' },
        decision: { type: 'string', enum: ['accept', 'reject'] },
        note: { type: 'string' },
      },
      required: ['ticket_id', 'run_id', 'decision'],
    },
    async run(ctx, args) {
      const ticket = requireTicket(ctx, args.ticket_id);
      const runRow = getTestRun(args.run_id);
      if (!runRow) throw err.notFound('测试运行不存在');
      if (runRow.session_id !== ctx.session.id || runRow.ticket_id !== ticket.id
        || (ctx.trigger?.payload?.submission_id && runRow.submission_id !== ctx.trigger.payload.submission_id)
        || runRow.kind !== 'submission' || !runRow.submission_id || runRow.suite !== ticket.acceptance_suite) {
        throw err.invalid('验收结论必须引用该工单的提交测试。');
      }
      if (args.decision === 'accept') {
        if (runRow.status !== 'passed' || runRow.failed > 0 || runRow.total === 0) {
          throw err.conflict('测试未全部通过，不能提交通过结论', 'REVIEW_BLOCKED_BY_TESTS', {
            run_status: runRow.status,
            failed: runRow.failed,
          });
        }
        if (runRow.status === 'infra_error' || runRow.status === 'timeout') {
          throw err.conflict('基础设施/超时问题不得计为通过', 'REVIEW_INFRA_BLOCKED');
        }
        if (ticket.status === 'done') {
          // 幂等：重复提交通过结论不报状态冲突
          return ok({ ticket_id: ticket.id, status: 'done', run_id: runRow.id, already_accepted: true });
        }
        if (ticket.status !== 'accepting') {
          throw err.conflict(`工单状态 ${ticket.status} 不可验收`, 'TICKET_STATE_INVALID');
        }
        ticketService.transitionTicket(ticket.id, 'accept', {
          role: 'system',
          actorId: 'qa',
          reason: args.note ?? '全部强制验收通过',
        });
        if (runRow.submission_id) submissionService.setSubmissionStatus(runRow.submission_id, 'accepted');

        // 缺陷工单通过后，父工单返工闭环
        if (ticket.type === 'bug' && ticket.parent_ticket_id) {
          const parent = ticketService.getTicket(ticket.parent_ticket_id);
          if (parent && parent.status === 'rework') {
            ticketService.transitionTicket(parent.id, 'close_by_fix', {
              role: 'system',
              actorId: 'qa',
              reason: `缺陷 ${ticket.code} 修复验收通过`,
            });
            emitEvent({
              type: 'TICKET_ACCEPTED',
              sessionId: ctx.session.id,
              ticketId: parent.id,
              payload: { ticket_id: parent.id, code: parent.code, via_bug: ticket.code },
              dedupeKey: `TICKET_ACCEPTED:${parent.id}`,
            });
          }
        }

        emitEvent({
          type: 'TICKET_ACCEPTED',
          sessionId: ctx.session.id,
          ticketId: ticket.id,
          payload: { ticket_id: ticket.id, code: ticket.code, run_id: runRow.id },
          dedupeKey: `TICKET_ACCEPTED:${ticket.id}`,
        });
        agentSay(
          ctx,
          `【验收通过 ${ticket.code}】真实测试 ${runRow.passed}/${runRow.total} 通过（套件 ${runRow.suite}）。${args.note ?? ''}`,
          { ticket_id: ticket.id, run_id: runRow.id },
        );
        return ok({ ticket_id: ticket.id, status: 'done', run_id: runRow.id });
      }

      if (ticket.status === 'rework') {
        // 幂等：create_bug_ticket 可能已把工单转入返工，重复 reject 不再报状态冲突
        if (runRow.submission_id) submissionService.setSubmissionStatus(runRow.submission_id, 'rejected');
        return ok({ ticket_id: ticket.id, status: 'rework', run_id: runRow.id, already_rejected: true });
      }
      ticketService.transitionTicket(ticket.id, 'fail_acceptance', {
        role: 'system',
        actorId: 'qa',
        reason: args.note ?? '真实测试失败',
      });
      if (runRow.submission_id) submissionService.setSubmissionStatus(runRow.submission_id, 'rejected');
      agentSay(
        ctx,
        `【验收未通过 ${ticket.code}】失败 ${runRow.failed}/${runRow.total} 个用例，已转返工。`,
        { ticket_id: ticket.id, run_id: runRow.id },
      );
      return ok({ ticket_id: ticket.id, status: 'rework', run_id: runRow.id });
    },
  },

  // -------------------------------------------------------------- Evaluator
  get_training_history: {
    description: '读取本次实训的工单、提交与测试历史',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const tickets = ticketService.listTickets(ctx.session.id);
      const submissions = submissionService.listSubmissions(ctx.session.id);
      const runs = listTestRunsForSession(ctx.session.id);
      return ok({
        session: { id: ctx.session.id, status: ctx.session.status, started_at: ctx.session.started_at },
        tickets: tickets.map((t) => ({ code: t.code, type: t.type, status: t.status, closed_at: t.closed_at })),
        submissions: submissions.map((s) => ({ id: s.id, ticket_id: s.ticket_id, attempt: s.attempt, status: s.status })),
        test_runs: runs.map((r) => ({ id: r.id, kind: r.kind, suite: r.suite, status: r.status, failed: r.failed })),
      });
    },
  },

  get_test_evidence: {
    description: '读取可追溯的测试证据（运行与逐用例结果）',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const runs = listTestRunsForSession(ctx.session.id);
      return ok({
        runs: runs.map((r) => {
          const detail = getTestRun(r.id);
          return {
            id: r.id,
            kind: r.kind,
            suite: r.suite,
            status: r.status,
            total: r.total,
            passed: r.passed,
            failed: r.failed,
            finished_at: r.finished_at,
            cases: detail.results.map((c) => ({ name: c.case_name, status: c.status })),
          };
        }),
      });
    },
  },

  calculate_skill_scores: {
    description: '调用规则引擎计算能力得分（缺证据维度返回 null）',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const evaluation = evaluationService.evaluateSession(ctx.session.id);
      ctx.memory.evaluation = evaluation;
      return ok({
        rules_version: evaluation.rules_version,
        dimensions: evaluation.dimensions.map((d) => ({
          key: d.key,
          name: d.name,
          weight: d.weight,
          score: d.score,
          evaluated: d.evaluated,
        })),
        coverage: evaluation.coverage,
        total_score: evaluation.total_score,
      });
    },
  },

  update_skill_profile: {
    description: '把能力得分写入学员画像并触发画像更新事件',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const evaluation = ctx.memory.evaluation ?? evaluationService.evaluateSession(ctx.session.id);
      const scores = {};
      for (const d of evaluation.dimensions) scores[d.key] = { score: d.score, weight: d.weight, evaluated: d.evaluated };
      const existing = get(
        'SELECT * FROM skill_profiles WHERE student_id = ? ORDER BY updated_at DESC LIMIT 1',
        ctx.session.student_id,
      );
      const version = existing ? Number(existing.version) + 1 : 1;
      const id = newId('skp');
      run(
        `INSERT INTO skill_profiles (id, student_id, session_id, version, scores, coverage, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        id,
        ctx.session.student_id,
        ctx.session.id,
        version,
        toJson({ ...scores, total_score: evaluation.total_score }),
        toJson(evaluation.coverage),
        nowIso(),
      );
      emitEvent({
        type: 'PROFILE_UPDATED',
        sessionId: ctx.session.id,
        payload: { profile_id: id, version, total_score: evaluation.total_score },
        dedupeKey: `PROFILE_UPDATED:${ctx.session.id}:${version}`,
      });
      return ok({ profile_id: id, version, total_score: evaluation.total_score });
    },
  },

  generate_skill_report: {
    description: '生成可追溯的能力评价报告',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const evaluation = ctx.memory.evaluation ?? evaluationService.evaluateSession(ctx.session.id);
      const summary = evaluationService.buildReportSummary(evaluation);
      const scores = {};
      for (const d of evaluation.dimensions) scores[d.key] = { score: d.score, weight: d.weight, evaluated: d.evaluated };
      const id = newId('rpt');
      run(
        `INSERT INTO evaluation_reports
           (id, session_id, student_id, rules_version, scores, coverage, evidence, summary, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        ctx.session.id,
        ctx.session.student_id,
        evaluation.rules_version,
        toJson({ ...scores, total_score: evaluation.total_score }),
        toJson(evaluation.coverage),
        toJson(evaluation.evidence_summary),
        summary,
        nowIso(),
      );
      agentSay(ctx, `【能力评价报告】${summary}`, { report_id: id, kind: 'report' });
      return ok({ report_id: id, total_score: evaluation.total_score, coverage: evaluation.coverage, summary });
    },
  },

  recommend_training: {
    description: '依据本会话的分数及证据生成带练习步骤和验收标准的训练建议',
    parameters: { type: 'object', properties: {} },
    async run(ctx) {
      const evaluation = ctx.memory.evaluation ?? evaluationService.evaluateSession(ctx.session.id);
      const recommendations = evaluationService.sessionRecommendations(ctx.session.id, evaluation);
      agentSay(ctx, `本次能力报告已生成 ${recommendations.length} 项后续练习。优先完成「${recommendations[0].title}」，打开报告可查看证据、步骤与验收标准。`,
        { kind: 'training_plan_ready', count: recommendations.length });
      return ok({ recommendations });
    },
  },
};

export function toolSpec(name) {
  const tool = TOOLS[name];
  if (!tool) return null;
  return { name, description: tool.description, parameters: tool.parameters };
}

export function listToolNames() {
  return Object.keys(TOOLS);
}
