// 项目与会话：项目列表、会话创建/列表/详情/启动/进度。
import { all, get } from '../db/index.mjs';
import { err } from '../core/errors.mjs';
import { requireUser } from '../core/auth.mjs';
import { listProjects, getProject, getTemplates, mapProject } from '../services/projects.mjs';
import {
  createSession,
  deleteTrainingSession,
  getSession,
  listSessionsForStudent,
  mapSession,
  requireSession,
  sessionProgress,
  startSession,
} from '../services/sessions.mjs';
import { listTickets } from '../services/tickets.mjs';
import { publicUser } from '../core/auth.mjs';

export const catalogRoutes = [
  {
    method: 'GET',
    path: '/projects',
    summary: '可用项目列表',
    tags: ['项目'],
    auth: true,
    status: 200,
    async handler(ctx) {
      requireUser(ctx);
      return ctx.ok({
        projects: listProjects().map((project) => ({
          ...project,
          template_count: getTemplates(project.id).length,
        })),
      });
    },
  },
  {
    method: 'GET',
    path: '/projects/:id',
    summary: '项目详情与任务模板',
    tags: ['项目'],
    auth: true,
    status: 200,
    async handler(ctx) {
      requireUser(ctx);
      const project = getProject(ctx.params.id);
      if (!project) throw err.notFound('项目不存在');
      return ctx.ok({ project, templates: getTemplates(project.id) });
    },
  },
  {
    method: 'POST',
    path: '/sessions',
    summary: '创建实训会话（经理可指定 student_id）',
    tags: ['会话'],
    auth: true,
    body: { project_id: 'string', mode: 'training|assessment', student_id: 'string（经理必填）' },
    status: 201,
    async handler(ctx) {
      const user = requireUser(ctx);
      const projectId = String(ctx.requireBody('project_id'));
      const mode = String(ctx.body.mode ?? 'training');
      if (!['training', 'assessment'].includes(mode)) throw err.invalid('mode 只能是 training 或 assessment');
      let studentId = user.id;
      let managerId = null;
      if (user.role === 'manager') {
        studentId = String(ctx.requireBody('student_id'));
        managerId = user.id;
      }
      const session = createSession({ projectId, studentId, mode, managerId });
      return ctx.created({ session, project: mapProject(get('SELECT * FROM projects WHERE id = ?', projectId)) });
    },
  },
  {
    method: 'GET',
    path: '/sessions',
    summary: '本人历史会话（经理可查全部）',
    tags: ['会话'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      if (user.role === 'student') {
        return ctx.ok({ sessions: listSessionsForStudent(user.id) });
      }
      const rows = all(
        'SELECT s.*, u.display_name AS student_name, p.name AS project_name FROM active_training_sessions s JOIN users u ON u.id = s.student_id JOIN projects p ON p.id = s.project_id ORDER BY s.created_at DESC',
      );
      return ctx.ok({
        sessions: rows.map((row) => ({
          ...mapSession(row),
          student_name: row.student_name,
          project_name: row.project_name,
        })),
      });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id',
    summary: '会话详情',
    tags: ['会话'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const project = getProject(session.project_id);
      const student = get('SELECT * FROM users WHERE id = ?', session.student_id);
      const manager = session.manager_id ? get('SELECT * FROM users WHERE id = ?', session.manager_id) : null;
      return ctx.ok({
        session,
        project,
        student: publicUser(student),
        manager: publicUser(manager),
        progress: sessionProgress(session.id),
      });
    },
  },
  {
    method: 'DELETE',
    path: '/sessions/:id',
    summary: '删除本人自行创建的训练（考核与经理分配不可删除）',
    tags: ['会话'],
    auth: true,
    roles: ['student'],
    status: 200,
    async handler(ctx) {
      return ctx.ok(deleteTrainingSession(ctx.params.id, requireUser(ctx)));
    },
  },
  {
    method: 'POST',
    path: '/sessions/:id/start',
    summary: '开始实训（播种工作区并触发 PM 派单）',
    tags: ['会话'],
    auth: true,
    body: {},
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      if (user.role === 'student' && session.student_id !== user.id) throw err.forbidden();
      const started = startSession(session, user);
      return ctx.ok({ session: started, progress: sessionProgress(session.id) });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/progress',
    summary: '实训进度',
    tags: ['会话'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const tickets = listTickets(session.id);
      return ctx.ok({
        session: getSession(session.id),
        progress: sessionProgress(session.id),
        tickets: tickets.map((t) => ({
          id: t.id,
          code: t.code,
          title: t.title,
          type: t.type,
          status: t.status,
          priority: t.priority,
        })),
      });
    },
  },
];
