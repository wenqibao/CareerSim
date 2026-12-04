// 路由公共辅助：认证/角色/归属与分页。
import { requireRole, requireUser } from '../core/auth.mjs';
import { requireSession } from '../services/sessions.mjs';
import { err } from '../core/errors.mjs';

export { requireRole, requireUser, requireSession };

export function parsePage(ctx, defaultLimit = 50) {
  const limit = Math.min(Math.max(Number(ctx.query.limit ?? defaultLimit) || defaultLimit, 1), 200);
  const offset = Math.max(Number(ctx.query.offset ?? 0) || 0, 0);
  return { limit, offset };
}

export function sessionOf(ctx) {
  const user = requireUser(ctx);
  const session = requireSession(ctx.params.id, user);
  return { user, session };
}

export function assertStudentOwns(ctx, session) {
  const user = requireUser(ctx);
  if (user.role === 'student' && session.student_id !== user.id) {
    throw err.forbidden('不可访问他人会话');
  }
  return user;
}
