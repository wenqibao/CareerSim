// 元信息：健康检查、Agent 目录、运行配置（不含任何密钥）。
import { config } from '../config.mjs';
import { all } from '../db/index.mjs';
import { agentList } from '../agents/registry.mjs';
import { detectDocker } from '../testing/isolation.mjs';
import { checkModelConnection, modelConfiguration } from '../agents/llm.mjs';

export const metaRoutes = [
  {
    method: 'GET',
    path: '/health',
    summary: '健康检查',
    tags: ['元信息'],
    auth: false,
    status: 200,
    async handler(ctx) {
      const users = all('SELECT COUNT(*) AS c FROM users')[0]?.c ?? 0;
      return ctx.ok({
        status: 'ok',
        time: new Date().toISOString(),
        db_ready: true,
        users,
        model_mode: config.llm.mode,
        isolation_mode: config.isolation.mode,
      });
    },
  },
  {
    method: 'GET',
    path: '/meta/agents',
    summary: '五类 Agent 目录与工具白名单',
    tags: ['元信息'],
    auth: true,
    status: 200,
    async handler(ctx) {
      return ctx.ok({ agents: agentList(), model_mode: config.llm.mode });
    },
  },
  {
    method: 'GET',
    path: '/meta/config',
    summary: '前端可见的运行配置',
    tags: ['元信息'],
    auth: true,
    status: 200,
    async handler(ctx) {
      const docker = detectDocker();
      return ctx.ok({
        api_prefix: config.apiPrefix,
        api_version: 'v1',
        rules_version: config.rulesVersion,
        model_mode: config.llm.mode,
        scenario_key: config.scenarioKey,
        ...(ctx.user?.role === 'manager' ? { model_config: modelConfiguration() } : {}),
        test_timeout_ms: config.testing.timeoutMs,
        agent_max_steps: config.agent.maxSteps,
        isolation_mode: config.isolation.mode,
        isolation_ready: config.isolation.mode === 'container' ? docker.available : true,
      });
    },
  },
  {
    method: 'POST',
    path: '/meta/model-check',
    summary: '经理验证模型服务连通和工具调用能力',
    tags: ['元信息'],
    auth: true,
    roles: ['manager'],
    status: 200,
    async handler(ctx) {
      return ctx.ok(await checkModelConnection());
    },
  },
];
