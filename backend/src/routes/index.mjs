// 路由汇总：同一份定义同时驱动 HTTP 服务与 OpenAPI 合同生成。
import { authRoutes } from './auth.mjs';
import { catalogRoutes } from './catalog.mjs';
import { workRoutes } from './work.mjs';
import { verifyRoutes } from './verify.mjs';
import { agenticRoutes } from './agentic.mjs';
import { managerRoutes } from './manager.mjs';
import { metaRoutes } from './meta.mjs';

export const routeDefs = [
  ...metaRoutes,
  ...authRoutes,
  ...catalogRoutes,
  ...workRoutes,
  ...verifyRoutes,
  ...agenticRoutes,
  ...managerRoutes,
];

export function registerRoutes(router) {
  for (const def of routeDefs) router.add(def);
  return router;
}
