// 初始化：建库、建表、写入预置账号与项目模板。
// 用法： node tools/init.mjs [--reset]
import fs from 'node:fs';
import path from 'node:path';
import { config, ensureDirs } from '../src/config.mjs';
import { openDb, all, closeDb } from '../src/db/index.mjs';
import { seedDatabase, seedStats } from '../src/seed.mjs';

const reset = process.argv.includes('--reset');

if (reset) {
  if (config.production) throw new Error('正式环境禁止使用演示数据重置命令。');
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${config.dbPath}${suffix}`;
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }
  for (const dir of [config.workspacesDir, config.runsDir, config.tmpDir]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  process.stdout.write('已清空数据库与运行目录\n');
}

ensureDirs();
openDb(config.dbPath);
const created = seedDatabase();
const stats = seedStats();

process.stdout.write('数据库初始化完成\n');
process.stdout.write(`DB: ${config.dbPath}\n`);
process.stdout.write(`新增: 用户 ${created.users.length} 个，项目 ${created.projects.length} 个，模板 ${created.templates.length} 个\n`);
process.stdout.write(`用户: ${stats.users.map((u) => `${u.username}(${u.role})`).join(', ')}\n`);
process.stdout.write(`项目: ${stats.projects.map((p) => `${p.code} ${p.name}`).join('; ')}\n`);
process.stdout.write(`模板: ${stats.templates.map((t) => t.code).join(', ')}\n`);
process.stdout.write(`会话数: ${all('SELECT COUNT(*) AS c FROM training_sessions')[0].c}\n`);
closeDb();
