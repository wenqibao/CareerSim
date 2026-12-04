// 容器隔离验收探针（G22）：禁网、只读根、/tmp 可写、内存硬限额
// 用法： ISOLATION_MODE=container node tools/check-container-isolation.mjs
// 退出码：0=PASS；3=隔离后端不可用（BLOCKED）；1=探针失败
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { config } from '../src/config.mjs';
import { detectDocker, containerArgs } from '../src/testing/isolation.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(here, '..', '..');
const lines = [];
const log = (t = '') => {
  lines.push(t);
  process.stdout.write(`${t}\n`);
};

function dockerJson(args) {
  try {
    return execFileSync('docker', args, { encoding: 'utf8', timeout: 20000 }).trim();
  } catch {
    return '';
  }
}

const imageInfo = { image: config.isolation.image, id: '', digests: [] };
try {
  imageInfo.id = dockerJson(['image', 'inspect', '--format', '{{.Id}}', config.isolation.image]);
  const raw = dockerJson(['image', 'inspect', '--format', '{{json .RepoDigests}}', config.isolation.image]);
  imageInfo.digests = raw ? JSON.parse(raw) : [];
} catch {
  /* image 不存在时留空，由探针失败暴露 */
}

const writeEvidence = (status, records) => {
  const dir = path.join(workspaceRoot, 'docs', 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workspaceRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

const payload = {
    status,
    commit: gitHead(),
    mode: config.isolation.mode,
    backend: 'docker',
    image: imageInfo.image,
    image_id: imageInfo.id,
    image_digests: imageInfo.digests,
    docker_version: detectDocker().version ?? '',
    node: process.version,
    platform: process.platform,
    generated_at: new Date().toISOString(),
    container_args: [
      '--network none',
      '--read-only',
      '--user 65534:65534',
      '--memory 256m',
      '--memory-swap 256m',
      '--cpus 1',
      '--pids-limit 64',
      '--cap-drop ALL',
      '--security-opt no-new-privileges',
      '-v <runDir>:/run:ro',
      '-v <tmpDir>:/tmp:rw',
    ],
    probes: records,
    commands: {
      probe: 'cd backend && ISOLATION_MODE=container node tools/check-container-isolation.mjs',
      e2e_container: 'cd backend && ISOLATION_MODE=container node tools/e2e.mjs',
      e2e_default: 'cd backend && node tools/e2e.mjs',
      fail_closed: "cd backend && ISOLATION_MODE=container PATH= node -e \"...resolveMode(config)\"",
    },
  };
  fs.writeFileSync(path.join(dir, 'container-isolation.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'container-isolation.txt'), `${lines.join('\n')}\n`, 'utf8');
};

log('# G22 容器隔离探针');
log(`time: ${new Date().toISOString()}`);
log(`configured_mode: ${config.isolation.mode}`);
log(`image: ${imageInfo.image} (${imageInfo.id || 'id 未知'})`);
log(`image_digests: ${imageInfo.digests.join(', ') || '无'}`);
log(`platform: ${process.platform} / node ${process.version}`);
log('');

const docker = detectDocker();
if (!docker.available) {
  log('## 状态：BLOCKED（隔离后端不可用）');
  log(`reason: ${docker.reason}`);
  log('fail-closed 已实现：ISOLATION_MODE=container 时隐藏/公开用例执行前均会拒绝。');
  writeEvidence('BLOCKED', []);
  process.exit(3);
}

log(`docker: ${docker.version}`);
const root = path.join(config.dataDir, 'container-probe', String(Date.now()));
const runDir = path.join(root, 'run');
const tmpDir = path.join(root, 'tmp');
fs.mkdirSync(path.join(runDir, 'ws'), { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

function runProbe(name, code, timeoutMs = 30000) {
  const codeFile = path.join(root, `${name}.mjs`);
  fs.writeFileSync(codeFile, code, 'utf8');
  const args = containerArgs({ image: config.isolation.image, runDir, tmpDir, timeoutMs, codeFile });
  const started = Date.now();
  try {
    const out = execFileSync('docker', args, {
      input: fs.readFileSync(codeFile, 'utf8'),
      timeout: timeoutMs + 15000,
      encoding: 'utf8',
    });
    return { ok: true, code: 0, out, duration_ms: Date.now() - started };
  } catch (error) {
    return {
      ok: false,
      code: typeof error.status === 'number' ? error.status : null,
      out: `${error.stdout ?? ''}\n${error.stderr ?? ''}`,
      duration_ms: Date.now() - started,
    };
  }
}

const probes = [];
probes.push({
  name: '禁网：connect 外部地址被拒',
  ...runProbe(
    'net',
    `import net from 'node:net';\nimport { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('no network', async () => {\n  const r = await new Promise((resolve) => {\n    const s = net.connect({ host: '1.1.1.1', port: 443 });\n    s.on('connect', () => { s.destroy(); resolve('connected'); });\n    s.on('error', () => resolve('blocked'));\n    s.on('timeout', () => { s.destroy(); resolve('blocked'); });\n    setTimeout(() => { s.destroy(); resolve('blocked'); }, 3000);\n  });\n  assert.equal(r, 'blocked');\n});\n`,
  ),
});
probes.push({
  name: '只读根：写 / 失败',
  ...runProbe('write-root', `import fs from 'node:fs';\nimport { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('readonly root', () => {\n  assert.throws(() => fs.writeFileSync('/probe.txt', 'x'));\n});\n`),
});
probes.push({
  name: '可写 /tmp：写成功',
  ...runProbe('write-tmp', `import fs from 'node:fs';\nimport { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('tmp writable', () => {\n  fs.writeFileSync('/tmp/probe.txt', 'x');\n  assert.ok(fs.existsSync('/tmp/probe.txt'));\n});\n`),
});
probes.push({
  name: '内存限额：超限分配被终止',
  ...runProbe('memory', `import { test } from 'node:test';\n\ntest('oom', () => {\n  const chunks = [];\n  for (;;) chunks.push(Buffer.alloc(32 * 1024 * 1024, 1));\n});\n`, 40000),
});

log('## 探针结果');
let failed = 0;
const records = [];
for (const r of probes) {
  const oom = r.code === 137 || /out of memory|OOM|heap limit/i.test(String(r.out || ''));
  const pass = r.name.startsWith('内存') ? oom : r.ok;
  if (!pass) failed += 1;
  records.push({ name: r.name, pass, exit_code: r.code, oom_evidence: oom, duration_ms: r.duration_ms, output_excerpt: String(r.out || '').slice(0, 1200) });
  log(`${pass ? 'PASS' : 'FAIL'}  ${r.name}（exit=${r.code ?? 'n/a'}${oom ? ', OOM' : ''}, ${r.duration_ms}ms）`);
}
log('');
log(`RESULT: ${failed === 0 ? 'PASS' : 'FAIL'}`);
writeEvidence(failed === 0 ? 'PASS' : 'FAIL', records);
process.exit(failed === 0 ? 0 : 1);
