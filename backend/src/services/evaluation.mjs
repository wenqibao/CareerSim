// 岗位能力评价：规则引擎依据真实证据计算，缺证据维度标记未评估（不填 0，不编造）。
// 规则版本与公式见 docs/EVALUATION_RULES.md，任何调整必须升版本并同步合同。
import { all, get } from '../db/index.mjs';
import { config } from '../config.mjs';
import { safeJsonParse } from '../core/util.mjs';
import { listTickets } from './tickets.mjs';
import { listSubmissions, submissionSnapshot } from './submissions.mjs';
import { listTestRunsForSession, listTestResults } from '../testing/executor.mjs';
import { buildTrainingRecommendations } from './training-recommendations.mjs';

export const DIMENSIONS = [
  { key: 'requirement_understanding', name: '需求理解', weight: 15 },
  { key: 'code_development', name: '代码开发', weight: 20 },
  { key: 'fault_diagnosis', name: '故障诊断', weight: 20 },
  { key: 'test_validation', name: '测试验证', weight: 25 },
  { key: 'ai_collaboration', name: 'AI协同与辨析', weight: 10 },
  { key: 'engineering_norms', name: '工程规范', weight: 10 },
];

const clampScore = (value) => Math.max(0, Math.min(100, Math.round(value)));

function dim(key, score, evidence) {
  const meta = DIMENSIONS.find((d) => d.key === key);
  const evaluated = score !== null && Number.isFinite(score);
  return {
    key,
    name: meta.name,
    weight: meta.weight,
    score: evaluated ? clampScore(score) : null,
    evaluated,
    evidence,
  };
}

export function evaluateSession(sessionId) {
  const session = get('SELECT * FROM active_training_sessions WHERE id = ?', sessionId);
  if (!session) return null;

  const tickets = listTickets(sessionId);
  const submissions = listSubmissions(sessionId);
  const runs = listTestRunsForSession(sessionId);
  const actions = all('SELECT * FROM student_actions WHERE session_id = ? ORDER BY created_at ASC', sessionId);
  const messages = all(
    "SELECT * FROM agent_messages WHERE session_id = ? AND agent = 'mentor' AND role = 'agent' ORDER BY created_at ASC",
    sessionId,
  );

  const required = tickets.filter((t) => t.type !== 'delivery');
  const doneRequired = required.filter((t) => t.status === 'done' || t.status === 'archived');
  const bugTickets = tickets.filter((t) => t.type === 'bug');
  const bugsClosed = bugTickets.filter((t) => t.status === 'done' || t.status === 'archived');
  const studentRuns = runs.filter((r) => r.kind === 'public');
  const submissionRuns = runs.filter((r) => r.kind === 'submission');
  const acceptedRuns = submissionRuns.filter((r) => r.status === 'passed');
  const acceptedSubmission = submissions.find((s) => s.status === 'accepted');

  // 1. 需求理解：必需工单完成率 + 需求变更是否落地
  let reqScore = null;
  if (required.length > 0) {
    reqScore = (doneRequired.length / required.length) * 100;
    const changeTickets = tickets.filter((t) => t.type === 'change');
    if (changeTickets.length > 0 && changeTickets.every((t) => t.status === 'done')) {
      reqScore = Math.min(100, reqScore + 5);
    }
  }

  // 2. 代码开发：最终验收快照的隐藏用例通过率
  let codeScore = null;
  let codeEvidence = [];
  if (acceptedSubmission) {
    const acceptedRun = submissionRuns.find((r) => r.submission_id === acceptedSubmission.id && r.status !== 'infra_error');
    if (acceptedRun) {
      const rate = acceptedRun.total > 0 ? acceptedRun.passed / acceptedRun.total : 0;
      codeScore = rate * 100;
      codeEvidence = [acceptedRun.id, acceptedSubmission.id];
    }
  }

  // 3. 故障诊断：缺陷工单闭环率 + 定位轮次（失败后仍能修复）
  let diagScore = null;
  let diagEvidence = [];
  if (bugTickets.length > 0) {
    diagScore = (bugsClosed.length / bugTickets.length) * 100;
    diagEvidence = bugTickets.map((t) => t.code);
  } else if (submissionRuns.length > 0 && acceptedRuns.length > 0) {
    // 无缺陷但一次通过：有证据说明未被缺陷阻塞，但仍无诊断证据 → 未评估
    diagScore = null;
  }

  // 4. 测试验证：自测执行 + 有效测试设计（提交前有真实自测、验收通过）
  let testScore = null;
  if (runs.length > 0) {
    const selfTestFactor = Math.min(1, studentRuns.length / 2);
    const passRatio = submissionRuns.length > 0 ? acceptedRuns.length / submissionRuns.length : 0;
    testScore = 100 * (0.5 * selfTestFactor + 0.5 * passRatio);
  }

  // 5. AI 协同：求助分级使用 + 求助后是否形成修复闭环
  let aiScore = null;
  if (messages.length > 0) {
    const hintLevels = new Set(
      messages.map((m) => safeJsonParse(m.meta, {})?.hint_level).filter(Boolean),
    );
    const hintAt = messages[0].created_at;
    const fixedAfterHint = doneRequired.some((t) => t.closed_at && t.closed_at >= hintAt);
    aiScore = 50 + (hintLevels.size > 0 ? 20 : 0) + (fixedAfterHint ? 30 : 0);
  }

  // 6. 工程规范：提交说明质量 + 变更范围控制 + 无违规尝试
  let normScore = null;
  if (submissions.length > 0) {
    const originals = new Map(
      all('SELECT path, original_content FROM project_files WHERE session_id = ?', sessionId).map((row) => [
        row.path,
        row.original_content,
      ]),
    );
    const summaries = submissions.filter((s) => s.summary && s.summary.trim().length >= 20);
    const scopes = submissions.map((s) => {
      const files = submissionSnapshot(s.id) ?? [];
      // 只统计"与初始版本不同"的业务文件，测试资产不计入变更范围
      return files.filter(
        (f) => !f.path.startsWith('tests/') && originals.get(f.path) !== f.content,
      ).length;
    });
    const scopedOk = scopes.filter((n) => n <= 4).length;
    const violations = actions.filter((a) => a.action === 'FORBIDDEN_ATTEMPT').length;
    normScore =
      (summaries.length / submissions.length) * 40 +
      (scopedOk / submissions.length) * 40 +
      (violations === 0 ? 20 : 0);
  }

  const dims = [
    dim('requirement_understanding', reqScore, required.map((t) => t.code)),
    dim('code_development', codeScore, codeEvidence),
    dim('fault_diagnosis', diagScore, diagEvidence),
    dim('test_validation', testScore, runs.slice(0, 10).map((r) => r.id)),
    dim('ai_collaboration', aiScore, messages.slice(0, 10).map((m) => m.id)),
    dim('engineering_norms', normScore, submissions.map((s) => s.id)),
  ];

  const evaluated = dims.filter((d) => d.evaluated);
  const weightSum = evaluated.reduce((acc, d) => acc + d.weight, 0);
  const weighted = evaluated.reduce((acc, d) => acc + (d.score * d.weight) / 100, 0);
  const total = weightSum > 0 ? Math.round((weighted / weightSum) * 1000) / 10 : null;

  return {
    session_id: sessionId,
    student_id: session.student_id,
    rules_version: config.rulesVersion,
    dimensions: dims,
    coverage: {
      evaluated: evaluated.length,
      total: dims.length,
      percent: Math.round((evaluated.length / dims.length) * 100),
      weight_evaluated: weightSum,
    },
    total_score: total,
    evidence_summary: {
      tickets_total: tickets.length,
      tickets_done: doneRequired.length,
      bug_tickets: bugTickets.length,
      bugs_closed: bugsClosed.length,
      submissions: submissions.length,
      test_runs: runs.length,
      self_test_runs: studentRuns.length,
      mentor_messages: messages.length,
    },
    generated_at: new Date().toISOString(),
  };
}

export function buildReportSummary(evaluation) {
  const parts = [];
  const strong = evaluation.dimensions.filter((d) => d.evaluated && d.score >= 80).map((d) => d.name);
  const weak = evaluation.dimensions.filter((d) => d.evaluated && d.score < 60).map((d) => d.name);
  const missing = evaluation.dimensions.filter((d) => !d.evaluated).map((d) => d.name);
  parts.push(
    evaluation.total_score === null
      ? '本次会话尚无可计算的完整证据，总评未生成。'
      : `综合得分 ${evaluation.total_score}（覆盖 ${evaluation.coverage.evaluated}/${evaluation.coverage.total} 个维度，权重覆盖 ${evaluation.coverage.weight_evaluated}%）。`,
  );
  if (strong.length) parts.push(`优势维度：${strong.join('、')}。`);
  if (weak.length) parts.push(`待提升维度：${weak.join('、')}。`);
  if (missing.length) parts.push(`未评估维度（缺少证据）：${missing.join('、')}。`);
  parts.push('本报告仅作为岗位实训辅助评价，不构成正式职业资格结论。');
  return parts.join('');
}

export function latestReport(sessionId) {
  const row = get(
    'SELECT * FROM evaluation_reports WHERE session_id = ? ORDER BY created_at DESC LIMIT 1',
    sessionId,
  );
  if (!row) return null;
  return {
    id: row.id,
    session_id: row.session_id,
    student_id: row.student_id,
    rules_version: row.rules_version,
    scores: safeJsonParse(row.scores, {}),
    coverage: safeJsonParse(row.coverage, {}),
    evidence: safeJsonParse(row.evidence, {}),
    summary: row.summary,
    created_at: row.created_at,
  };
}

export function listReportsForStudent(studentId) {
  return all(
    'SELECT r.* FROM evaluation_reports r JOIN active_training_sessions s ON s.id = r.session_id WHERE r.student_id = ? ORDER BY r.created_at DESC',
    studentId,
  ).map((row) => ({
    id: row.id,
    session_id: row.session_id,
    rules_version: row.rules_version,
    total_score: safeJsonParse(row.scores, {})?.total_score ?? null,
    coverage: safeJsonParse(row.coverage, {}),
    summary: row.summary,
    created_at: row.created_at,
  }));
}

export function latestProfileForStudent(studentId) {
  return get(`SELECT p.* FROM skill_profiles p WHERE p.student_id = ? AND
    (p.session_id IS NULL OR EXISTS (SELECT 1 FROM active_training_sessions s WHERE s.id = p.session_id))
    ORDER BY p.updated_at DESC, p.version DESC LIMIT 1`, studentId);
}

export function sessionRecommendations(sessionId, evaluation, report = latestReport(sessionId)) {
  const project = get('SELECT p.scenario_key FROM active_training_sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?', sessionId);
  const dimensions = report ? DIMENSIONS.map(dimension => ({
    ...dimension, score: report.scores[dimension.key]?.score ?? null, evaluated: Boolean(report.scores[dimension.key]?.evaluated),
  })) : evaluation.dimensions;
  return buildTrainingRecommendations(dimensions, report?.evidence ?? evaluation.evidence_summary, project?.scenario_key);
}

export function evaluationDetails(sessionId) {
  const evaluation = evaluateSession(sessionId);
  const report = latestReport(sessionId);
  return {
    evaluation,
    report,
    recommendations: report ? sessionRecommendations(sessionId, evaluation, report) : [],
    summary_preview: report ? report.summary : buildReportSummary(evaluation),
    rules_version: evaluation.rules_version,
  };
}

export { listTestResults };
