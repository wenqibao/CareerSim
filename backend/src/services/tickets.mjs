// 工单与状态机（计划书 7.1）。状态流转只能由后端校验后发生，前端不得直接置为已完成。
import { all, count, get, run } from '../db/index.mjs';
import { newId, nowIso, safeJsonParse, toJson } from '../core/util.mjs';
import { err } from '../core/errors.mjs';

export const TICKET_STATUSES = ['pending', 'in_progress', 'in_review', 'accepting', 'rework', 'done', 'archived'];

// action -> {from: [...], to, roles: [...], label}
export const TRANSITIONS = {
  claim: { from: ['pending', 'rework'], to: 'in_progress', roles: ['student'], label: '学员领取/开始修复' },
  submit: { from: ['in_progress'], to: 'in_review', roles: ['student'], label: '提交代码快照' },
  start_acceptance: { from: ['in_review'], to: 'accepting', roles: ['system', 'manager'], label: 'QA 启动测试' },
  fail_acceptance: { from: ['accepting'], to: 'rework', roles: ['system'], label: '真实测试失败' },
  accept: { from: ['accepting'], to: 'done', roles: ['system'], label: '全部强制验收通过' },
  // 缺陷工单验收通过后，其父工单由返工闭环直接收敛，避免重复提交
  close_by_fix: { from: ['rework'], to: 'done', roles: ['system'], label: '缺陷修复闭环' },
  archive: { from: ['done'], to: 'archived', roles: ['system', 'manager'], label: '实训结束归档' },
};

export function mapTicket(row) {
  if (!row) return null;
  return {
    id: row.id,
    session_id: row.session_id,
    code: row.code,
    title: row.title,
    type: row.type,
    priority: row.priority,
    status: row.status,
    description: row.description,
    acceptance_criteria: safeJsonParse(row.acceptance_criteria, []),
    acceptance_suite: row.acceptance_suite,
    parent_ticket_id: row.parent_ticket_id,
    requirement_id: row.requirement_id,
    source_event_id: row.source_event_id,
    assignee_id: row.assignee_id,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    claimed_at: row.claimed_at,
    closed_at: row.closed_at,
    order_index: row.order_index,
  };
}

export function getTicket(id) {
  return mapTicket(get('SELECT * FROM tickets WHERE id = ?', id));
}

export function listTickets(sessionId) {
  return all('SELECT * FROM tickets WHERE session_id = ? ORDER BY order_index ASC, created_at ASC', sessionId).map(
    mapTicket,
  );
}

export function nextTicketCode(sessionId, type) {
  const prefix = { development: 'DEV', bug: 'BUG', change: 'CHG', special: 'SPC', delivery: 'DELIVER' }[type] ?? 'TSK';
  const row = get(
    "SELECT COUNT(*) AS c FROM tickets WHERE session_id = ? AND type = ?",
    sessionId,
    type,
  );
  const seq = String(Number(row?.c ?? 0) + 1).padStart(3, '0');
  return `${prefix}-${seq}`;
}

export function createTicket({
  sessionId,
  code = null,
  title,
  type,
  priority = 'P1',
  description,
  acceptanceCriteria = [],
  acceptanceSuite = 'baseline',
  parentTicketId = null,
  requirementId = null,
  sourceEventId = null,
  assigneeId = null,
  createdBy,
  orderIndex = 0,
  status = 'pending',
}) {
  if (!['pending', 'done'].includes(status)) throw err.invalid(`非法初始状态: ${status}`);
  if (!['development', 'bug', 'change', 'special', 'delivery'].includes(type)) {
    throw err.invalid(`非法工单类型: ${type}`);
  }
  if (code == null) code = nextTicketCode(sessionId, type);
  const existing = get('SELECT id FROM tickets WHERE session_id = ? AND code = ?', sessionId, code);
  if (existing) throw err.conflict(`工单编号已存在: ${code}`, 'TICKET_CODE_DUPLICATE');
  const id = newId('tkt');
  const now = nowIso();
  run(
    `INSERT INTO tickets
       (id, session_id, code, title, type, priority, status, description, acceptance_criteria, acceptance_suite,
        parent_ticket_id, requirement_id, source_event_id, assignee_id, created_by, created_at, updated_at,
        closed_at, order_index)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    sessionId,
    code,
    title,
    type,
    priority,
    status,
    description,
    toJson(acceptanceCriteria),
    acceptanceSuite,
    parentTicketId,
    requirementId,
    sourceEventId,
    assigneeId,
    createdBy,
    now,
    now,
    status === 'done' ? now : null,
    orderIndex,
  );
  return getTicket(id);
}

export function transitionTicket(ticketId, action, { role = 'system', actorId = 'system', reason = '' } = {}) {
  const ticket = getTicket(ticketId);
  if (!ticket) throw err.notFound('工单不存在');
  const rule = TRANSITIONS[action];
  if (!rule) throw err.invalid(`未知状态操作: ${action}`);
  if (!rule.from.includes(ticket.status)) {
    throw err.conflict(`当前状态 ${ticket.status} 不允许执行 ${action}`, 'TICKET_STATE_INVALID', {
      status: ticket.status,
      action,
      allowed_from: rule.from,
    });
  }
  if (!rule.roles.includes(role) && role !== 'system') {
    throw err.forbidden(`角色 ${role} 不可执行 ${action}`);
  }
  const now = nowIso();
  const claimedAt = action === 'claim' ? now : ticket.claimed_at;
  const closedAt = action === 'accept' ? now : ticket.closed_at;
  run(
    `UPDATE tickets SET status = ?, updated_at = ?, claimed_at = ?, closed_at = ? WHERE id = ?`,
    rule.to,
    now,
    claimedAt,
    closedAt,
    ticketId,
  );
  return { ticket: getTicket(ticketId), from: ticket.status, to: rule.to, action, reason, actorId };
}

export function setTicketStatus(ticketId, status, reason = '') {
  run('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?', status, nowIso(), ticketId);
  return getTicket(ticketId);
}

export function assignTicket(ticketId, assigneeId) {
  run('UPDATE tickets SET assignee_id = ?, updated_at = ? WHERE id = ?', assigneeId, nowIso(), ticketId);
  return getTicket(ticketId);
}

export function ticketsOfType(sessionId, type) {
  return listTickets(sessionId).filter((t) => t.type === type);
}

export function countByStatus(sessionId) {
  const rows = all('SELECT status, COUNT(*) AS c FROM tickets WHERE session_id = ? GROUP BY status', sessionId);
  const out = {};
  for (const row of rows) out[row.status] = Number(row.c);
  return out;
}

export function requiredTickets(sessionId) {
  return listTickets(sessionId).filter((t) => t.type !== 'delivery');
}

export function allRequiredDone(sessionId) {
  const required = requiredTickets(sessionId);
  if (required.length === 0) return false;
  return required.every((t) => t.status === 'done' || t.status === 'archived');
}

export function hasOpenTicketOfType(sessionId, type) {
  const row = get(
    "SELECT COUNT(*) AS c FROM tickets WHERE session_id = ? AND type = ? AND status NOT IN ('done','archived')",
    sessionId,
    type,
  );
  return Number(row?.c ?? 0) > 0;
}

export function latestReworkTicket(sessionId) {
  const rows = all(
    "SELECT * FROM tickets WHERE session_id = ? AND status = 'rework' ORDER BY updated_at DESC LIMIT 1",
    sessionId,
  );
  return mapTicket(rows[0] ?? null);
}

export function sessionTicketStats(sessionId) {
  return {
    total: count('SELECT COUNT(*) AS c FROM tickets WHERE session_id = ?', sessionId),
    open: count(
      "SELECT COUNT(*) AS c FROM tickets WHERE session_id = ? AND status NOT IN ('done','archived')",
      sessionId,
    ),
    rework: count("SELECT COUNT(*) AS c FROM tickets WHERE session_id = ? AND status = 'rework'", sessionId),
    done: count("SELECT COUNT(*) AS c FROM tickets WHERE session_id = ? AND status = 'done'", sessionId),
  };
}
