// 测试执行隔离后端：容器（Docker）优先，缺失时 fail-closed。
import { spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const MODES = ['permission', 'container'];

export function detectDocker() {
  try {
    const r = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], {
      windowsHide: true,
      timeout: 5000,
      encoding: 'utf8',
    });
    if (r.status === 0 && String(r.stdout ?? '').trim()) return { available: true, version: String(r.stdout).trim() };
    return { available: false, reason: String(r.stderr ?? r.error?.message ?? 'docker 不可用').trim().slice(0, 200) };
  } catch (error) {
    return { available: false, reason: String(error?.message ?? error).slice(0, 200) };
  }
}

// 隔离不可用时的阻断错误：调用方应拒绝执行，而不是降级到无隔离模式
export function isolationUnavailable(reason) {
  const error = new Error(`隔离不可用，已拒绝执行测试：${reason}`);
  error.code = 'ISOLATION_UNAVAILABLE';
  error.status = 503;
  return error;
}

export function resolveMode(config) {
  const mode = String(config?.isolation?.mode ?? 'permission');
  if (!MODES.includes(mode)) throw isolationUnavailable(`未知隔离模式 ${mode}`);
  if (mode !== 'container') return { mode, backend: 'permission', docker: null };
  const docker = detectDocker();
  if (!docker.available) throw isolationUnavailable(`Docker 未安装或守护进程未运行（${docker.reason}）`);
  return { mode, backend: 'docker', docker };
}

// 构造容器参数：禁网、只读根、非 root、CPU/内存/PID 限额、临时可写挂载
export function containerArgs({ image, runDir, tmpDir, timeoutMs, codeFile }) {
  const secs = Math.max(1, Math.ceil(Number(timeoutMs ?? 20000) / 1000));
  return [
    'run',
    '--rm',
    '--network',
    'none',
    '--read-only',
    '--user',
    '65534:65534',
    '--memory',
    '256m',
    '--memory-swap',
    '256m',
    '--cpus',
    '1',
    '--pids-limit',
    '64',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '-v',
    `${runDir}:/run:ro`,
    '-v',
    `${tmpDir}:/tmp:rw`,
    '-w',
    '/tmp',
    '-i',
    image,
    'node',
    '--test',
    '--test-reporter=tap',
    '--no-warnings',
    '--input-type=module',
    '-',
    '--test-timeout',
    String(secs * 1000),
  ];
}

export function runInContainer({ image, runDir, tmpDir, codeFile, timeoutMs }) {
  const args = containerArgs({ image, runDir, tmpDir, timeoutMs, codeFile });
  return new Promise((resolve) => {
    const child = spawn('docker', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    }, timeoutMs + 5000);
    child.stdout.on('data', (d) => {
      out += d.toString('utf8');
      if (out.length > 512 * 1024) out = out.slice(-512 * 1024);
    });
    child.stderr.on('data', (d) => {
      err += d.toString('utf8');
      if (err.length > 64 * 1024) err = err.slice(-64 * 1024);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ spawnError: error });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err });
    });
    try {
      child.stdin.end(fs.readFileSync(codeFile, 'utf8'));
    } catch (error) {
      resolve({ spawnError: error });
    }
  });
}

export function dockerfileTemplate() {
  return path.join('docker', 'test-runner.Dockerfile');
}
