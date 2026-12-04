// 提交：把工作区冻结为不可变快照，触发 QA 真实测试（CODE_SUBMITTED）。
import { all, get, run, tx } from '../db/index.mjs';
import { newId, nowIso, safeJsonParse, toJson } from '../core/util.mjs';
import { err } from '../core/errors.mjs';
import { emitEvent } from '../core/events.mjs';
import { snapshotWorkspace, workspaceVersion } from './files.mjs';
import { getTicket, transitionTicket } from './tickets.mjs';
import { createJob } from './jobs.mjs';
import { recordAction } from './sessions.mjs';

export function mapSubmission(row) {
  if (!row) return null;
  return {
    id: row.id,
    session_id: row.session_id,
    ticket_id: row.ticket_id,
    workspace_version: row.workspace_version,
    summary: row.summary,
    status: row.status,
    test_run_id: row.test_run_id,
    attempt: row.attempt,
    created_at: row.created_at,
  };
}

export function getSubmission(id) {
  return mapSubmission(get('SELECT * FROM code_submissions WHERE id = ?', id));
}

export function listSubmissions(sessionId) {
  return all('SELECT * FROM code_submissions WHERE session_id = ? ORDER BY created_at DESC', sessionId).map(
    mapSubmission,
  );
}

export function submissionSnapshot(id) {
  const row = get('SELECT * FROM code_submissions WHERE id = ?', id);
  if (!row) return null;
  return safeJsonParse(row.snapshot, []);
}

export function createSubmission({ session, ticketId, summary, user, jobId = null }) {
  const ticket = getTicket(ticketId);
  if (!ticket) throw err.notFound('工单不存在');
  if (ticket.session_id !== session.id) throw err.forbidden('工单不属于该会话');
  if (ticket.status !== 'in_progress') {
    throw err.conflict(`当前工单状态 ${ticket.status} 不可提交`, 'TICKET_STATE_INVALID', {
      status: ticket.status,
      required: 'in_progress',
    });
  }
  if (ticket.assignee_id && ticket.assignee_id !== user.id) throw err.forbidden('该工单已指派给其他学员');
  const text = String(summary ?? '').trim();
  if (text.length < 4) throw err.invalid('提交说明过短（至少 4 个字符）', 'VALIDATION_FAILED');
  if (text.length > 500) throw err.invalid('提交说明过长（最多 500 个字符）');

  const snapshot = snapshotWorkspace(session.id);
  if (snapshot.length === 0) throw err.conflict('工作区为空，无法提交');
  const version = workspaceVersion(session.id);
  const attempt =
    Number(
      all('SELECT COUNT(*) AS c FROM code_submissions WHERE session_id = ? AND ticket_id = ?', session.id, ticketId)[0]
        ?.c ?? 0,
    ) + 1;

  let submissionId;
  tx(() => {
    submissionId = newId('sub');
    run(
      `INSERT INTO code_submissions
         (id, session_id, ticket_id, workspace_version, summary, snapshot, status, attempt, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'submitted', ?, ?)`,
      submissionId,
      session.id,
      ticketId,
      version,
      text,
      toJson(snapshot),
      attempt,
      nowIso(),
    );
    transitionTicket(ticketId, 'submit', {
      role: 'student',
      actorId: user.id,
      reason: '学员提交代码快照',
    });
  });

  const ticketRow = getTicket(ticketId);
  recordAction(session.id, user.id, 'CODE_SUBMITTED', 'submission', submissionId, {
    ticket_id: ticketId,
    ticket_code: ticketRow.code,
    attempt,
    workspace_version: version,
    files: snapshot.length,
  });

  const job = jobId ?? createJob({ type: 'CODE_SUBMISSION', sessionId: session.id, refType: 'submission', refId: submissionId });
  emitEvent({
    type: 'CODE_SUBMITTED',
    sessionId: session.id,
    ticketId,
    payload: { submission_id: submissionId, ticket_id: ticketId, attempt },
    dedupeKey: `CODE_SUBMITTED:${submissionId}`,
    jobId: job,
  });
  return { submission: getSubmission(submissionId), job_id: job, snapshot_files: snapshot.length };
}

export function attachTestRun(submissionId, runId) {
  run('UPDATE code_submissions SET test_run_id = ? WHERE id = ?', runId, submissionId);
}

export function setSubmissionStatus(submissionId, status) {
  run('UPDATE code_submissions SET status = ? WHERE id = ?', status, submissionId);
  return getSubmission(submissionId);
}

export function latestSubmission(sessionId) {
  return mapSubmission(
    get('SELECT * FROM code_submissions WHERE session_id = ? ORDER BY created_at DESC LIMIT 1', sessionId),
  );
}

export function successfulSubmissionCount(sessionId) {
  const row = get(
    "SELECT COUNT(*) AS c FROM code_submissions WHERE session_id = ? AND status = 'accepted'",
    sessionId,
  );
  return Number(row?.c ?? 0);
}
