// 真实测试执行器：隔离目录 + Node 权限模型 + 超时/输出限额 + TAP 解析。
// 关键约束：
//  - 学员代码在临时运行目录执行，不接触项目数据库与真实密钥；
//  - 子进程环境变量白名单，不传递 LLM/数据库凭据；
//  - 子进程 stdio 走文件句柄（不使用管道），符合宿主机沙箱限制；
//  - 隐藏测试文件位于工作区之外，执行时注入，任何学员接口都不返回其内容。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { config } from '../config.mjs';
import { newId, nowIso, truncate } from '../core/util.mjs';
import { all, get, run, tx } from '../db/index.mjs';
import { snapshotWorkspace, materializeFiles, safeRelativePath } from '../services/files.mjs';
import { submissionSnapshot, attachTestRun } from '../services/submissions.mjs';
import { parseTap, summarize } from './tap.mjs';

export const SUITES = {
  public: { hidden: false, label: '公开测试' },
  race: { hidden: true, label: '基线隐藏验收：异步竞态' },
  errors: { hidden: true, label: '基线隐藏验收：错误处理' },
  change: { hidden: true, label: '变更隐藏验收：最近查询记录' },
};

function listTestFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.test.js'))
    .sort()
    .map((name) => ({ name, abs: path.join(dir, name) }));
}

export function suiteSource(suite) {
  if (!SUITES[suite]) throw new Error(`unknown suite ${suite}`);
  if (suite === 'public') {
    const dir = path.join(config.scenarioRoot, config.scenarioKey, 'tests', 'public');
    return { suite, dir, prefix: 'tests/public', hidden: false, files: listTestFiles(dir) };
  }
  const dir = path.join(config.hiddenRoot, config.scenarioKey, suite);
  return { suite, dir, prefix: `__hidden__/${suite}`, hidden: true, files: listTestFiles(dir) };
}

export function mapTestRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    session_id: row.session_id,
    ticket_id: row.ticket_id,
    submission_id: row.submission_id,
    kind: row.kind,
    suite: row.suite,
    status: row.status,
    total: row.total,
    passed: row.passed,
    failed: row.failed,
    duration_ms: row.duration_ms,
    output_excerpt: row.output_excerpt,
    error_kind: row.error_kind,
    workspace_version: row.workspace_version,
    started_at: row.started_at,
    finished_at: row.finished_at,
    created_at: row.created_at,
    created_by: row.created_by,
  };
}

export function listTestResults(runId) {
  return all('SELECT * FROM test_results WHERE run_id = ? ORDER BY suite ASC, case_name ASC', runId).map((row) => ({
    id: row.id,
    run_id: row.run_id,
    suite: row.suite,
    case_name: row.case_name,
    status: row.status,
    duration_ms: row.duration_ms,
    message: row.message,
    hidden: Boolean(row.hidden),
  }));
}

export function getTestRun(id, { maskHidden = false } = {}) {
  const run_ = mapTestRun(get('SELECT * FROM test_runs WHERE id = ?', id));
  if (!run_) return null;
  let results = listTestResults(id);
  if (maskHidden) {
    results = results.map((r, index) => ({
      ...r,
      case_name: r.hidden ? `hidden_case_#${index + 1}` : r.case_name,
      message: r.hidden ? '' : r.message,
    }));
  }
  return { ...run_, results };
}

export function listTestRunsForSession(sessionId) {
  return all('SELECT * FROM test_runs WHERE session_id = ? ORDER BY created_at DESC', sessionId).map(mapTestRun);
}

function safeEnv() {
  const allow = ['PATH', 'Path', 'SystemRoot', 'windir', 'TEMP', 'TMP', 'ComSpec', 'PATHEXT'];
  const env = {};
  for (const key of allow) if (process.env[key]) env[key] = process.env[key];
  env.NODE_ENV = 'test';
  env.NO_COLOR = '1';
  return env;
}

function runNodeTestFile({ runDir, wsDir, tmpDir, file, code, timeoutMs, outFile }) {
  return new Promise((resolve) => {
    const fd = fs.openSync(outFile, 'w');
    const args = [
      '--permission',
      `--allow-fs-read=${runDir}`,
      `--allow-fs-write=${tmpDir}`,
      '--test-reporter=tap',
      '--no-warnings',
    ];
    if (code != null) {
      // 注入模式：隐藏用例不落盘，通过 -e 传入（学员目录内不存在隐藏用例文件）
      args.push('--input-type=module', '-e', code);
    } else {
      args.push(file);
    }
    let child;
    try {
      child = spawn(process.execPath, args, {
        cwd: wsDir,
        env: safeEnv(),
        stdio: ['ignore', fd, fd],
        windowsHide: true,
      });
    } catch (error) {
      fs.closeSync(fd);
      resolve({ spawnError: error });
      return;
    }
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
      resolve({ spawnError: error });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
      let output = '';
      try {
        output = fs.readFileSync(outFile, 'utf8');
      } catch {
        output = '';
      }
      resolve({ code, killed, output });
    });
  });
}

export async function runTests({
  sessionId,
  ticketId = null,
  submissionId = null,
  suite,
  kind,
  createdBy = 'system',
}) {
  const source = suiteSource(suite);
  const runId = newId('trn');
  const createdAt = nowIso();
  const sourceFiles = submissionId ? submissionSnapshot(submissionId) : snapshotWorkspace(sessionId);
  run(
    `INSERT INTO test_runs
       (id, session_id, ticket_id, submission_id, kind, suite, status, workspace_version, created_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?)`,
    runId,
    sessionId,
    ticketId,
    submissionId,
    kind,
    suite,
    null,
    createdAt,
    createdBy,
  );
  if (submissionId) attachTestRun(submissionId, runId);

  const runDir = path.join(config.runsDir, runId);
  const wsDir = path.join(runDir, 'ws');
  const tmpDir = path.join(runDir, 'tmp');
  const startedAt = nowIso();
  run("UPDATE test_runs SET status = 'running', started_at = ? WHERE id = ?", startedAt, runId);

  const collected = [];
  let infraError = null;
  let timedOut = false;
  const outputs = [];

  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.mkdirSync(wsDir, { recursive: true });
    materializeFiles(sourceFiles, wsDir);
    if (source.files.length === 0) {
      infraError = `测试套件缺失: ${source.dir}`;
    } else {
      for (const file of source.files) {
        const rel = `${source.prefix}/${file.name}`;
        const outFile = path.join(runDir, `tap-${file.name}.txt`);
        let result;
        let label = rel;

        if (source.hidden) {
          // 隐藏用例默认不落盘：改写为绝对 file URL 后通过 -e 注入
          const raw = fs.readFileSync(file.abs, 'utf8');
          const wsUrl = pathToFileURL(wsDir).href;
          const rewritten = raw.replace(/(['"])\.\.\/\.\.\/src\//g, `$1${wsUrl}/src/`);
          if (rewritten.includes(wsUrl)) {
            const code = `process.argv = ['node'];\n${rewritten}`;
            label = `${rel}（注入模式，不落盘）`;
            result = await runNodeTestFile({
              runDir,
              wsDir,
              tmpDir,
              code,
              timeoutMs: config.testing.timeoutMs,
              outFile,
            });
          } else {
            // 相对引用未匹配时回退到落盘模式，避免静默失效
            const dest = path.join(wsDir, safeRelativePath(rel));
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(file.abs, dest);
            label = `${rel}（落盘回退）`;
            result = await runNodeTestFile({
              runDir,
              wsDir,
              tmpDir,
              file: safeRelativePath(rel),
              timeoutMs: config.testing.timeoutMs,
              outFile,
            });
          }
        } else {
          const dest = path.join(wsDir, safeRelativePath(rel));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(file.abs, dest);
          result = await runNodeTestFile({
            runDir,
            wsDir,
            tmpDir,
            file: safeRelativePath(rel),
            timeoutMs: config.testing.timeoutMs,
            outFile,
          });
        }

        if (result.spawnError) {
          infraError = `子进程启动失败: ${result.spawnError.message}`;
          break;
        }
        if (result.killed) timedOut = true;
        outputs.push(`# ${label}\n${result.output}`);
        const parsed = parseTap(result.output);
        if (parsed.length === 0) {
          collected.push({
            suite,
            case_name: `${file.name}（用例文件未产生结果）`,
            status: result.killed ? 'fail' : 'fail',
            duration_ms: 0,
            message: truncate(result.output.trim() || '测试文件未输出任何用例结果', 1200),
            hidden: source.hidden,
          });
        } else {
          for (const item of parsed) {
            collected.push({
              suite,
              case_name: item.name,
              status: item.status,
              duration_ms: item.duration_ms,
              message: item.message,
              hidden: source.hidden,
            });
          }
        }
      }
    }
  } catch (error) {
    infraError = `执行异常: ${error.message}`;
  }

  const durationMs = Date.now() - new Date(startedAt).getTime();
  const summary = summarize(collected);
  let status;
  if (infraError) status = 'infra_error';
  else if (timedOut) status = 'timeout';
  else if (summary.total === 0) status = 'infra_error';
  else if (summary.failed > 0) status = 'failed';
  else status = 'passed';

  const outputExcerpt = truncate(outputs.join('\n'), config.testing.maxOutputBytes);
  tx(() => {
    for (const item of collected) {
      run(
        `INSERT INTO test_results (id, run_id, suite, case_name, status, duration_ms, message, hidden)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId('res'),
        runId,
        item.suite,
        item.case_name,
        item.status,
        Math.round(item.duration_ms || 0),
        truncate(item.message || '', 1500),
        item.hidden ? 1 : 0,
      );
    }
    run(
      `UPDATE test_runs
          SET status = ?, total = ?, passed = ?, failed = ?, duration_ms = ?, output_excerpt = ?,
              error_kind = ?, finished_at = ?
        WHERE id = ?`,
      status,
      summary.total,
      summary.passed,
      summary.failed,
      durationMs,
      outputExcerpt,
      infraError ? 'infrastructure' : timedOut ? 'timeout' : null,
      nowIso(),
      runId,
    );
  });

  // 隔离目录按需保留证据；默认保留最近，避免磁盘膨胀由运维清理
  try {
    fs.rmSync(path.join(runDir, 'tap-'), { force: true });
  } catch {
    /* ignore */
  }

  return getTestRun(runId);
}
