// 实训会话：创建、启动（播种工作区）、进度、归属校验。
import fs from 'node:fs';
import path from 'node:path';
import { all, count, get, run, tx } from '../db/index.mjs';
import { config } from '../config.mjs';
import { newId, nowIso } from '../core/util.mjs';
import { err } from '../core/errors.mjs';
import { emitEvent, listEvents } from '../core/events.mjs';
import { getProject, getTemplates } from './projects.mjs';

const LANG_BY_EXT = {
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.json': 'json',
  '.md': 'markdown',
  '.css': 'css',
  '.html': 'html',
  '.vue': 'vue',
  '.txt': 'text',
};

export function mapSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    ...(row.project_name ? { project_name: row.project_name } : {}),
    student_id: row.student_id,
    manager_id: row.manager_id,
    mode: row.mode,
    status: row.status,
    phase: row.phase,
    started_at: row.started_at,
    completed_at: row.completed_at,
    created_at: row.created_at,
    can_delete: row.mode === 'training' && !row.manager_id,
  };
}

export function getSession(id) {
  return mapSession(get('SELECT * FROM active_training_sessions WHERE id = ?', id));
}

// 归属校验：学员只能访问自己的会话，经理可访问全部（但不代表可改学员代码）
export function requireSession(id, user) {
  const row = get('SELECT * FROM active_training_sessions WHERE id = ?', id);
  if (!row) throw err.notFound('会话不存在');
  if (user.role === 'student' && row.student_id !== user.id) throw err.forbidden('不可访问他人会话');
  if (user.role === 'manager' && row.status === 'created' && row.manager_id && row.manager_id !== user.id) {
    throw err.forbidden('不可访问其他经理的未分配会话');
  }
  return mapSession(row);
}

export function listSessionsForStudent(studentId) {
  return all(
    `SELECT s.*, p.name AS project_name
       FROM active_training_sessions s JOIN projects p ON p.id = s.project_id
      WHERE s.student_id = ? ORDER BY s.created_at DESC, s.id DESC`,
    studentId,
  ).map(mapSession);
}

function existingSession(projectId, studentId, mode) {
  return get(
    `SELECT id, status FROM active_training_sessions WHERE project_id = ? AND student_id = ? AND mode = ?
     ORDER BY CASE status WHEN 'running' THEN 0 WHEN 'completed' THEN 1 WHEN 'archived' THEN 1 ELSE 2 END,
              created_at ASC, id ASC LIMIT 1`,
    projectId, studentId, mode,
  );
}

function duplicateSession(existing) {
  const message = ['completed', 'archived'].includes(existing.status)
    ? '该项目的此模式已有结项记录，请查看已有记录。'
    : '该项目的此模式已有实训，请继续现有会话。';
  return err.conflict(message, 'SESSION_ALREADY_EXISTS', { session_id: existing.id, status: existing.status });
}

export function createSession({ projectId, studentId, mode = 'training', managerId = null }) {
  const project = getProject(projectId);
  if (!project) throw err.notFound('项目不存在');
  if (project.status !== 'active') throw err.conflict('该项目当前不接受新的实训');
  if (!['training', 'assessment'].includes(mode)) throw err.invalid('实训模式无效，请选择训练或考核');
  const student = get("SELECT id FROM users WHERE id = ? AND role = 'student' AND status = 'active'", studentId);
  if (!student) throw err.notFound('学员不存在');
  return tx(() => {
    const existing = existingSession(projectId, studentId, mode);
    if (existing) throw duplicateSession(existing);
    const id = newId('ses');
    run(
      `INSERT INTO training_sessions (id, project_id, student_id, manager_id, mode, status, phase, created_at)
     VALUES (?, ?, ?, ?, ?, 'created', 'setup', ?)`,
      id, projectId, studentId, managerId, mode, nowIso(),
    );
    return getSession(id);
  });
}

export function deleteTrainingSession(sessionId, user, reason = '学员删除自行创建的训练') {
  return tx(() => {
    const session = get('SELECT * FROM training_sessions WHERE id = ?', sessionId);
    if (!session) throw err.notFound('实训会话不存在');
    if (user.role !== 'student' || session.student_id !== user.id || session.manager_id || session.mode !== 'training') {
      throw err.forbidden('只能删除本人自行创建的训练；考核和经理分配的会话需保留。', 'SESSION_DELETE_FORBIDDEN');
    }
    if (get('SELECT session_id FROM training_session_deletions WHERE session_id = ?', sessionId)) return { deleted: true };
    const busy = get(`SELECT 1 WHERE
      EXISTS (SELECT 1 FROM jobs WHERE session_id = ? AND status IN ('queued', 'running')) OR
      EXISTS (SELECT 1 FROM business_events WHERE session_id = ? AND status IN ('pending', 'processing')) OR
      EXISTS (SELECT 1 FROM agent_runs WHERE session_id = ? AND status = 'running')`, sessionId, sessionId, sessionId);
    if (busy) throw err.conflict('该训练仍有测试或 Agent 正在处理，请完成后再删除。', 'SESSION_DELETE_BUSY');
    run('INSERT INTO training_session_deletions (session_id, deleted_by, reason, deleted_at) VALUES (?, ?, ?, ?)',
      sessionId, user.id, reason, nowIso());
    recordAction(sessionId, user.id, 'TRAINING_DELETED', 'session', sessionId, { reason });
    return { deleted: true };
  });
}

function walkFiles(root, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(abs, rel));
    else if (entry.isFile()) out.push({ path: rel, abs });
  }
  return out;
}

export function seedWorkspace(sessionRow) {
  const project = getProject(sessionRow.project_id);
  const starterDir = path.join(config.scenarioRoot, project.scenario_key, 'starter');
  if (!fs.existsSync(starterDir)) throw err.internal(`场景模板缺失: ${starterDir}`);
  const files = walkFiles(starterDir).sort((a, b) => a.path.localeCompare(b.path));
  // 公开测试以受信任副本形式进入工作区（只读，执行时仍使用场景目录下的原件）
  const publicDir = path.join(config.scenarioRoot, project.scenario_key, 'tests', 'public');
  const publicFiles = fs.existsSync(publicDir)
    ? walkFiles(publicDir, 'tests/public').sort((a, b) => a.path.localeCompare(b.path))
    : [];
  const createdAt = nowIso();
  tx(() => {
    for (const file of [...files, ...publicFiles]) {
      const content = fs.readFileSync(file.abs, 'utf8');
      const ext = path.extname(file.path).toLowerCase();
      run(
        `INSERT INTO project_files
           (id, session_id, path, language, content, original_content, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        newId('fil'),
        sessionRow.id,
        file.path,
        LANG_BY_EXT[ext] ?? 'text',
        content,
        content,
        createdAt,
        createdAt,
      );
    }
  });
  return files.length + publicFiles.length;
}

export function startSession(sessionRow, actor) {
  return tx(() => {
    if (sessionRow.status === 'created') {
      const existing = existingSession(sessionRow.project_id, sessionRow.student_id, sessionRow.mode);
      if (existing && existing.id !== sessionRow.id) throw duplicateSession(existing);
    }
    const update = run(
      "UPDATE training_sessions SET status = 'running', phase = 'development', started_at = ? WHERE id = ? AND status = 'created'",
      nowIso(),
      sessionRow.id,
    );
    if (!update.changes) {
      throw err.conflict('实训已启动，请返回当前实训继续', 'SESSION_ALREADY_STARTED', { status: getSession(sessionRow.id)?.status });
    }
    const seeded = count('SELECT COUNT(*) AS c FROM project_files WHERE session_id = ?', sessionRow.id);
    if (!seeded) seedWorkspace(sessionRow);
    emitEvent({
      type: 'SESSION_STARTED',
      sessionId: sessionRow.id,
      payload: { student_id: sessionRow.student_id, actor_id: actor.id },
      dedupeKey: `SESSION_STARTED:${sessionRow.id}`,
    });
    recordAction(sessionRow.id, actor.id, 'SESSION_STARTED', 'session', sessionRow.id, {});
    return getSession(sessionRow.id);
  });
}

export function recordAction(sessionId, actorId, action, targetType = '', targetId = '', detail = {}) {
  run(
    `INSERT INTO student_actions (id, session_id, actor_id, action, target_type, target_id, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('act'),
    sessionId,
    actorId,
    action,
    targetType,
    targetId,
    JSON.stringify(detail),
    nowIso(),
  );
}

export function listActions(sessionId, limit = 100) {
  return all(
    'SELECT * FROM student_actions WHERE session_id = ? ORDER BY created_at ASC LIMIT ?',
    sessionId,
    limit,
  );
}

export function sessionProgress(sessionId) {
  const tickets = all('SELECT code, status, type FROM tickets WHERE session_id = ?', sessionId);
  const byStatus = {};
  for (const t of tickets) byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
  const projectId = getSession(sessionId)?.project_id;
  const templates = projectId ? getTemplates(projectId) : [];
  const requiredCodes = new Set(templates.filter(t => t.type !== 'delivery').map(t => t.code));
  for (const ticket of tickets) if (ticket.type !== 'delivery') requiredCodes.add(ticket.code);
  const required = requiredCodes.size;
  const doneRequired = tickets.filter((t) => t.type !== 'delivery' && (t.status === 'done' || t.status === 'archived')).length;
  const runs = get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'passed' THEN 1 ELSE 0 END) AS passed
       FROM test_runs WHERE session_id = ?`,
    sessionId,
  );
  const submissions = count('SELECT COUNT(*) AS c FROM code_submissions WHERE session_id = ?', sessionId);
  const files = count('SELECT COUNT(*) AS c FROM project_files WHERE session_id = ?', sessionId);
  const changed = count(
    `SELECT COUNT(*) AS c FROM project_files
      WHERE session_id = ? AND content <> original_content`,
    sessionId,
  );
  const events = listEvents(sessionId, 500);
  return {
    session_id: sessionId,
    tickets_total: tickets.length,
    tickets_by_status: byStatus,
    required_total: required,
    required_done: doneRequired,
    completion_percent: required === 0 ? 0 : Math.round((doneRequired / required) * 100),
    test_runs_total: Number(runs?.total ?? 0),
    test_runs_passed: Number(runs?.passed ?? 0),
    submissions_total: submissions,
    files_total: files,
    files_changed: changed,
    events_total: events.length,
    last_event_at: events.at(-1)?.created_at ?? null,
  };
}

export function setSessionPhase(sessionId, phase) {
  run('UPDATE training_sessions SET phase = ? WHERE id = ?', phase, sessionId);
}

export function completeSession(sessionId) {
  const now = nowIso();
  run(
    "UPDATE training_sessions SET status = 'completed', completed_at = ?, phase = 'evaluation' WHERE id = ?",
    now,
    sessionId,
  );
}
