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
import { resolveMode, runInContainer } from './isolation.mjs';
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

export function suiteSource(suite, scenarioKey = config.scenarioKey) {
  if (!SUITES[suite]) throw new Error(`unknown suite ${suite}`);
  if (suite === 'public') {
    const dir = path.join(config.scenarioRoot, scenarioKey, 'tests', 'public');
    return { suite, dir, prefix: 'tests/public', hidden: false, files: listTestFiles(dir) };
  }
  const dir = path.join(config.hiddenRoot, scenarioKey, suite);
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

function runNodeTestFile({ runDir, wsDir, tmpDir, file, codeFile, timeoutMs, outFile }) {
  return new Promise((resolve) => {
    const fd = fs.openSync(outFile, 'w');
    const args = [
      '--permission',
      `--allow-fs-read=${runDir}`,
      `--allow-fs-write=${tmpDir}`,
      '--test-reporter=tap',
      '--no-warnings',
    ];
    let codeFd = null;
    if (codeFile) {
      // 注入模式：隐藏用例源码放在运行目录之外，经 stdin 文件描述符送入，
      // 不进入 argv / execArgv / 可读路径，学员代码无法读取（A-ISS-009）。
      args.push('--input-type=module', '-');
      codeFd = fs.openSync(codeFile, 'r');
    } else {
      args.push(file);
    }
    let child;
    try {
      child = spawn(process.execPath, args, {
        cwd: wsDir,
        env: safeEnv(),
        stdio: [codeFd ?? 'ignore', fd, fd],
        windowsHide: true,
      });
    } catch (error) {
      fs.closeSync(fd);
      if (codeFd != null) fs.closeSync(codeFd);
      resolve({ spawnError: error });
      return;
    }
    if (codeFd != null) {
      // 父进程持有的读句柄在 spawn 后即可关闭（子进程已继承）
      try {
        fs.closeSync(codeFd);
      } catch {
        /* ignore */
      }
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

// 以"源码不进入可读路径、不进入进程参数"的方式执行隐藏用例。
// 供 runTests 与隔离自检工具（tools/check-isolation.mjs）共用同一实现，避免测试与生产路径漂移。
export async function runInjectedHiddenTest({
  runDir,
  wsDir,
  tmpDir,
  code,
  timeoutMs = config.testing.timeoutMs,
  outFile,
}) {
  // 隔离后端：container 模式要求 Docker；不可用时抛 ISOLATION_UNAVAILABLE（fail-closed）
  const isolation = resolveMode(config);
  const srcDir = path.join(config.runsDir, '.hidden-src');
  fs.mkdirSync(srcDir, { recursive: true });
  const file = path.join(srcDir, `${newId('hid')}.mjs`);
  fs.writeFileSync(file, code, 'utf8');
  try {
    if (isolation.backend === 'docker') {
      const result = await runInContainer({ image: config.isolation.image, runDir, tmpDir, codeFile: file, timeoutMs });
      if (result.output) fs.writeFileSync(outFile, result.output, 'utf8');
      if (result.spawnError) throw result.spawnError;
      if (result.code !== 0 && !result.output) fs.writeFileSync(outFile, result.stderr ?? '', 'utf8');
      return result;
    }
    return await runNodeTestFile({ runDir, wsDir, tmpDir, codeFile: file, timeoutMs, outFile });
  } finally {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      /* ignore */
    }
  }
}

export async function runTests({
  sessionId,
  ticketId = null,
  submissionId = null,
  suite,
  kind,
  createdBy = 'system',
}) {
  const project = get(
    'SELECT p.scenario_key FROM training_sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ?',
    sessionId,
  );
  if (!project) throw new Error('当前会话没有可运行的场景');
  const source = suiteSource(suite, project.scenario_key);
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
  // TAP 结果写在运行目录之外：学员代码可读 runDir，不能让它读到用例名与失败细节
  const tapDir = path.join(config.runsDir, '.tap', runId);
  const startedAt = nowIso();
  run("UPDATE test_runs SET status = 'running', started_at = ? WHERE id = ?", startedAt, runId);

  const collected = [];
  let infraError = null;
  let timedOut = false;
  const outputs = [];

  try {
    const isolation = resolveMode(config);
    fs.mkdirSync(tmpDir, { recursive: true });
    fs.mkdirSync(wsDir, { recursive: true });
    fs.mkdirSync(tapDir, { recursive: true });
    materializeFiles(sourceFiles, wsDir);
    if (source.files.length === 0) {
      infraError = `测试套件缺失: ${source.dir}`;
    } else {
      for (const file of source.files) {
        const rel = `${source.prefix}/${file.name}`;
        const outFile = path.join(tapDir, `tap-${file.name}.txt`);
        let result;
        let label = rel;

        if (source.hidden) {
          // 隐藏用例不落可读路径：改写为绝对 file URL 后经 stdin fd 注入
          const raw = fs.readFileSync(file.abs, 'utf8');
          const wsUrl = isolation.backend === 'docker' ? 'file:///run/ws' : pathToFileURL(wsDir).href;
          const rewritten = raw.replace(/(['"])\.\.\/\.\.\/src\//g, `$1${wsUrl}/src/`);
          if (!rewritten.includes(wsUrl)) {
            infraError = `隐藏用例无法改写为绝对导入，拒绝以可读路径执行: ${rel}`;
            break;
          }
          // 先清空 argv/execArgv，学员模块无法从进程参数读取用例源码
          const code = `process.argv = ['node'];\nprocess.execArgv = [];\n${rewritten}`;
          label = `${rel}（注入模式：stdin，不落可读路径）`;
          result = await runInjectedHiddenTest({ runDir, wsDir, tmpDir, code, outFile });
        } else if (isolation.backend === 'docker') {
          // 容器模式：公开测试同样进容器，导入改写为容器内可见路径（ISS-B-018）
          const dest = path.join(wsDir, safeRelativePath(rel));
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(file.abs, dest);
          const raw = fs.readFileSync(dest, 'utf8');
          const rewritten = raw.replace(/(['"])\.\.\/\.\.\/src\//g, '$1file:///run/ws/src/');
          const code = `process.argv = ['node'];\nprocess.execArgv = [];\n${rewritten}`;
          label = `${rel}（容器执行）`;
          result = await runInjectedHiddenTest({ runDir, wsDir, tmpDir, code, outFile });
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

  if (infraError && process.env.DEBUG_ISOLATION) process.stderr.write('[infra] ' + infraError + '\n');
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

  // TAP 原文只用于本次解析，解析完即删除，避免任何残留泄漏路径
  try {
    fs.rmSync(tapDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }

  return getTestRun(runId);
}
