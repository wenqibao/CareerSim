# A 自测说明（开发自测 ≠ 质量结论）

A 只声明"开发自测结果"；独立验收、缺陷定级与发布建议由 B 出具（计划书 15.2）。

## 1. 环境

| 项 | 值 |
| --- | --- |
| Node.js | 24.21.0（要求 ≥ 22.5，因需要 `node:sqlite`） |
| 依赖 | 无第三方依赖，无需 npm install |
| 数据目录 | `backend/data/`（数据库、工作区物化、测试运行目录），已 gitignore |
| 端口 | 默认 8000（可用 `PORT` 覆盖） |

## 2. 命令

```powershell
cd backend

node tools/init.mjs            # 初始化（幂等）
node tools/init.mjs --reset    # 清空数据库与运行目录后重建预置数据
node tools/gen-contracts.mjs   # 从路由定义生成 openapi.json 与合同文档
node tools/smoke.mjs           # 冒烟：健康检查 + 登录 + 项目 + Agent 目录
node tools/api-samples.mjs     # 采集真实请求/响应样本（交 C 联调用，自动脱敏）
node tools/repro-a-iss-006.mjs # A-ISS-006 定向复现（跨会话改派拒绝 + 主流程不阻断）
node tools/check-isolation.mjs  # A-ISS-009 隔离自检（argv/execArgv/stdin/目录/env 泄露通道）
node tests/unit.test.mjs       # 单元自测（11 项：diff/TAP/哈希/路径安全/权重）
node tools/e2e.mjs             # 端到端自测（会重建 data/e2e.db，不影响演示库）
node src/server.mjs            # 启动服务
```

> 不使用 `node --test tests/` 目录发现模式：本机沙箱禁止子进程管道，
> 单文件直接执行同样运行 `node:test` 并正确返回退出码。

## 3. 自测覆盖

| 文件 | 覆盖点 |
| --- | --- |
| `tests/unit.test.mjs` | 行级 diff、TAP 解析、ID/哈希、密码校验、路径穿越防护、评分维度权重（11 项） |
| `tools/smoke.mjs` | 服务可启动、数据库可读、预置账号可登录、Agent 目录为 5 类 |
| `tools/e2e.mjs` | 认证与越权、会话与派单、公开测试、真实失败→缺陷→返工、部分修复、变更需求、交付评价、双端一致、令牌撤销（72 断言） |
| `scenarios/weather-console/tests/public` | 学员可见的公开用例（3 条），执行时用受信任副本 |
| `hidden/weather-console/{race,errors,change}` | 隐藏验收（race 6、errors 6、change 3），学员侧脱敏 |

## 4. 手工验证要点（B 可直接复用）

```powershell
# 1) 隐藏用例不可见
#    学员登录 → GET /sessions/{id}/test-runs → 取失败运行 → GET /test-runs/{id}
#    期望：hidden 用例名形如 hidden_case_#1，message 为空

# 2) 版本冲突
#    GET /sessions/{id}/files → 取 file_id 与 version
#    用同一 base_version 连续 PUT 两次 → 第二次返回 409 FILE_VERSION_CONFLICT（data.details.current_content 为最新内容）

# 3) 学员改测试被拒
#    PUT tests/public/weatherStore.test.js → 403 + 记录 FORBIDDEN_ATTEMPT

# 4) 经理不能跳过验收
#    PATCH /manager/tickets/{id} {"status":"done"} → 403 MANAGER_STATUS_FORBIDDEN

# 5) 幂等
#    同一 submission 触发的 CODE_SUBMITTED 只有一条事件（dedupe_key 唯一）
```

## 5. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `Cannot find module 'node:sqlite'` | Node < 22.5 | 升级 Node |
| 端口占用 | 8000 已被使用 | `PORT=8100 node src/server.mjs` |
| 测试运行 `infra_error` | 测试套件路径缺失或子进程启动失败 | 检查 `backend/hidden|scenarios` 目录与 Node 路径 |
| Agent 全为 `rule` | 未配置 `LLM_*` | 属预期；配置后 `mode` 变为 `model`，需 B 复验 |
