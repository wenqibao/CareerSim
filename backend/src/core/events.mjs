// 轻量事件总线 + 持久化事件表（计划书 6.2）。
// 特性：唯一 dedupe_key 幂等、状态机 pending→processing→done/failed、失败重试上限、
// 事件→Agent 运行的可回溯关联、空闲检测（供端到端自测使用）。
import { all, get, run } from '../db/index.mjs';
import { newId, nowIso, safeJsonParse, toJson, truncate } from './util.mjs';

export const EVENT_TYPES = [
  'SESSION_STARTED',
  'TICKET_ASSIGNED',
  'STUDENT_HELP_REQUESTED',
  'CODE_SUBMITTED',
  'TEST_FAILED',
  'BUG_CREATED',
  'TICKET_ACCEPTED',
  'REQUIREMENT_CHANGE_READY',
  'REQUIREMENT_CHANGED',
  'TRAINING_COMPLETED',
  'PROFILE_UPDATED',
];

const handlers = new Map();
const MAX_ATTEMPTS = 3;

export function registerHandler(type, handler) {
  handlers.set(type, handler);
}

export function emitEvent({
  type,
  sessionId = null,
  ticketId = null,
  payload = {},
  dedupeKey = null,
  parentEventId = null,
  jobId = null,
}) {
  if (!EVENT_TYPES.includes(type)) {
    throw new Error(`unregistered event type: ${type}`);
  }
  const id = newId('evt');
  const createdAt = nowIso();
  const res = run(
    `INSERT OR IGNORE INTO business_events
       (id, type, session_id, ticket_id, payload, status, attempts, dedupe_key, parent_event_id, job_id, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
    id,
    type,
    sessionId,
    ticketId,
    toJson(payload),
    dedupeKey,
    parentEventId,
    jobId,
    createdAt,
  );
  if (Number(res.changes) === 0 && dedupeKey) {
    const existing = get('SELECT * FROM business_events WHERE dedupe_key = ?', dedupeKey);
    return { id: existing?.id ?? null, deduped: true };
  }
  scheduleTick();
  return { id, deduped: false };
}

export function getEvent(id) {
  const row = get('SELECT * FROM business_events WHERE id = ?', id);
  return row ? mapEvent(row) : null;
}

export function listEvents(sessionId, limit = 200) {
  const rows = all(
    'SELECT * FROM business_events WHERE session_id = ? ORDER BY created_at ASC LIMIT ?',
    sessionId,
    limit,
  );
  return rows.map(mapEvent);
}

export function mapEvent(row) {
  return {
    id: row.id,
    type: row.type,
    session_id: row.session_id,
    ticket_id: row.ticket_id,
    payload: safeJsonParse(row.payload, {}),
    status: row.status,
    attempts: row.attempts,
    parent_event_id: row.parent_event_id,
    job_id: row.job_id,
    error: row.error,
    created_at: row.created_at,
    processed_at: row.processed_at,
  };
}

let running = false;
let scheduled = false;
let idleWaiters = [];

function scheduleTick() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    void tick();
  }, 0);
}

async function tick() {
  if (running) return;
  running = true;
  try {
    for (let guard = 0; guard < 1000; guard += 1) {
      const ev = get("SELECT * FROM business_events WHERE status = 'pending' ORDER BY created_at ASC LIMIT 1");
      if (!ev) break;
      await processEvent(ev);
    }
  } finally {
    running = false;
    checkIdle();
    if (get("SELECT 1 AS x FROM business_events WHERE status = 'pending' LIMIT 1")) scheduleTick();
  }
}

async function processEvent(ev) {
  const handler = handlers.get(ev.type);
  const startedAt = nowIso();
  run("UPDATE business_events SET status = 'processing', attempts = attempts + 1 WHERE id = ?", ev.id);
  if (ev.job_id) {
    run(
      "UPDATE jobs SET status = 'running', updated_at = ? WHERE id = ? AND status IN ('queued','running')",
      startedAt,
      ev.job_id,
    );
  }
  try {
    if (!handler) throw new Error(`no handler registered for ${ev.type}`);
    const payload = safeJsonParse(ev.payload, {});
    await handler({ event: { ...ev, payload }, payload });
    run(
      "UPDATE business_events SET status = 'done', processed_at = ?, error = NULL WHERE id = ?",
      nowIso(),
      ev.id,
    );
    if (ev.job_id) {
      run(
        "UPDATE jobs SET status = 'succeeded', updated_at = ?, finished_at = ? WHERE id = ? AND status <> 'failed'",
        nowIso(),
        nowIso(),
        ev.job_id,
      );
    }
  } catch (error) {
    const attempts = Number(ev.attempts) + 1;
    const message = truncate(error?.stack || String(error), 2000);
    if (attempts >= MAX_ATTEMPTS) {
      run("UPDATE business_events SET status = 'failed', error = ?, processed_at = ? WHERE id = ?", message, nowIso(), ev.id);
      if (ev.job_id) {
        run(
          "UPDATE jobs SET status = 'failed', error = ?, updated_at = ?, finished_at = ? WHERE id = ?",
          truncate(error?.message || String(error), 500),
          nowIso(),
          nowIso(),
          ev.job_id,
        );
      }
    } else {
      run("UPDATE business_events SET status = 'pending', error = ? WHERE id = ?", message, ev.id);
    }
  }
}

function checkIdle() {
  if (running) return;
  const pending = get(
    "SELECT 1 AS x FROM business_events WHERE status IN ('pending','processing') LIMIT 1",
  );
  if (pending) return;
  const waiters = idleWaiters;
  idleWaiters = [];
  for (const resolve of waiters) resolve(true);
}

// 等待事件队列排空（端到端自测/联调脚本使用，不作为业务接口）
export function waitForIdle({ timeoutMs = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      idleWaiters = idleWaiters.filter((fn) => fn !== done);
      resolve(false);
    }, timeoutMs);
    function done() {
      clearTimeout(timer);
      resolve(true);
    }
    idleWaiters.push(done);
    scheduleTick();
    checkIdle();
  });
}

export function pendingCount() {
  const row = get("SELECT COUNT(*) AS c FROM business_events WHERE status IN ('pending','processing')");
  return Number(row?.c ?? 0);
}

// 启动调度：恢复上次进程遗留的事件（processing → pending），并周期性兜底扫描。
export function startDispatcher() {
  const stale = get("SELECT COUNT(*) AS c FROM business_events WHERE status = 'processing'");
  if (Number(stale?.c ?? 0) > 0) {
    run("UPDATE business_events SET status = 'pending' WHERE status = 'processing'");
  }
  const timer = setInterval(() => {
    if (pendingCount() > 0 && !running) scheduleTick();
  }, 2000);
  if (typeof timer.unref === 'function') timer.unref();
  scheduleTick();
  return timer;
}
