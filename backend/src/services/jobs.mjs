// 异步任务（长任务 202 + 轮询 /jobs/{id}）
import { get, run } from '../db/index.mjs';
import { newId, nowIso } from '../core/util.mjs';

export function createJob({ type, sessionId = null, refType = '', refId = '' }) {
  const id = newId('job');
  const now = nowIso();
  run(
    `INSERT INTO jobs (id, type, status, session_id, ref_type, ref_id, created_at, updated_at)
     VALUES (?, ?, 'queued', ?, ?, ?, ?, ?)`,
    id,
    type,
    sessionId,
    refType,
    refId,
    now,
    now,
  );
  return id;
}

export function getJob(id) {
  const row = get('SELECT * FROM jobs WHERE id = ?', id);
  if (!row) return null;
  return {
    id: row.id,
    type: row.type,
    status: row.status,
    session_id: row.session_id,
    ref_type: row.ref_type,
    ref_id: row.ref_id,
    result: JSON.parse(row.result || '{}'),
    error: row.error,
    created_at: row.created_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
  };
}

export function updateJob(id, { status, result, error }) {
  const now = nowIso();
  run(
    'UPDATE jobs SET status = ?, result = ?, error = ?, updated_at = ?, finished_at = ? WHERE id = ?',
    status,
    JSON.stringify(result ?? {}),
    error ?? null,
    now,
    status === 'succeeded' || status === 'failed' ? now : null,
    id,
  );
  return getJob(id);
}
