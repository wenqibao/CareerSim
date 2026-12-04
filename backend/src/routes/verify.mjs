// 验证：公开测试运行、提交验收、异步任务查询。
import { get } from '../db/index.mjs';
import { err } from '../core/errors.mjs';
import { requireUser } from '../core/auth.mjs';
import { redactDeep } from '../core/redaction.mjs';
import { config } from '../config.mjs';
import { requireSession, recordAction } from '../services/sessions.mjs';
import { listSubmissions, createSubmission, getSubmission, mapSubmission } from '../services/submissions.mjs';
import { createJob, getJob, updateJob } from '../services/jobs.mjs';
import { runTests, getTestRun, listTestRunsForSession } from '../testing/executor.mjs';

export const verifyRoutes = [
  {
    method: 'POST',
    path: '/sessions/:id/test-runs',
    summary: '运行公开测试（202 + job_id）',
    tags: ['验证'],
    auth: true,
    body: { suite: 'public' },
    status: 202,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      if (user.role !== 'student') throw err.forbidden('公开测试由学员发起，经理请通过质量验收查看记录');
      const suite = String(ctx.body.suite ?? 'public');
      if (suite !== 'public') throw err.forbidden('学员不可运行隐藏验收套件');
      const last = get(
        "SELECT created_at FROM test_runs WHERE session_id = ? AND kind = 'public' ORDER BY created_at DESC LIMIT 1",
        session.id,
      );
      if (last && Date.now() - new Date(last.created_at).getTime() < config.testing.publicCooldownMs) {
        throw err.conflict('测试运行过于频繁，请稍候', 'TEST_RUN_THROTTLED');
      }
      const job = createJob({ type: 'PUBLIC_TEST', sessionId: session.id, refType: 'session', refId: session.id });
      recordAction(session.id, user.id, 'TEST_RUN_REQUESTED', 'session', session.id, { suite });
      setImmediate(async () => {
        updateJob(job, { status: 'running' });
        try {
          const runRow = await runTests({
            sessionId: session.id,
            suite: 'public',
            kind: 'public',
            createdBy: user.id,
          });
          updateJob(job, {
            status: 'succeeded',
            result: {
              run_id: runRow.id,
              status: runRow.status,
              total: runRow.total,
              passed: runRow.passed,
              failed: runRow.failed,
            },
          });
        } catch (error) {
          process.stderr.write(`[public-test] ${error?.stack ?? error}\n`);
          updateJob(job, { status: 'failed', error: error.message });
        }
      });
      return ctx.accepted({ job_id: job, status: 'queued', poll: `${config.apiPrefix}/jobs/${job}` });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/test-runs',
    summary: '会话测试记录',
    tags: ['验证'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      const runs = listTestRunsForSession(session.id);
      const payload = user.role === 'student' ? redactDeep(runs.map((r) => ({ ...r, output_excerpt: '' })), session.id) : runs;
      return ctx.ok({ runs: payload });
    },
  },
  {
    method: 'GET',
    path: '/test-runs/:id',
    summary: '测试详情（学员侧隐藏用例脱敏）',
    tags: ['验证'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const runRow = getTestRun(ctx.params.id);
      if (!runRow) throw err.notFound('测试运行不存在');
      const session = requireSession(runRow.session_id, user);
      const full = user.role !== 'student';
      const detail = getTestRun(runRow.id, { maskHidden: !full });
      if (!full) detail.output_excerpt = '';
      const run = full ? detail : redactDeep(detail, session.id);
      return ctx.ok({ run });
    },
  },
  {
    method: 'POST',
    path: '/sessions/:id/submissions',
    summary: '提交代码快照并触发真实验收（202 + job_id）',
    tags: ['验证'],
    auth: true,
    body: { ticket_id: 'string', summary: 'string' },
    status: 202,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      if (user.role !== 'student') throw err.forbidden('经理端不得代学员提交');
      const ticketId = String(ctx.requireBody('ticket_id'));
      const summary = String(ctx.requireBody('summary'));
      const result = createSubmission({ session, ticketId, summary, user });
      return ctx.accepted({
        submission: result.submission,
        job_id: result.job_id,
        poll: `${config.apiPrefix}/jobs/${result.job_id}`,
      });
    },
  },
  {
    method: 'GET',
    path: '/sessions/:id/submissions',
    summary: '提交记录',
    tags: ['验证'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const session = requireSession(ctx.params.id, user);
      return ctx.ok({ submissions: listSubmissions(session.id) });
    },
  },
  {
    method: 'GET',
    path: '/jobs/:id',
    summary: '异步任务状态',
    tags: ['验证'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const user = requireUser(ctx);
      const job = getJob(ctx.params.id);
      if (!job) throw err.notFound('任务不存在');
      if (job.session_id) requireSession(job.session_id, user);
      return ctx.ok({ job });
    },
  },
];

export { getSubmission, mapSubmission };
