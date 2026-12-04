// 生成对外合同：contracts/openapi.json、contracts/API_CONTRACT.md、contracts/EVENT_CONTRACT.md、docs/DATA_SCHEMA.md
// 路由与合同同源，避免文档与实现漂移（B 角色核对一致性用）。
import fs from 'node:fs';
import path from 'node:path';
import { config, BACKEND_ROOT } from '../src/config.mjs';
import { routeDefs } from '../src/routes/index.mjs';
import { EVENT_CONTRACT, EVENT_STATUS_FLOW } from '../src/core/eventContract.mjs';

const CONTRACT_DIR = config.contractsDir;
const DOCS_DIR = path.resolve(BACKEND_ROOT, '..', 'docs');
fs.mkdirSync(CONTRACT_DIR, { recursive: true });
fs.mkdirSync(DOCS_DIR, { recursive: true });

const API_PREFIX = config.apiPrefix;

function openapiBody(bodyDef) {
  if (!bodyDef) return undefined;
  const properties = {};
  const required = [];
  for (const [name, desc] of Object.entries(bodyDef)) {
    properties[name] = { type: 'string', description: String(desc) };
    if (!String(desc).includes('可选')) required.push(name);
  }
  return {
    required: true,
    content: {
      'application/json': {
        schema: {
          type: 'object',
          properties,
          required,
        },
      },
    },
  };
}

function buildOpenApi() {
  const tags = [...new Set(routeDefs.map((d) => d.tags?.[0]).filter(Boolean))];
  const paths = {};
  for (const def of routeDefs) {
    const full = `${API_PREFIX}${def.path}`;
    const params = def.path
      .split('/')
      .filter((s) => s.startsWith(':'))
      .map((s) => ({
        name: s.slice(1),
        in: 'path',
        required: true,
        schema: { type: 'string' },
      }));
    paths[full] = paths[full] ?? {};
    paths[full][def.method.toLowerCase()] = {
      tags: def.tags ?? [],
      summary: def.summary,
      description: def.roles ? `仅限角色：${def.roles.join(', ')}` : undefined,
      security: def.auth ? [{ bearerAuth: [] }] : [],
      parameters: params,
      requestBody: openapiBody(def.body),
      responses: {
        [def.status ?? 200]: {
          description: '标准业务响应',
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/Envelope' },
            },
          },
        },
        401: { description: '未认证或令牌失效' },
        403: { description: '无权限或角色不符' },
        409: { description: '状态/版本冲突' },
        422: { description: '参数异常' },
      },
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'CareerSim Agents API',
      version: '1.1.0',
      description:
        '基于多 Agent 协同的虚拟企业岗位实训与能力评价平台后端接口合同。所有路径以 /api/v1 为前缀，统一响应 { code, message, data, request_id }。',
    },
    servers: [{ url: `http://localhost:${config.port}` }],
    tags: tags.map((name) => ({ name })),
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'opaque' },
      },
      schemas: {
        Envelope: {
          type: 'object',
          properties: {
            code: { oneOf: [{ type: 'integer' }, { type: 'string' }], description: '0 表示成功，其余为错误码' },
            message: { type: 'string' },
            data: { nullable: true },
            request_id: { type: 'string' },
          },
          required: ['code', 'message', 'request_id'],
        },
      },
    },
    paths,
  };
}

function buildApiContract() {
  const lines = [];
  lines.push('# CareerSim Agents · API 接口合同（V1.1）');
  lines.push('');
  lines.push('> 本文件由 `backend/tools/gen-contracts.mjs` 从路由定义自动生成，与实现同源。');
  lines.push('> 修改接口必须先改路由定义并重新生成，禁止前端自行虚构字段。');
  lines.push('');
  lines.push('## 1. 基础约定');
  lines.push('');
  lines.push(`- Base URL：\`http://localhost:${config.port}${API_PREFIX}\``);
  lines.push('- 认证：`Authorization: Bearer <access_token>`，登录返回不透明令牌，退出后立即失效');
  lines.push('- 响应包：`{ code, message, data, request_id }`，`code = 0` 表示成功');
  lines.push('- 状态码：401 未认证 / 403 无权限 / 404 不存在 / 409 状态或版本冲突 / 422 参数异常 / 500 服务异常');
  lines.push('- 长任务（测试、提交、导师求助）返回 `202 { job_id }`，轮询 `GET /jobs/{id}`（queued/running/succeeded/failed）');
  lines.push('- 隐藏验收用例：学员侧 `GET /test-runs/{id}` 返回脱敏用例名与空消息，不泄露实现');
  lines.push('');
  lines.push('## 2. 接口清单');
  lines.push('');
  const byTag = new Map();
  for (const def of routeDefs) {
    const tag = def.tags?.[0] ?? '其他';
    if (!byTag.has(tag)) byTag.set(tag, []);
    byTag.get(tag).push(def);
  }
  for (const [tag, defs] of byTag) {
    lines.push(`### ${tag}`);
    lines.push('');
    lines.push('| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const def of defs) {
      const role = def.auth === false ? '公开' : def.roles ? def.roles.join('/') : '登录用户';
      lines.push(`| ${def.method} | \`${def.path}\` | ${def.summary} | ${role} | ${def.status ?? 200} |`);
    }
    lines.push('');
  }
  lines.push('## 3. 关键字段');
  lines.push('');
  const bodyDefs = routeDefs.filter((d) => d.body && Object.keys(d.body).length > 0);
  lines.push('| 接口 | 字段约定 |');
  lines.push('| --- | --- |');
  for (const def of bodyDefs) {
    lines.push(
      `| ${def.method} ${def.path} | ${Object.entries(def.body)
        .map(([k, v]) => `${k}: ${v}`)
        .join('；')} |`,
    );
  }
  lines.push('');
  lines.push('## 4. 错误码');
  lines.push('');
  lines.push('| code | 含义 |');
  lines.push('| --- | --- |');
  const codes = [
    ['AUTH_REQUIRED', '未携带令牌或令牌无效'],
    ['AUTH_INVALID_CREDENTIALS', '账号或密码错误'],
    ['AUTH_DISABLED', '账号停用'],
    ['AUTH_TOO_MANY_ATTEMPTS', '登录尝试过于频繁'],
    ['AUTH_FORBIDDEN', '角色或资源归属不允许'],
    ['RESOURCE_NOT_FOUND', '资源不存在'],
    ['TICKET_STATE_INVALID', '工单状态不允许该操作'],
    ['TICKET_CODE_DUPLICATE', '工单编号重复'],
    ['FILE_VERSION_CONFLICT', '文件版本冲突（返回当前内容）'],
    ['VALIDATION_FAILED', '参数校验失败'],
    ['TEST_RUN_THROTTLED', '测试运行过于频繁'],
    ['REVIEW_BLOCKED_BY_TESTS', '测试未通过不得提交验收通过'],
    ['MANAGER_STATUS_FORBIDDEN', '经理不得直接改工单状态'],
    ['STATE_CONFLICT', '通用状态冲突'],
    ['INTERNAL_ERROR', '服务内部错误'],
  ];
  for (const [code, meaning] of codes) lines.push(`| \`${code}\` | ${meaning} |`);
  lines.push('');
  lines.push('## 5. 双端一致性要求');
  lines.push('');
  lines.push('- 学员端与经理端共用同一后端与同一会话数据；同一 `session_id` 的工单、测试、报告必须一致');
  lines.push('- 前端不得本地伪造业务状态；测试、工单状态只能由后端流转');
  lines.push('- 所有时间字段为 ISO8601（UTC）字符串');
  lines.push('');
  return lines.join('\n');
}

function buildEventContract() {
  const lines = [];
  lines.push('# CareerSim Agents · 事件合同（V1.1）');
  lines.push('');
  lines.push('> 由 `backend/tools/gen-contracts.mjs` 生成；事件由后端业务动作触发，Agent 被动响应。');
  lines.push('');
  lines.push(`状态机：${EVENT_STATUS_FLOW}`);
  lines.push('');
  lines.push('| 事件 | 触发条件 | 响应方 | 载荷要点 | 说明 |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const item of EVENT_CONTRACT) {
    lines.push(
      `| \`${item.type}\` | ${item.trigger} | ${item.responder} | ${item.payload.map((p) => `\`${p}\``).join('、')} | ${item.note} |`,
    );
  }
  lines.push('');
  lines.push('## 约束');
  lines.push('');
  lines.push('1. 事件具备唯一 ID、关联会话、载荷、处理状态、创建时间与因果关联（`parent_event_id`）');
  lines.push('2. `dedupe_key` 唯一，重复触发不产生重复工单');
  lines.push('3. 单事件最多处理 3 次；失败保留真实错误，不得标记成功');
  lines.push('4. Agent 运行受最大步数与超时限制，超限记为 `terminated`，策略见 `agent_runs.status`');
  lines.push('5. 模型调用失败必须显示真实失败状态，不得以规则文本冒充模型输出');
  lines.push('');
  return lines.join('\n');
}

function buildDataSchema() {
  const schema = fs.readFileSync(path.join(BACKEND_ROOT, 'src', 'db', 'schema.sql'), 'utf8');
  const tables = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
  const purposes = {
    users: '账号、角色与密码哈希',
    auth_sessions: '可撤销会话令牌（仅存哈希）',
    projects: '实训项目与场景绑定',
    task_templates: '可验收任务模板（标准需求）',
    requirements: '需求池（客户提出、模板范围内）',
    training_sessions: '实训会话（一次实训）',
    tickets: '工单与状态机',
    project_files: '工作区文件与版本（乐观并发）',
    code_submissions: '不可变提交快照',
    test_runs: '测试运行（公开/提交/回归）',
    test_results: '逐用例结果（含隐藏用例）',
    business_events: '事件队列与因果关联',
    agent_runs: 'Agent 运行记录（含 rule/model 模式）',
    tool_calls: '工具调用与结果',
    agent_messages: 'Agent 与学员消息',
    student_actions: '学员行为记录',
    skill_profiles: '能力画像（版本化）',
    evaluation_reports: '评价报告与证据覆盖',
    jobs: '异步任务状态',
    audit_logs: '人工干预与关键变更审计',
  };
  const lines = [];
  lines.push('# 数据结构说明（V1.1）');
  lines.push('');
  lines.push('> 由 `backend/src/db/schema.sql` 与生成脚本同步输出。允许合并表结构，但保留核心关联：');
  lines.push('> 学员 → 会话 → 工单/文件/提交/测试/事件/运行/评价。');
  lines.push('');
  lines.push('| 表 | 用途 |');
  lines.push('| --- | --- |');
  for (const table of tables) lines.push(`| \`${table}\` | ${purposes[table] ?? ''} |`);
  lines.push('');
  lines.push('## 关键关系');
  lines.push('');
  lines.push('- `tickets.session_id` → `training_sessions.id`；`tickets.parent_ticket_id` 记录返工父子关系');
  lines.push('- `code_submissions.ticket_id` → `tickets.id`；`snapshot` 为不可变 JSON 快照');
  lines.push('- `test_runs.submission_id` → `code_submissions.id`；`test_results.run_id` → `test_runs.id`');
  lines.push('- `business_events.parent_event_id` 记录事件因果；`agent_runs.trigger_event_id` 反查触发事件');
  lines.push('- `tool_calls.run_id` → `agent_runs.id`；`evaluation_reports.session_id` → `training_sessions.id`');
  lines.push('');
  return lines.join('\n');
}

const openapi = buildOpenApi();
fs.writeFileSync(path.join(CONTRACT_DIR, 'openapi.json'), `${JSON.stringify(openapi, null, 2)}\n`, 'utf8');
fs.writeFileSync(path.join(CONTRACT_DIR, 'API_CONTRACT.md'), buildApiContract(), 'utf8');
fs.writeFileSync(path.join(CONTRACT_DIR, 'EVENT_CONTRACT.md'), buildEventContract(), 'utf8');
fs.writeFileSync(path.join(DOCS_DIR, 'DATA_SCHEMA.md'), buildDataSchema(), 'utf8');

process.stdout.write(`已生成: ${CONTRACT_DIR}\\openapi.json\n`);
process.stdout.write(`已生成: ${CONTRACT_DIR}\\API_CONTRACT.md\n`);
process.stdout.write(`已生成: ${CONTRACT_DIR}\\EVENT_CONTRACT.md\n`);
process.stdout.write(`已生成: ${DOCS_DIR}\\DATA_SCHEMA.md\n`);
process.stdout.write(`接口数量: ${routeDefs.length}\n`);
