// HTTP 服务入口：零依赖（node:http + node:sqlite）。
// 启动：npm start  或  node src/server.mjs
import http from 'node:http';
import { config, ensureDirs } from './config.mjs';
import { openDb } from './db/index.mjs';
import { authenticate } from './core/auth.mjs';
import { ApiError, err } from './core/errors.mjs';
import { createRouter } from './http/router.mjs';
import { createContext, respond } from './http/respond.mjs';
import { registerRoutes } from './routes/index.mjs';
import { registerAllHandlers } from './agents/handlers.mjs';
import { startDispatcher } from './core/events.mjs';
import { seedIfEmpty } from './seed.mjs';
import { newId } from './core/util.mjs';
import { resolveMode } from './testing/isolation.mjs';

const MAX_BODY_BYTES = 1_000_000;
export function createApp({ dbPath = config.dbPath, seed = true } = {}) {
  if (config.production) {
    if (config.isolation.mode !== 'container') throw new Error('正式环境必须启用容器隔离。');
    resolveMode(config);
  }
  ensureDirs();
  openDb(dbPath);
  if (seed) seedIfEmpty();
  registerAllHandlers();
  startDispatcher();
  const router = createRouter();
  registerRoutes(router);
  return { router };
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (origin && config.corsOrigins.includes(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('access-control-allow-headers', 'content-type, authorization');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      if (size > MAX_BODY_BYTES) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        chunks.length = 0;
        reject(err.invalid('请求体过大（上限 1MB）', 'PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) return;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(err.invalid('请求体不是合法 JSON', 'INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function extractToken(req) {
  const header = req.headers.authorization ?? '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

export function startServer({ port = config.port, host = config.host, dbPath = config.dbPath } = {}) {
  const { router } = createApp({ dbPath });
  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const requestId = newId('req');
    setCors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    let pathname = '';
    try {
      const url = new URL(req.url, 'http://localhost');
      pathname = url.pathname;
      if (!pathname.startsWith(config.apiPrefix)) {
        throw err.notFound(`接口不存在: ${pathname}（前缀应为 ${config.apiPrefix}）`);
      }
      const relative = pathname.slice(config.apiPrefix.length) || '/';
      const matched = router.match(req.method, relative);
      if (!matched) throw err.notFound(`接口不存在: ${req.method} ${pathname}`);
      const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req) : {};
      const token = extractToken(req);
      const auth = token ? authenticate(token) : null;
      const ctx = createContext({
        req,
        res,
        params: matched.params,
        query: Object.fromEntries(url.searchParams.entries()),
        body,
        user: auth?.user ?? null,
        token,
        requestId,
      });
      if (matched.route.auth && !ctx.user) throw err.unauthorized();
      if (matched.route.roles && !matched.route.roles.includes(ctx.user?.role)) {
        throw err.forbidden('当前角色无权访问该接口', 'AUTH_FORBIDDEN');
      }
      await matched.route.handler(ctx);
    } catch (error) {
      if (res.headersSent) return;
      if (error instanceof ApiError) {
        respond(res, error.status, error.toPayload(requestId));
      } else {
        process.stderr.write(`[error] ${requestId} ${req.method} ${pathname}: ${error?.stack ?? error}\n`);
        respond(res, 500, {
          code: 'INTERNAL_ERROR',
          message: '服务内部错误',
          data: null,
          details: null,
          request_id: requestId,
        });
      }
    } finally {
      const ms = Date.now() - startedAt;
      process.stdout.write(`[http] ${requestId} ${req.method} ${pathname} ${res.statusCode} ${ms}ms\n`);
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      const address = server.address();
      resolve({ server, port: address.port, host: address.address });
    });
  });
}

const isMain = process.argv[1] && process.argv[1].endsWith('server.mjs');
if (isMain) {
  Promise.resolve().then(() => startServer())
    .then(({ port, host }) => {
      process.stdout.write(`CareerSim Agents backend listening on http://${host}:${port}${config.apiPrefix}\n`);
      process.stdout.write(`model_mode=${config.llm.mode} db=${config.dbPath}\n`);
    })
    .catch((error) => {
      process.stderr.write(`启动失败: ${error?.stack ?? error}\n`);
      process.exit(1);
    });
}
