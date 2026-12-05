import { config, ensureDirs } from '../src/config.mjs';
import { hashPassword } from '../src/core/auth.mjs';
import { newId, nowIso } from '../src/core/util.mjs';
import { closeDb, openDb, run } from '../src/db/index.mjs';

const [role, username, rawDisplayName] = process.argv.slice(2);
const displayName = rawDisplayName?.trim();
const password = process.env.CAREERSIM_ACCOUNT_PASSWORD;

try {
  if (!['manager', 'student'].includes(role) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,63}$/.test(username ?? '')
      || !displayName || displayName.length > 60) {
    throw new Error('用法 npm run create-user -- <manager|student> <账号> <姓名>，账号长度 3–64 个字符。');
  }
  if (!password || password.length < 12 || password.length > 128) {
    throw new Error('请通过 CAREERSIM_ACCOUNT_PASSWORD 提供 12–128 字符的独立密码。');
  }
  ensureDirs();
  openDb(config.dbPath);
  const { hash, salt, iterations } = hashPassword(password);
  const result = run(
    `INSERT INTO users (id, username, display_name, role, password_hash, password_salt, password_iter, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?) ON CONFLICT(username) DO NOTHING`,
    newId('usr'), username, displayName, role, hash, salt, iterations, nowIso(),
  );
  if (!result.changes) throw new Error('账号已经存在。');
  process.stdout.write(`已创建 ${role === 'manager' ? '经理' : '学员'}账号 ${username}\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  closeDb();
}
