// 汇总并校验 G22 证据：容器探针 + 容器内端到端 + fail-closed
// 硬性要求（ISS-B-021）：
//  - 当前环境 Docker 不可用 → FAIL（不得复用旧证据给出 PASS）
//  - 证据必须绑定当前 HEAD（commit 不一致 → FAIL）
//  - 证据过期（超过 G22_MAX_AGE_HOURS，默认 6 小时）→ FAIL
//  - 镜像 ID 必须与当前本地镜像一致
// 用法： node tools/g22-evidence.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const workspaceRoot = path.resolve(backendRoot, '..');
const evidenceDir = process.env.G22_EVIDENCE_DIR
  ? path.resolve(process.env.G22_EVIDENCE_DIR)
  : path.join(workspaceRoot, 'docs', 'evidence');
const maxAgeHours = Number(process.env.G22_MAX_AGE_HOURS ?? 6);

const readJson = (name) => {
  const file = path.join(evidenceDir, name);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

function git(args) {
  try {
    return execFileSync('git', args, { cwd: workspaceRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function isAncestor(sha) {
  if (!sha) return false;
  const r = spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: workspaceRoot });
  return r.status === 0;
}

function isolationCodeUnchangedSince(sha) {
  if (!sha) return false;
  const r = spawnSync('git', ['diff', '--quiet', sha, 'HEAD', '--', 'backend/src/testing', 'backend/tools/check-container-isolation.mjs', 'backend/tools/e2e.mjs', 'backend/tools/g22-evidence.mjs'], { cwd: workspaceRoot });
  return r.status === 0;
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workspaceRoot, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

async function dockerState() {
  const { detectDocker } = await import('../src/testing/isolation.mjs');
  const docker = detectDocker();
  let imageId = '';
  if (docker.available) {
    try {
      imageId = execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', 'node:24-alpine'], {
        encoding: 'utf8',
        timeout: 20000,
      }).trim();
    } catch {
      imageId = '';
    }
  }
  return { ...docker, imageId };
}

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
  const r = spawnSync(process.execPath, [file], { encoding: 'utf8', cwd: backendRoot });
  fs.rmSync(file, { force: true });
  try {
    return JSON.parse(String(r.stdout || '{}').trim().split('\n').pop());
  } catch {
    return { refused: false, raw: r.stdout, stderr: r.stderr };
  }
}

const probe = readJson('container-isolation.json');
const e2ePermission = readJson('e2e-permission.json');
const e2eContainer = readJson('e2e-container.json');
const commit = gitHead();
const docker = await dockerState();
const failClosed = failClosedProof();
const now = Date.now();

const ageHours = (iso) => {
  const t = Date.parse(String(iso ?? ''));
  return Number.isFinite(t) ? (now - t) / 3600000 : Infinity;
};
const probeAge = ageHours(probe?.generated_at);
const e2eAge = ageHours(e2eContainer?.started_at ?? e2eContainer?.isolation?.generated_at);

const checks = {
  docker_available_now: docker.available === true,
  probe_exists: Boolean(probe),
  probe_bound_to_head: isAncestor(probe?.commit) && isolationCodeUnchangedSince(probe?.commit),
  probe_fresh: probeAge <= maxAgeHours,
  probe_pass: probe?.status === 'PASS' && (probe?.probes ?? []).length >= 4 && (probe?.probes ?? []).every((p) => p.pass),
  probe_network_denied: (probe?.probes ?? []).some((p) => p.name.includes('禁网') && p.pass),
  probe_readonly_root: (probe?.probes ?? []).some((p) => p.name.includes('只读') && p.pass),
  probe_tmp_writable: (probe?.probes ?? []).some((p) => p.name.includes('/tmp') && p.pass),
  probe_oom_killed: (probe?.probes ?? []).some((p) => p.name.includes('内存') && p.pass && p.oom_evidence && p.exit_code === 137),
  probe_image_matches_local: Boolean(docker.imageId) && probe?.image_id === docker.imageId,
  e2e_container_pass: e2eContainer?.isolation?.mode === 'container' && e2eContainer?.isolation?.backend === 'docker' && e2eContainer?.failed === 0 && (e2eContainer?.total ?? 0) > 0,
  e2e_bound_to_head: isAncestor(e2eContainer?.isolation?.commit) && isolationCodeUnchangedSince(e2eContainer?.isolation?.commit),
  e2e_fresh: e2eAge <= maxAgeHours,
  fail_closed_refuses: failClosed?.refused === true && failClosed?.code === 'ISOLATION_UNAVAILABLE',
  permission_mode_evidence: e2ePermission?.isolation?.mode === 'permission' && e2ePermission?.failed === 0 && (e2ePermission?.total ?? 0) > 0,
};

const failedChecks = Object.entries(checks)
  .filter(([, v]) => !v)
  .map(([k]) => k);
const status = failedChecks.length === 0 ? 'PASS' : 'FAIL';

const payload = {
  status,
  failed_checks: failedChecks,
  commit,
  max_age_hours: maxAgeHours,
  generated_at: new Date().toISOString(),
  host: { platform: process.platform, node: process.version },
  docker: {
    available: docker.available,
    version: docker.version ?? '',
    reason: docker.reason ?? '',
    image: 'node:24-alpine',
    local_image_id: docker.imageId,
    evidence_image_id: probe?.image_id ?? '',
  },
  container_args: probe?.container_args ?? [],
  ages_hours: { probe: Number.isFinite(probeAge) ? Number(probeAge.toFixed(2)) : null, e2e: Number.isFinite(e2eAge) ? Number(e2eAge.toFixed(2)) : null },
  commands: {
    probe: 'cd backend && ISOLATION_MODE=container node tools/check-container-isolation.mjs',
    e2e_container: 'cd backend && ISOLATION_MODE=container node tools/e2e.mjs',
    e2e_default: 'cd backend && node tools/e2e.mjs',
    summary: 'cd backend && node tools/g22-evidence.mjs',
  },
  checks,
  probe,
  e2e_container: e2eContainer,
  e2e_permission: e2ePermission,
  fail_closed: failClosed,
};

fs.mkdirSync(evidenceDir, { recursive: true });
fs.writeFileSync(path.join(evidenceDir, 'g22.json'), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

const lines = [];
lines.push('# G22 证据汇总');
lines.push('');
lines.push(`status: ${status}`);
if (failedChecks.length) lines.push(`failed_checks: ${failedChecks.join(', ')}`);
lines.push(`commit: ${commit}`);
lines.push(`docker: ${docker.available ? docker.version : 'UNAVAILABLE'} / node:24-alpine / local=${docker.imageId || 'n/a'} / evidence=${probe?.image_id || 'n/a'}`);
lines.push(`ages_hours: probe=${payload.ages_hours.probe ?? 'n/a'} e2e=${payload.ages_hours.e2e ?? 'n/a'} (max ${maxAgeHours})`);
lines.push('');
lines.push('## 检查项');
for (const [k, v] of Object.entries(checks)) lines.push(`${v ? 'PASS' : 'FAIL'}  ${k}`);
lines.push('');
lines.push('## 容器探针（每项原始退出码）');
for (const p of probe?.probes ?? []) lines.push(`${p.pass ? 'PASS' : 'FAIL'}  ${p.name} exit=${p.exit_code} oom=${p.oom_evidence}`);
lines.push('');
lines.push(`## 容器内端到端：${e2eContainer?.passed ?? 'n/a'}/${e2eContainer?.total ?? 'n/a'}（mode=${e2eContainer?.isolation?.mode ?? 'n/a'}）`);
lines.push(`## 默认模式端到端：${e2ePermission?.passed ?? 'n/a'}/${e2ePermission?.total ?? 'n/a'}（mode=${e2ePermission?.isolation?.mode ?? 'n/a'}）`);
lines.push('');
lines.push(`## fail-closed：${failClosed?.refused ? 'REFUSED' : 'NOT_REFUSED'} ${failClosed?.code ?? ''}`);
fs.writeFileSync(path.join(evidenceDir, 'g22.txt'), `${lines.join('\n')}\n`, 'utf8');
process.stdout.write(`${lines.join('\n')}\n`);
process.exit(status === 'PASS' ? 0 : 1);
