// 认证与授权：PBKDF2 密码哈希、可撤销不透明令牌、服务端角色/归属校验。
// 明文口令不落库、不入日志；禁止客户端自报角色。
import crypto from 'node:crypto';
import { run, get } from '../db/index.mjs';
import { addMinutes, isExpired, newId, nowIso, randomToken, sha256 } from './util.mjs';
import { err } from './errors.mjs';
import { config } from '../config.mjs';

const ITERATIONS = 120_000;
const KEYLEN = 32;
const DIGEST = 'sha256';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, ITERATIONS, KEYLEN, DIGEST).toString('hex');
  return { hash, salt, iterations: ITERATIONS };
}

export function verifyPassword(password, user) {
  const candidate = crypto.pbkdf2Sync(password, user.password_salt, user.password_iter ?? ITERATIONS, KEYLEN, DIGEST);
  const stored = Buffer.from(user.password_hash, 'hex');
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
}

export function issueToken(userId) {
  const token = randomToken();
  const createdAt = nowIso();
  const expiresAt = addMinutes(createdAt, config.tokenTtlMinutes);
  run(
    `INSERT INTO auth_sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    newId('sess'),
    userId,
    sha256(token),
    createdAt,
    expiresAt,
    createdAt,
  );
  return { token, createdAt, expiresAt, tokenType: 'Bearer', expiresIn: config.tokenTtlMinutes * 60 };
}

export function authenticate(token) {
  if (!token) return null;
  const row = get('SELECT * FROM auth_sessions WHERE token_hash = ?', sha256(token));
  if (!row) return null;
  if (row.revoked_at) return null;
  if (isExpired(row.expires_at)) return null;
  const user = get('SELECT * FROM users WHERE id = ?', row.user_id);
  if (!user || user.status !== 'active') return null;
  run('UPDATE auth_sessions SET last_seen_at = ? WHERE id = ?', nowIso(), row.id);
  return { user, authSessionId: row.id };
}

export function revokeToken(token) {
  if (!token) return false;
  const res = run(
    'UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
    nowIso(),
    sha256(token),
  );
  return Number(res.changes) > 0;
}

export function requireUser(ctx) {
  if (!ctx.user) throw err.unauthorized();
  return ctx.user;
}

export function requireRole(ctx, role) {
  const user = requireUser(ctx);
  if (user.role !== role) throw err.forbidden(`该接口仅限角色 ${role}`);
  return user;
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    display_name: user.display_name,
    role: user.role,
    status: user.status,
    created_at: user.created_at,
  };
}
