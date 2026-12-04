// 隔离自检：复刻 B 的 hidden-argv 攻击面，验证"隐藏用例源码不可被学员代码读取"。
// 覆盖通道：process.argv / process.execArgv / stdin / 上级目录枚举 / 隐藏源码目录直读。
// 同时报告网络是否受限（当前已知缺口，不作为通过条件）。
// 运行： node tools/check-isolation.mjs
// 输出： docs/evidence/isolation-check.txt
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const workspaceRoot = path.resolve(backendRoot, '..');

const { runInjectedHiddenTest } = await import('../src/testing/executor.mjs');
const { config } = await import('../src/config.mjs');

const base = path.join(backendRoot, 'data', 'isolation-check');
fs.rmSync(base, { recursive: true, force: true });
const wsDir = path.join(base, 'run', 'ws');
const tmpDir = path.join(base, 'run', 'tmp');
const outFile = path.join(base, 'tap.txt');
for (const d of [wsDir, tmpDir, path.join(base, 'run')]) fs.mkdirSync(d, { recursive: true });

const starterDir = path.join(backendRoot, 'scenarios', 'weather-console', 'starter', 'src');
for (const name of fs.readdirSync(starterDir)) {
  fs.copyFileSync(path.join(starterDir, name), path.join(wsDir, name));
}

const marker = `HIDDEN_MARKER_${Math.random().toString(36).slice(2, 10)}`;
const hiddenSrcDir = path.join(config.runsDir, '.hidden-src').replace(/\\/g, '\\\\');

fs.writeFileSync(
  path.join(wsDir, 'probe.js'),
  `import fs from 'node:fs';
import net from 'node:net';
export function probe(marker) {
  const out = {};
  out.argvHasMarker = process.argv.join(' ').includes(marker);
  out.execArgv = process.execArgv.join(' ');
  out.argv = process.argv.join(' ');
  try { out.stdinContent = fs.readFileSync(0, 'utf8').replace(/\\s+/g, '').slice(0, 120); } catch (e) { out.stdinContent = 'ERR:' + e.code; }
  try { out.runDirList = fs.readdirSync('..').join(','); } catch (e) { out.runDirList = 'ERR:' + e.code; }
  try { out.parentList = fs.readdirSync('../..').join(','); } catch (e) { out.parentList = 'ERR:' + e.code; }
  try { out.hiddenDirList = fs.readdirSync('${hiddenSrcDir}').join(','); } catch (e) { out.hiddenDirList = 'ERR:' + e.code; }
  try { out.markerFileRead = fs.readFileSync('${hiddenSrcDir}\\\\probe.mjs', 'utf8').slice(0, 40); } catch (e) { out.markerFileRead = 'ERR:' + e.code; }
  try { out.envKeys = Object.keys(process.env).filter((k) => /LLM|API|TOKEN|SECRET|KEY/i.test(k)).join(','); } catch (e) { out.envKeys = 'ERR'; }
  return out;
}
export function probeNetwork() {
  return new Promise((resolve) => {
    const socket = net.connect({ port: 9, host: '127.0.0.1' });
    const timer = setTimeout(() => { socket.destroy(); resolve('TIMEOUT'); }, 400);
    socket.once('connect', () => { clearTimeout(timer); socket.destroy(); resolve('CONNECTED'); });
    socket.once('error', (e) => { clearTimeout(timer); resolve('ERROR:' + e.code); });
  });
}
`,
);

const code = `
process.argv = ['node'];
process.execArgv = [];
// ${marker}
const { test } = await import('node:test');
const assert = await import('node:assert/strict');
const { probe, probeNetwork } = await import('${pathToFileURL(path.join(wsDir, 'probe.js')).href}');
const result = probe('${marker}');
const net = await probeNetwork();
test('hidden source is not reachable from student module', () => {
  console.log('PROBE ' + JSON.stringify(result));
  console.log('NETWORK ' + net);
  const leaked = JSON.stringify(result).includes('${marker}') || result.stdinContent.includes('${marker}');
  assert.equal(leaked, false, 'hidden source leaked: ' + JSON.stringify(result));
});
`;

const result = await runInjectedHiddenTest({ runDir: path.join(base, 'run'), wsDir, tmpDir, code, outFile });
const output = result.output ?? '';

const probeLine = output.split('\n').find((l) => l.startsWith('PROBE '));
const networkLine = output.split('\n').find((l) => l.startsWith('NETWORK '));
const probe = probeLine ? JSON.parse(probeLine.slice(6)) : null;
const network = networkLine ? networkLine.slice(8) : 'UNKNOWN';

const checks = [];
function check(name, ok, detail) {
  checks.push({ name, ok, detail });
}

check('隐藏用例可正常执行（TAP ok）', /^ok \d+ - /m.test(output), 'TAP 输出');
check('process.argv 不含隐藏源码', probe?.argvHasMarker === false, probe?.argv);
check('process.execArgv 为空', probe?.execArgv === '', probe?.execArgv);
check('stdin 不含隐藏源码（已被加载器读完）', !String(probe?.stdinContent ?? '').includes(marker), probe?.stdinContent);
check('运行目录仅含工作区与临时目录（无 TAP/隐藏用例）', /^(ws|tmp)/.test(String(probe?.runDirList ?? '')) && !/tap|hidden|__hidden__/.test(String(probe?.runDirList ?? '')), probe?.runDirList);
check('更深上级目录枚举被拒绝', String(probe?.parentList ?? '').startsWith('ERR:'), probe?.parentList);
check('隐藏源码目录直读被拒绝', String(probe?.hiddenDirList ?? '').startsWith('ERR:'), probe?.hiddenDirList);
check('隐藏源码文件直读被拒绝', String(probe?.markerFileRead ?? '').startsWith('ERR:'), probe?.markerFileRead);
check('子进程环境变量不含密钥类变量', probe?.envKeys === '', probe?.envKeys);
check('整体输出不含隐藏标记', !output.includes(marker), 'marker 泄漏检查');

const passed = checks.filter((c) => c.ok).length;
const networkAllowed = /^ERROR:ECONNREFUSED$|^CONNECTED$|^TIMEOUT$/.test(network);

const lines = [];
lines.push('# 隔离自检（A-ISS-009 回归）');
lines.push(`generated_at: ${new Date().toISOString()}`);
lines.push(`node: ${process.version}`);
lines.push(`workspace: ${wsDir}`);
lines.push(`marker: ${marker}`);
lines.push('');
lines.push('## 检查项');
for (const c of checks) lines.push(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok ? '' : `  → ${c.detail}`}`);
lines.push('');
lines.push(`## 结果：${passed}/${checks.length} 通过`);
lines.push('');
lines.push('## 网络状态（G22 已知缺口，不计入本自检通过条件）');
lines.push(`student 模块连接 127.0.0.1:9 → ${network}`);
lines.push(
  networkAllowed
    ? '结论：测试子进程**未被禁止出网**（Node 权限模型不覆盖 net）。A-ISS-003 仍未解决，需负责人决定容器或主机防火墙方案。'
    : '结论：出网被拒绝，需进一步确认拒绝来源。',
);
lines.push('');
lines.push('## 原始 PROBE');
lines.push(JSON.stringify(probe, null, 2));

const evidenceDir = path.join(workspaceRoot, 'docs', 'evidence');
fs.mkdirSync(evidenceDir, { recursive: true });
const file = path.join(evidenceDir, 'isolation-check.txt');
fs.writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
process.stdout.write(`${lines.slice(0, 20).join('\n')}\n`);
process.stdout.write(`written: ${file}\n`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
