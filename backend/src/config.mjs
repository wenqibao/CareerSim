// 配置加载：进程环境优先，其次 backend/.env。
// 不引入 dotenv 依赖，保持零安装依赖（见 docs/A_TECH_DECISION.md）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv() {
  const file = path.join(BACKEND_ROOT, '.env');
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const dotenv = loadDotEnv();
const env = (key, fallback = '') => (process.env[key] ?? dotenv[key] ?? fallback);
const num = (key, fallback) => {
  const v = Number(env(key, ''));
  return Number.isFinite(v) && v > 0 ? v : fallback;
};

const dataDir = path.resolve(BACKEND_ROOT, env('DATA_DIR', 'data'));

export const config = {
  port: num('PORT', 8000),
  host: env('HOST', '127.0.0.1'),
  dataDir,
  dbPath: path.resolve(BACKEND_ROOT, env('DB_PATH', path.join(dataDir, 'caresim.db'))),
  production: env('NODE_ENV') === 'production',
  corsOrigins: env('CORS_ORIGINS', 'http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174')
    .split(',').map(origin => origin.trim()).filter(Boolean),
  workspacesDir: path.join(dataDir, 'workspaces'),
  runsDir: path.join(dataDir, 'runs'),
  tmpDir: path.join(dataDir, 'tmp'),
  scenarioRoot: path.join(BACKEND_ROOT, 'scenarios'),
  hiddenRoot: path.join(BACKEND_ROOT, 'hidden'),
  contractsDir: path.resolve(BACKEND_ROOT, '..', 'contracts'),
  tokenTtlMinutes: num('TOKEN_TTL_MINUTES', 480),
  demoStudentPassword: env('DEMO_STUDENT_PASSWORD', 'Student@123'),
  demoManagerPassword: env('DEMO_MANAGER_PASSWORD', 'Manager@123'),
  llm: {
    baseUrl: env('LLM_BASE_URL', '').trim().replace(/\/+$/, ''),
    apiKey: env('LLM_API_KEY', '').trim(),
    model: env('LLM_MODEL', '').trim(),
    timeoutMs: num('LLM_TIMEOUT_MS', 45000),
    get enabled() {
      return this.missing.length === 0;
    },
    get missing() {
      return Object.entries({ LLM_BASE_URL: this.baseUrl, LLM_API_KEY: this.apiKey, LLM_MODEL: this.model })
        .filter(([, value]) => !value).map(([key]) => key);
    },
    get mode() {
      return this.enabled ? 'model' : 'rule';
    },
  },
  agent: {
    maxSteps: num('AGENT_MAX_STEPS', 12),
    runTimeoutMs: num('AGENT_RUN_TIMEOUT_MS', 60000),
  },
  isolation: {
    mode: (env('ISOLATION_MODE', 'permission') || 'permission').trim().toLowerCase(),
    image: env('ISOLATION_IMAGE', 'node:24-alpine'),
  },
  testing: {
    timeoutMs: num('TEST_TIMEOUT_MS', 20000),
    maxOutputBytes: num('TEST_MAX_OUTPUT_BYTES', 16384),
    maxParallel: num('TEST_MAX_PARALLEL', 2),
    publicCooldownMs: num('TEST_PUBLIC_COOLDOWN_MS', 1500),
  },
  apiPrefix: '/api/v1',
  scenarioKey: 'weather-console',
  rulesVersion: 'rules-1.1.0',
};

export function ensureDirs() {
  for (const dir of [config.dataDir, config.workspacesDir, config.runsDir, config.tmpDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
