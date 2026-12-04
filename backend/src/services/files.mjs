// 工作区文件：读取、保存（乐观并发控制）、差异、快照、物化到磁盘。
import fs from 'node:fs';
import path from 'node:path';
import { all, get, run, tx } from '../db/index.mjs';
import { err } from '../core/errors.mjs';
import { newId, nowIso, lineDiff, sha256 } from '../core/util.mjs';
import { config } from '../config.mjs';

export function mapFileMeta(row) {
  return {
    id: row.id,
    path: row.path,
    language: row.language,
    version: row.version,
    size: Buffer.byteLength(row.content, 'utf8'),
    changed: row.content !== row.original_content,
    updated_at: row.updated_at,
  };
}

export function listFiles(sessionId) {
  return all('SELECT * FROM project_files WHERE session_id = ? ORDER BY path ASC', sessionId).map(mapFileMeta);
}

export function getFileRow(sessionId, fileId) {
  const row = get('SELECT * FROM project_files WHERE session_id = ? AND id = ?', sessionId, fileId);
  if (!row) throw err.notFound('文件不存在');
  return row;
}

export function readFile(sessionId, fileId) {
  const row = getFileRow(sessionId, fileId);
  return {
    ...mapFileMeta(row),
    content: row.content,
    original_content: row.original_content,
    read_only: row.path.startsWith('tests/'),
  };
}

export function findFile(sessionId, filePath) {
  return get('SELECT * FROM project_files WHERE session_id = ? AND path = ?', sessionId, filePath) ?? null;
}

export function readFileByPath(sessionId, filePath) {
  const row = findFile(sessionId, filePath);
  if (!row) throw err.notFound(`文件不存在: ${filePath}`);
  return { ...mapFileMeta(row), content: row.content, original_content: row.original_content };
}

export function saveFile(sessionId, fileId, { content, baseVersion, actorId }) {
  if (typeof content !== 'string') throw err.invalid('content 必须为字符串', 'VALIDATION_FAILED');
  if (content.length > 200_000) throw err.invalid('单文件内容超过上限 200KB');
  const row = getFileRow(sessionId, fileId);
  if (row.path.startsWith('tests/')) {
    throw err.forbidden('测试文件为受信任资产，学员不可修改');
  }
  if (Number(baseVersion) !== Number(row.version)) {
    throw err.conflict('文件已被更新，请先拉取最新版本', 'FILE_VERSION_CONFLICT', {
      expected_version: row.version,
      provided_version: baseVersion,
      current_content: row.content,
    });
  }
  const nextVersion = Number(row.version) + 1;
  const now = nowIso();
  run(
    'UPDATE project_files SET content = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?',
    content,
    nextVersion,
    actorId,
    now,
    fileId,
  );
  return readFile(sessionId, fileId);
}

export function workspaceVersion(sessionId) {
  const rows = all(
    'SELECT path, version, content FROM project_files WHERE session_id = ? ORDER BY path ASC',
    sessionId,
  );
  const digest = sha256(rows.map((r) => `${r.path}:${r.version}:${sha256(r.content).slice(0, 8)}`).join('|'));
  return `wv-${rows.length}-${digest.slice(0, 12)}`;
}

export function snapshotWorkspace(sessionId) {
  const rows = all('SELECT path, content, version, language FROM project_files WHERE session_id = ? ORDER BY path ASC', sessionId);
  return rows.map((r) => ({ path: r.path, content: r.content, version: r.version, language: r.language }));
}

export function diffWorkspace(sessionId) {
  const rows = all('SELECT * FROM project_files WHERE session_id = ? ORDER BY path ASC', sessionId);
  const files = [];
  for (const row of rows) {
    if (row.content === row.original_content) continue;
    const diff = lineDiff(row.original_content, row.content);
    files.push({
      file_id: row.id,
      path: row.path,
      version: row.version,
      added: diff.added,
      removed: diff.removed,
      patch: diff.lines.join('\n'),
    });
  }
  return { session_id: sessionId, workspace_version: workspaceVersion(sessionId), files };
}

export function safeRelativePath(filePath) {
  const normalized = String(filePath).replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes('..') || /^[a-zA-Z]:/.test(normalized)) {
    throw err.invalid(`非法文件路径: ${filePath}`);
  }
  return normalized;
}

// 将快照写入隔离运行目录；拒绝路径穿越。
export function materializeFiles(files, destDir) {
  for (const file of files) {
    const rel = safeRelativePath(file.path);
    const abs = path.join(destDir, rel);
    if (!abs.startsWith(path.resolve(destDir))) throw err.invalid(`非法文件路径: ${file.path}`);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, file.content, 'utf8');
  }
}

// 把工作区同步到磁盘（经理端/演示排查用，非测试执行路径）
export function materializeWorkspace(sessionId, destDir = null) {
  const dir = destDir ?? path.join(config.workspacesDir, sessionId);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  materializeFiles(snapshotWorkspace(sessionId), dir);
  return dir;
}

export function revertFile(sessionId, fileId, actorId) {
  const row = getFileRow(sessionId, fileId);
  if (row.path.startsWith('tests/')) throw err.forbidden('测试文件不可回退');
  tx(() => {
    run(
      'UPDATE project_files SET content = original_content, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?',
      actorId,
      nowIso(),
      fileId,
    );
  });
  return readFile(sessionId, fileId);
}

export function createFile(sessionId, { path: filePath, content = '', actorId }) {
  const rel = safeRelativePath(filePath);
  if (rel.startsWith('tests/')) throw err.forbidden('测试目录不可写入');
  if (findFile(sessionId, rel)) throw err.conflict('文件已存在', 'FILE_EXISTS');
  const now = nowIso();
  run(
    `INSERT INTO project_files (id, session_id, path, language, content, original_content, version, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    newId('fil'),
    sessionId,
    rel,
    'javascript',
    content,
    content,
    actorId,
    now,
    now,
  );
  return readFileByPath(sessionId, rel);
}
