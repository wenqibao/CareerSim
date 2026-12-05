// 经理端：驾驶舱、学员与实训、工单调度、运行监管、质量验收、能力分析、报告。
// 人工干预全部留痕；不得跳过测试强制验收，不得代写学员代码。
import { all, get, run } from '../db/index.mjs';
import { err } from '../core/errors.mjs';
import { requireUser, requireRole } from '../core/auth.mjs';
import { newId, nowIso, safeJsonParse, toJson } from '../core/util.mjs';
import { mapSession, createSession, requireSession, sessionProgress } from '../services/sessions.mjs';
import { listTickets, mapTicket } from '../services/tickets.mjs';
import { evaluationDetails, latestProfileForStudent, listReportsForStudent } from '../services/evaluation.mjs';
import { mapAgentRun } from '../agents/runtime.mjs';
import { mapTestRun } from '../testing/executor.mjs';
import { publicUser } from '../core/auth.mjs';

function audit(actor, action, targetType, targetId, before, after, reason) {
  run(
    `INSERT INTO audit_logs (id, actor_id, actor_role, action, target_type, target_id, before, after, reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('aud'),
    actor.id,
    actor.role,
    action,
    targetType,
    targetId,
    toJson(before),
    toJson(after),
    reason ?? '',
    nowIso(),
  );
}

export const managerRoutes = [
  {
    method: 'GET',
    path: '/manager/dashboard',
    summary: '管理驾驶舱（真实统计）',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const students = Number(get("SELECT COUNT(*) AS c FROM users WHERE role = 'student'")?.c ?? 0);
      const sessions = get("SELECT COUNT(*) AS total, SUM(status = 'running') AS running, SUM(status = 'completed') AS completed FROM active_training_sessions");
      const tickets = get("SELECT COUNT(*) AS total, SUM(t.status IN ('done','archived')) AS done, SUM(t.status = 'rework') AS rework FROM tickets t JOIN active_training_sessions s ON s.id = t.session_id");
      const runs = get("SELECT COUNT(*) AS total, SUM(r.status = 'passed') AS passed FROM test_runs r JOIN active_training_sessions s ON s.id = r.session_id");
      const agentRuns = get("SELECT COUNT(*) AS total, SUM(r.status = 'failed') AS failed FROM agent_runs r JOIN active_training_sessions s ON s.id = r.session_id");
      const pending = get("SELECT COUNT(*) AS c FROM business_events e JOIN active_training_sessions s ON s.id = e.session_id WHERE e.status IN ('pending','processing')");
      const recentEvents = all(
        'SELECT e.id, e.type, e.session_id, e.status, e.created_at FROM business_events e JOIN active_training_sessions s ON s.id = e.session_id ORDER BY e.created_at DESC LIMIT 10',
      );
      const totalTests = Number(runs?.total ?? 0);
      return ctx.ok({
        metrics: {
          students,
          sessions_total: Number(sessions?.total ?? 0),
          sessions_running: Number(sessions?.running ?? 0),
          sessions_completed: Number(sessions?.completed ?? 0),
          tickets_total: Number(tickets?.total ?? 0),
          tickets_done: Number(tickets?.done ?? 0),
          tickets_rework: Number(tickets?.rework ?? 0),
          test_runs_total: totalTests,
          test_pass_rate: totalTests ? Math.round((Number(runs.passed ?? 0) / totalTests) * 1000) / 10 : null,
          agent_runs_total: Number(agentRuns?.total ?? 0),
          agent_runs_failed: Number(agentRuns?.failed ?? 0),
          pending_events: Number(pending?.c ?? 0),
        },
        recent_events: recentEvents,
        empty_state: totalTests === 0,
      });
    },
  },
  {
    method: 'GET',
    path: '/manager/students',
    summary: '学员列表',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const rows = all("SELECT * FROM users WHERE role = 'student' ORDER BY created_at ASC");
      const students = rows.map((user) => {
        const sessions = all('SELECT * FROM active_training_sessions WHERE student_id = ? ORDER BY created_at DESC', user.id);
        const active = sessions.find((s) => s.status === 'running') ?? sessions[0] ?? null;
        const profile = latestProfileForStudent(user.id);
        return {
          ...publicUser(user),
          sessions_total: sessions.length,
          active_session_id: active?.id ?? null,
          active_session_status: active?.status ?? null,
          latest_score: profile ? safeJsonParse(profile.scores, {})?.total_score ?? null : null,
        };
      });
      return ctx.ok({ students });
    },
  },
  {
    method: 'GET',
    path: '/manager/students/:id',
    summary: '学员详情与证据',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const student = get("SELECT * FROM users WHERE id = ? AND role = 'student'", ctx.params.id);
      if (!student) throw err.notFound('学员不存在');
      const sessions = all(
        'SELECT * FROM active_training_sessions WHERE student_id = ? ORDER BY created_at DESC',
        student.id,
      ).map(mapSession);
      const profile = latestProfileForStudent(student.id);
      return ctx.ok({
        student: publicUser(student),
        sessions: sessions.map((s) => ({ ...s, progress: sessionProgress(s.id) })),
        profile: profile
          ? {
              version: profile.version,
              scores: safeJsonParse(profile.scores, {}),
              coverage: safeJsonParse(profile.coverage, {}),
              updated_at: profile.updated_at,
            }
          : null,
        reports: listReportsForStudent(student.id),
      });
    },
  },
  {
    method: 'GET',
    path: '/manager/sessions',
    summary: '会话列表',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const rows = all(
        'SELECT s.*, u.display_name AS student_name, p.name AS project_name FROM active_training_sessions s JOIN users u ON u.id = s.student_id JOIN projects p ON p.id = s.project_id ORDER BY s.created_at DESC',
      );
      return ctx.ok({
        sessions: rows.map((row) => ({
          ...mapSession(row),
          student_name: row.student_name,
          project_name: row.project_name,
          progress: sessionProgress(row.id),
        })),
      });
    },
  },
  {
    method: 'POST',
    path: '/manager/sessions',
    summary: '为学员分配项目（创建会话）',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    body: { student_id: 'string', project_id: 'string', mode: 'training|assessment' },
    status: 201,
    async handler(ctx) {
      const manager = requireRole(ctx, 'manager');
      const session = createSession({
        projectId: String(ctx.requireBody('project_id')),
        studentId: String(ctx.requireBody('student_id')),
        mode: String(ctx.body.mode ?? 'training'),
        managerId: manager.id,
      });
      audit(manager, 'SESSION_ASSIGNED', 'session', session.id, {}, { student_id: session.student_id }, '经理分配项目');
      return ctx.created({ session });
    },
  },
  {
    method: 'GET',
    path: '/manager/tickets',
    summary: '工单调度列表',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const conditions = [];
      const params = [];
      if (ctx.query.session_id) {
        conditions.push('t.session_id = ?');
        params.push(ctx.query.session_id);
      }
      if (ctx.query.status) {
        conditions.push('t.status = ?');
        params.push(ctx.query.status);
      }
      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = all(
        `SELECT t.*, u.display_name AS student_name, s.status AS session_status
           FROM tickets t JOIN active_training_sessions s ON s.id = t.session_id JOIN users u ON u.id = s.student_id
           ${where} ORDER BY t.updated_at DESC LIMIT 200`,
        ...params,
      );
      return ctx.ok({
        tickets: rows.map((row) => ({ ...mapTicket(row), student_name: row.student_name })),
      });
    },
  },
  {
    method: 'PATCH',
    path: '/manager/tickets/:id',
    summary: '允许的人工干预（优先级/说明/负责人）',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    body: { priority: 'P0|P1|P2|P3', note: 'string', assignee_id: 'string', reason: 'string' },
    status: 200,
    async handler(ctx) {
      const manager = requireRole(ctx, 'manager');
      const ticket = get('SELECT * FROM tickets WHERE id = ?', ctx.params.id);
      if (!ticket) throw err.notFound('工单不存在');
      const session = requireSession(ticket.session_id, manager);
      if (ctx.body.status !== undefined) {
        throw err.forbidden('经理不得直接修改工单状态（防止跳过测试强制验收）', 'MANAGER_STATUS_FORBIDDEN');
      }
      const reason = String(ctx.body.reason ?? '').trim();
      if (!reason) throw err.invalid('人工干预必须填写原因');
      const before = { priority: ticket.priority, assignee_id: ticket.assignee_id };
      const updates = [];
      const params = [];
      if (ctx.body.priority) {
        if (!['P0', 'P1', 'P2', 'P3'].includes(ctx.body.priority)) throw err.invalid('非法优先级');
        updates.push('priority = ?');
        params.push(ctx.body.priority);
      }
      if (ctx.body.assignee_id) {
        // A-ISS-006 修复：被指派人必须是该会话的学员，防止把工单指派给无关账号
        const assignee = get("SELECT * FROM users WHERE id = ? AND role = 'student'", String(ctx.body.assignee_id));
        if (!assignee) throw err.invalid('assignee_id 不是有效学员账号', 'VALIDATION_FAILED');
        if (session.student_id !== assignee.id) {
          throw err.invalid('该学员不属于此会话，不能指派', 'ASSIGNEE_NOT_IN_SESSION', {
            session_student_id: session.student_id,
            provided_assignee_id: assignee.id,
          });
        }
        updates.push('assignee_id = ?');
        params.push(assignee.id);
      }
      if (ctx.body.note) {
        updates.push('description = ?');
        params.push(`${ticket.description}\n[经理人工说明] ${String(ctx.body.note)}`);
      }
      if (updates.length === 0) throw err.invalid('至少提供一项可修改字段');
      updates.push('updated_at = ?');
      params.push(nowIso());
      params.push(ticket.id);
      run(`UPDATE tickets SET ${updates.join(', ')} WHERE id = ?`, ...params);
      const after = get('SELECT * FROM tickets WHERE id = ?', ticket.id);
      audit(manager, 'TICKET_INTERVENED', 'ticket', ticket.id, before, {
        priority: after.priority,
        assignee_id: after.assignee_id,
        note: ctx.body.note ?? null,
      }, reason);
      return ctx.ok({ ticket: mapTicket(after) });
    },
  },
  {
    method: 'GET',
    path: '/manager/agent-runs',
    summary: '监管运行记录',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const params = [];
      let where = '';
      if (ctx.query.session_id) {
        where = 'WHERE r.session_id = ?';
        params.push(ctx.query.session_id);
      }
      const rows = all(
        `SELECT r.*, u.display_name AS student_name FROM agent_runs r
           JOIN active_training_sessions s ON s.id = r.session_id JOIN users u ON u.id = s.student_id
           ${where} ORDER BY r.started_at DESC LIMIT 200`,
        ...params,
      );
      return ctx.ok({
        runs: rows.map((row) => ({ ...mapAgentRun(row), student_name: row.student_name })),
      });
    },
  },
  {
    method: 'GET',
    path: '/manager/events',
    summary: '监管业务事件',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const params = [];
      let where = '';
      if (ctx.query.session_id) {
        where = 'WHERE e.session_id = ?';
        params.push(ctx.query.session_id);
      }
      const rows = all(
        `SELECT e.* FROM business_events e JOIN active_training_sessions s ON s.id = e.session_id ${where} ORDER BY e.created_at DESC LIMIT 200`,
        ...params,
      );
      return ctx.ok({
        events: rows.map((row) => ({
          id: row.id,
          type: row.type,
          session_id: row.session_id,
          ticket_id: row.ticket_id,
          status: row.status,
          attempts: row.attempts,
          payload: safeJsonParse(row.payload, {}),
          error: row.error,
          created_at: row.created_at,
          processed_at: row.processed_at,
        })),
      });
    },
  },
  {
    method: 'GET',
    path: '/manager/test-runs',
    summary: '质量验收记录',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      requireRole(ctx, 'manager');
      const params = [];
      let where = '';
      if (ctx.query.session_id) {
        where = 'WHERE r.session_id = ?';
        params.push(ctx.query.session_id);
      }
      const rows = all(`SELECT r.* FROM test_runs r JOIN active_training_sessions s ON s.id = r.session_id ${where} ORDER BY r.created_at DESC LIMIT 200`, ...params);
      return ctx.ok({ runs: rows.map(mapTestRun) });
    },
  },
  {
    method: 'GET',
    path: '/manager/reports',
    summary: '实训报告',
    tags: ['经理端'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      const manager = requireRole(ctx, 'manager');
      if (ctx.query.student_id) {
        const student = get("SELECT * FROM users WHERE id = ? AND role = 'student'", ctx.query.student_id);
        if (!student) throw err.notFound('学员不存在');
        return ctx.ok({ reports: listReportsForStudent(student.id) });
      }
      if (ctx.query.session_id) {
        const session = requireSession(ctx.query.session_id, manager);
        return ctx.ok(evaluationDetails(session.id));
      }
      const rows = all(
        `SELECT r.*, u.display_name AS student_name FROM evaluation_reports r
           JOIN active_training_sessions s ON s.id = r.session_id JOIN users u ON u.id = r.student_id ORDER BY r.created_at DESC LIMIT 100`,
      );
      return ctx.ok({
        reports: rows.map((row) => ({
          id: row.id,
          session_id: row.session_id,
          student_id: row.student_id,
          student_name: row.student_name,
          rules_version: row.rules_version,
          scores: safeJsonParse(row.scores, {}),
          coverage: safeJsonParse(row.coverage, {}),
          summary: row.summary,
          created_at: row.created_at,
        })),
      });
    },
  },
];

export { requireUser };
