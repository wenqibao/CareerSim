// 认证路由：登录、当前用户、退出。令牌可撤销且服务端校验角色。
import { get } from '../db/index.mjs';
import { issueToken, publicUser, revokeToken, verifyPassword, requireUser } from '../core/auth.mjs';
import { err } from '../core/errors.mjs';

const attempts = new Map();
const WINDOW_MS = 5 * 60_000;
const MAX_ATTEMPTS = 8;

function guardBruteForce(username) {
  const now = Date.now();
  const entry = attempts.get(username) ?? { count: 0, first: now };
  if (now - entry.first > WINDOW_MS) {
    attempts.set(username, { count: 1, first: now });
    return;
  }
  entry.count += 1;
  attempts.set(username, entry);
  if (entry.count > MAX_ATTEMPTS) {
    throw err.conflict('登录尝试过于频繁，请稍后再试', 'AUTH_TOO_MANY_ATTEMPTS');
  }
}

export const authRoutes = [
  {
    method: 'POST',
    path: '/auth/login',
    summary: '账号密码登录',
    tags: ['认证'],
    auth: false,
    body: { username: 'string', password: 'string' },
    status: 200,
    async handler(ctx) {
      const username = String(ctx.requireBody('username')).trim();
      const password = String(ctx.requireBody('password'));
      guardBruteForce(username);
      const user = get('SELECT * FROM users WHERE username = ?', username);
      if (!user || !verifyPassword(password, user)) {
        throw err.unauthorized('账号或密码错误', 'AUTH_INVALID_CREDENTIALS');
      }
      if (user.status !== 'active') throw err.forbidden('账号已停用', 'AUTH_DISABLED');
      attempts.delete(username);
      const token = issueToken(user.id);
      return ctx.ok({
        access_token: token.token,
        token_type: token.tokenType,
        expires_in: token.expiresIn,
        expires_at: token.expiresAt,
        user: publicUser(user),
      });
    },
  },
  {
    method: 'GET',
    path: '/auth/me',
    summary: '当前用户与角色',
    tags: ['认证'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      return ctx.ok({ user: publicUser(user) });
    },
  },
  {
    method: 'POST',
    path: '/auth/logout',
    summary: '退出并撤销令牌',
    tags: ['认证'],
    auth: true,
    body: {},
    status: 200,
    async handler(ctx) {
      requireUser(ctx);
      const revoked = revokeToken(ctx.token);
      return ctx.ok({ revoked });
    },
  },
];
