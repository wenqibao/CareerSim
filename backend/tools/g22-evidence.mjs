// 汇总 G22 证据：容器探针 + 容器内端到端 + fail-closed 证明
// 用法： node tools/g22-evidence.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(here, '..', '..');
const evidenceDir = path.join(workspaceRoot, 'docs', 'evidence');
const readJson = (name) => {
  const file = path.join(evidenceDir, name);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workspaceRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

// fail-closed：PATH 置空模拟 Docker 不可用，要求 resolveMode 抛 ISOLATION_UNAVAILABLE
function failClosedProof() {
  const code = `
process.env.ISOLATION_MODE = 'container';
process.env.PATH = '';
const { resolveMode } = await import(${JSON.stringify(new URL('../src/testing/isolation.mjs', import.meta.url).href)});
const { config } = await import(${JSON.stringify(new URL('../src/config.mjs', import.meta.url).href)});
try { resolveMode(config); console.log(JSON.stringify({ refused: false })); }
catch (e) { console.log(JSON.stringify({ refused: true, code: e.code, message: String(e.message).slice(0, 120) })); }
`;
  const file = path.join(workspaceRoot, 'dist', '_failclosed_probe.mjs');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, code, 'utf8');
  const r = spawnSync(process.execPath, [file], { encoding: 'utf8', cwd: path.join(workspaceRoot, 'backend') });
  fs.rmSync(file, { force: true });
  try {
    return JSON.parse(String(r.stdout || '{}').trim().split('\n').pop());
  } catch {
    return { refused: false, raw: r.stdout, stderr: r.stderr };
  }
}

const probe = readJson('container-isolation.json');
const e2eContainer = readJson('e2e-container.json');
const failClosed = failClosedProof();
const commit = gitHead();

const checks = {
  probe_pass: probe?.status === 'PASS' && (probe?.probes ?? []).every((p) => p.pass),
  probe_network_denied: (probe?.probes ?? []).some((p) => p.name.includes('禁网') && p.pass),
  probe_readonly_root: (probe?.probes ?? []).some((p) => p.name.includes('只读') && p.pass),
  probe_tmp_writable: (probe?.probes ?? []).some((p) => p.name.includes('/tmp') && p.pass),
  probe_oom_killed: (probe?.probes ?? []).some((p) => p.name.includes('内存') && p.pass && p.oom_evidence),
  e2e_container_pass: e2eContainer?.isolation?.mode === 'container' && e2eContainer?.failed === 0 && (e2eContainer?.total ?? 0) > 0,
  e2e_container_uses_docker: e2eContainer?.isolation?.backend === 'docker',
  fail_closed_refuses: failClosed?.refused === true && failClosed?.code === 'ISOLATION_UNAVAILABLE',
};

const status = Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL';
const payload = {
  status,
  commit,
  generated_at: new Date().toISOString(),
  host: { platform: process.platform, node: process.version },
  docker: { version: probe?.docker_version ?? '', image: probe?.image ?? '', image_id: probe?.image_id ?? '', digests: probe?.image_digests ?? [] },
  container_args: probe?.container_args ?? [],
  commands: {
    probe: 'cd backend && ISOLATION_MODE=container node tools/check-container-isolation.mjs',
    e2e_container: 'cd backend && ISOLATION_MODE=container node tools/e2e.mjs',
    e2e_default: 'cd backend && node tools/e2e.mjs',
    summary: 'cd backend && node tools/g22-evidence.mjs',
  },
  checks,
  probe,
  e2e_container: e2eContainer,
  fail_closed: failClosed,
};

fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, 'g22.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

const lines = [];
lines.push('# G22 证据汇总');
lines.push('');
lines.push(`status: ${status}`);
lines.push(`commit: ${commit}`);
lines.push(`docker: ${payload.docker.version} / ${payload.docker.image} / ${payload.docker.image_id}`);
lines.push('');
lines.push('## 检查项');
for (const [k, v] of Object.entries(checks)) lines.push(`${v ? 'PASS' : 'FAIL'}  ${k}`);
lines.push('');
lines.push('## 容器探针（每项原始退出码）');
for (const p of probe?.probes ?? []) lines.push(`${p.pass ? 'PASS' : 'FAIL'}  ${p.name} exit=${p.exit_code} oom=${p.oom_evidence}`);
lines.push('');
lines.push(`## 容器内端到端：${e2eContainer?.passed}/${e2eContainer?.total}（mode=${e2eContainer?.isolation?.mode}）`);
lines.push('');
lines.push(`## fail-closed：${failClosed?.refused ? 'REFUSED' : 'NOT_REFUSED'} ${failClosed?.code ?? ''}`);
fs.writeFileSync(path.join(evidenceDir, 'g22.txt'), `${lines.join('\n')}\n`, 'utf8');
process.stdout.write(`${lines.join('\n')}\n`);
process.exit(status === 'PASS' ? 0 : 1);
