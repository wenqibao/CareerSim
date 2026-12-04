// 工单与工作区：列表、详情、领取、文件读取/保存、差异。
import { get } from '../db/index.mjs';
import { err } from '../core/errors.mjs';
import { requireUser } from '../core/auth.mjs';
import { requireSession, recordAction } from '../services/sessions.mjs';
import { getTicket, listTickets, mapTicket, transitionTicket } from '../services/tickets.mjs';
import { redactHidden } from '../core/redaction.mjs';
import * as fileService from '../services/files.mjs';

function ticketOf(ctx) {
  const user = requireUser(ctx);
  const ticket = getTicket(ctx.params.id);
  if (!ticket) throw err.notFound('工单不存在');
  const session = requireSession(ticket.session_id, user);
  return { user, ticket, session };
}

export const workRoutes = [
  {
    method: 'GET',
    path: '/sessions/:id/tickets',
    summary: '会话工单列表',
    tags: ['工单'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      // 学生可见出口统一脱敏：隐藏用例名不得出现在工单标题/描述
      const tickets = listTickets(session.id).map((t) => ({
        ...t,
        title: redactHidden(t.title, session.id),
        description: redactHidden(t.description, session.id),
      }));
      return ctx.ok({ tickets });
    },
  },
  {
    method: 'GET',
    path: '/tickets/:id',
    summary: '工单详情',
    tags: ['工单'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const { ticket, session } = ticketOf(ctx);
      const submission = get(
        'SELECT id, attempt, status, created_at FROM code_submissions WHERE ticket_id = ? ORDER BY created_at DESC LIMIT 1',
        ticket.id,
      );
      return ctx.ok({
        ticket: { ...ticket, title: redactHidden(ticket.title, session.id), description: redactHidden(ticket.description, session.id) },
        latest_submission: submission ?? null,
      });
    },
  },
  {
    method: 'POST',
    path: '/tickets/:id/claim',
    summary: '领取工单（待领取/待返工 → 进行中）',
    tags: ['工单'],
    auth: true,
    body: {},
    status: 200,
    async handler(ctx) {
      const { user, ticket, session } = ticketOf(ctx);
      if (user.role !== 'student') throw err.forbidden('仅学员可领取工单');
      const result = transitionTicket(ticket.id, 'claim', {
        role: 'student',
        actorId: user.id,
        reason: '学员领取',
      });
      recordAction(session.id, user.id, 'TICKET_CLAIMED', 'ticket', ticket.id, { from: result.from, to: result.to });
      return ctx.ok({ ticket: result.ticket });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/files',
    summary: '工作区文件树',
    tags: ['工作区'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      return ctx.ok({
        workspace_version: fileService.workspaceVersion(session.id),
        files: fileService.listFiles(session.id),
      });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/files/:fileId',
    summary: '读取授权文件内容',
    tags: ['工作区'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const file = fileService.readFile(session.id, ctx.params.fileId);
      return ctx.ok({ file });
    },
  },
  {
    method: 'PUT',
    path: '/sessions/:id/files/:fileId',
    summary: '保存文件与版本检查（冲突返回 409）',
    tags: ['工作区'],
    auth: true,
    body: { content: 'string', base_version: 'number' },
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      if (user.role !== 'student') throw err.forbidden('经理端不得代写学员代码');
      const content = String(ctx.body.content ?? '');
      const baseVersion = Number(ctx.body.base_version ?? 0);
      try {
        const file = fileService.saveFile(session.id, ctx.params.fileId, {
          content,
          baseVersion,
          actorId: user.id,
        });
        recordAction(session.id, user.id, 'FILE_SAVED', 'file', file.id, { path: file.path, version: file.version });
        return ctx.ok({ file, workspace_version: fileService.workspaceVersion(session.id) });
      } catch (error) {
        if (error.code === 'AUTH_FORBIDDEN') {
          recordAction(session.id, user.id, 'FORBIDDEN_ATTEMPT', 'file', ctx.params.fileId, {
            reason: error.message,
          });
        }
        throw error;
      }
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/diff',
    summary: '代码差异（相对初始版本）',
    tags: ['工作区'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      return ctx.ok(fileService.diffWorkspace(session.id));
    },
  },
];
