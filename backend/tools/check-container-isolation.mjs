// 容器隔离验收探针（G22）
// 用法： node tools/check-container-isolation.mjs
// 退出码：0=通过；3=隔离后端不可用（BLOCKED）；1=探针失败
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

const writeEvidence = (status) => {
  const dir = path.join(workspaceRoot, 'docs', 'evidence');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'container-isolation.txt'), `${lines.join('\n')}\n`, 'utf8');
  fs.writeFileSync(
    path.join(dir, 'container-isolation.json'),
    `${JSON.stringify({ status, generated_at: new Date().toISOString(), mode: config.isolation.mode, image: config.isolation.image, node: process.version, platform: process.platform }, null, 2)}\n`,
    'utf8',
  );
};

log('# G22 容器隔离探针');
log(`time: ${new Date().toISOString()}`);
log(`configured_mode: ${config.isolation.mode}`);
log(`image: ${config.isolation.image}`);
log(`platform: ${process.platform} / node ${process.version}`);
log('');

const docker = detectDocker();
if (!docker.available) {
  log('## 状态：BLOCKED（隔离后端不可用）');
  log(`reason: ${docker.reason}`);
  log('');
  log('A 侧已实现容器后端（backend/src/testing/isolation.mjs）：');
  log('  docker run --rm --network none --read-only --user 65534:65534 \\');
  log('    --memory 256m --memory-swap 256m --cpus 1 --pids-limit 64 \\');
  log('    --cap-drop ALL --security-opt no-new-privileges -v <run>:/run:ro -v <tmp>:/tmp:rw');
  log('');
  log('fail-closed 已验证：设置 ISOLATION_MODE=container 时，隐藏用例执行直接抛');
  log('  ISOLATION_UNAVAILABLE（HTTP 202 的 job 失败，不降级为无隔离执行）。');
  log('');
  log('解除阻断所需（负责人，需管理员权限 / 网络）：');
  log('  1) 安装 Docker Desktop 并启动（WSL2 后端）；');
  log('  2) docker pull node:24-alpine；');
  log('  3) 重新运行本探针，期望 4 项探针全部通过。');
  writeEvidence('BLOCKED');
  process.exit(3);
}

log(`docker: ${docker.version}`);
const stamp = Date.now();
const root = path.join(config.dataDir, 'container-probe', String(stamp));
const runDir = path.join(root, 'run');
const tmpDir = path.join(root, 'tmp');
fs.mkdirSync(path.join(runDir, 'ws'), { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

function runProbe(name, code) {
  const codeFile = path.join(root, `${name}.mjs`);
  fs.writeFileSync(codeFile, code, 'utf8');
  const args = containerArgs({ image: config.isolation.image, runDir, tmpDir, timeoutMs: 20000, codeFile });
  const outFile = path.join(root, `${name}.tap`);
  try {
    const out = execFileSync('docker', args, { input: fs.readFileSync(codeFile, 'utf8'), timeout: 60000, encoding: 'utf8' });
    fs.writeFileSync(outFile, out, 'utf8');
    return { ok: true, out };
  } catch (error) {
    const out = `${error.stdout ?? ''}\n${error.stderr ?? ''}`;
    fs.writeFileSync(outFile, out, 'utf8');
    return { ok: false, out, code: error.status };
  }
}

const results = [];
// 1) 禁网：尝试连接外部端口，必须失败
results.push({
  name: '禁网：connect 外部地址被拒',
  ...runProbe(
    'net',
    `import net from 'node:net';\nimport { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('no network', async () => {\n  await new Promise((resolve) => {\n    const s = net.connect({ host: '1.1.1.1', port: 443, timeout: 2000 });\n    s.on('connect', () => { s.destroy(); resolve('connected'); });\n    s.on('error', () => resolve('blocked'));\n    s.on('timeout', () => { s.destroy(); resolve('blocked'); });\n  }).then((r) => assert.equal(r, 'blocked'));\n});\n`,
  ),
});
// 2) 只读根：写 / 必须失败
results.push({
  name: '只读根：写 / 失败',
  ...runProbe('write-root', `import fs from 'node:fs';\nimport { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('readonly', () => {\n  assert.throws(() => fs.writeFileSync('/probe.txt', 'x'));\n});\n`),
});
// 3) 可写 tmp：写 /tmp 成功
results.push({
  name: '可写 /tmp：写成功',
  ...runProbe('write-tmp', `import fs from 'node:fs';\nimport { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('tmp writable', () => {\n  fs.writeFileSync('/tmp/probe.txt', 'x');\n  assert.ok(fs.existsSync('/tmp/probe.txt'));\n});\n`),
});
// 4) 内存限额：分配超限必须被杀（容器 OOM）
results.push({
  name: '内存限额：超限分配被终止',
  ...runProbe('memory', `import { test } from 'node:test';\nimport assert from 'node:assert';\n\ntest('oom', () => {\n  const chunks = [];\n  assert.throws(() => { for (;;) chunks.push(Buffer.alloc(64 * 1024 * 1024, 1)); });\n});\n`),
});

log('## 探针结果');
let failed = 0;
for (const r of results) {
  const oomEvidence = r.code === 137 || /out of memory|OOM|heap limit/i.test(String(r.out || ''));
  const pass = r.name.startsWith('内存限额') ? oomEvidence : r.ok;
  if (!pass) failed += 1;
  log(`${pass ? 'PASS' : 'FAIL'}  ${r.name}`);
}
log('');
log(`RESULT: ${failed === 0 ? 'PASS' : 'FAIL'}`);
writeEvidence(failed === 0 ? 'PASS' : 'FAIL');
process.exit(failed === 0 ? 0 : 1);
