// SQLite 访问层：node:sqlite（Node >= 22.5 内置），零第三方依赖。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');

let db = null;

export function openDb(dbPath) {
  if (db) return db;
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA_SQL);
  return db;
}

export function getDb() {
  if (!db) throw new Error('database not opened');
  return db;
}

export function closeDb() {
  if (!db) return;
  try {
    db.close();
  } finally {
    db = null;
  }
}

export function all(sql, ...params) {
  return getDb().prepare(sql).all(...params);
}

export function get(sql, ...params) {
  return getDb().prepare(sql).get(...params) ?? null;
}

export function run(sql, ...params) {
  return getDb().prepare(sql).run(...params);
}

export function exec(sql) {
  getDb().exec(sql);
}

let txDepth = 0;

// 轻量事务：嵌套调用直接并入外层事务，避免 SQLite 不支持嵌套 BEGIN。
export function tx(fn) {
  if (txDepth > 0) {
    txDepth += 1;
    try {
      return fn();
    } finally {
      txDepth -= 1;
    }
  }
  const handle = getDb();
  handle.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const result = fn();
    handle.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      handle.exec('ROLLBACK');
    } catch {
      /* ignore rollback failure */
    }
    throw err;
  } finally {
    txDepth = 0;
  }
}

export function count(sql, ...params) {
  const row = get(sql, ...params);
  if (!row) return 0;
  const value = Object.values(row)[0];
  return Number(value ?? 0);
}
