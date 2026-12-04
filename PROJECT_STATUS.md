# 项目状态（角色分工与进度）

- 版本：V1.1（三角色严格职责边界修订版）
- 更新：2026-12-04
- 维护：A 角色维护本文件自身段落；B/C 只追加各自段落内容，不互改

## 1. 总体状态

| 角色 | 状态 | 说明 |
| --- | --- | --- |
| A 核心开发 | **已完成 A-01 ~ A-08** | 后端、Agent、工具、场景、测试执行器、评价、API 合同、初始化与端到端自测 |
| B 独立检查 | 未开始 | 仓库内尚无 `tests/independent`、`evidence/quality` |
| C 双端与展示 | 未开始 | 仓库内尚无 `frontend/`，无 Vue 应用与演示材料 |
| 负责人 | — | 待合并、验收与发布决策 |

## 2. A 任务完成情况

| 编号 | 工作内容 | 状态 | 证据 |
| --- | --- | --- | --- |
| A-01 | 初始化工程、FastAPI（等效轻量 HTTP）、SQLite、API 结构、事件合同、状态机 | 完成 | `backend/src`、`contracts/`、`docs/A_TECH_DECISION.md` |
| A-02 | 预置账号、密码哈希、令牌、认证、角色及归属检查 | 完成 | `users`/`auth_sessions`、e2e 认证 5 条断言 |
| A-03 | 项目、会话、工作区、工单、场景模板 | 完成 | `training_sessions`/`tickets`/`project_files`、天气场景初始缺陷 |
| A-04 | 代码读取、保存、差异、提交快照、隔离运行及测试 | 完成 | 隔离执行器、7 次真实测试运行、隐藏用例脱敏 |
| A-05 | Agent 注册、模型适配、结构化行动、权限白名单、事件与日志 | 完成 | `src/agents/*`、24 次 Agent 运行、`tool_calls` |
| A-06 | 客户、PM、导师、QA、评价五角色 | 完成 | 五 Agent 真实参与 e2e 全链路 |
| A-07 | 规则评分、评价报告、经理统计与管理接口 | 完成 | `evaluation.mjs`、`/manager/*`、`docs/EVALUATION_RULES.md` |
| A-08 | 完整端到端跑通 | 完成 | `docs/evidence/e2e-run.json`（72/72）、`docs/E2E_REPORT.md` |

**技术栈偏差**：后端由 Python/FastAPI 改为 Node.js 零依赖（`node:http` + `node:sqlite`），原因见 `docs/A_TECH_DECISION.md` D-01，需负责人确认。

## 3. 交付物清单（对应计划书第二十四章 A 段）

| 交付内容 | 位置 |
| --- | --- |
| 完整后端与数据库初始化 | `backend/src`、`backend/tools/init.mjs`、`backend/src/db/schema.sql` |
| 五类 Agent 与工具集 | `backend/src/agents/{registry,runtime,tools,planners,handlers}.mjs` |
| 场景与测试执行器 | `backend/scenarios/weather-console`、`backend/src/testing`、`backend/hidden` |
| 隔离配置与依赖说明 | `backend/.env.example`、`.gitignore`、`README.md` |
| API 与事件合同 | `contracts/API_CONTRACT.md`、`contracts/EVENT_CONTRACT.md`、`contracts/openapi.json` |
| 开发自测与已知限制 | `docs/SELFTEST_A.md`、`docs/E2E_REPORT.md`、`ISSUE_TRACKER.md` |

## 4. 服务与账号（本地演示）

| 项 | 值 |
| --- | --- |
| 后端地址 | `http://127.0.0.1:8000/api/v1`（`PORT` 可改） |
| 学员账号 | `student01` / `student02` / `student03`，密码 `Student@123` |
| 经理账号 | `manager01`，密码 `Manager@123` |
| C 端端口建议 | 学员端 5173、经理端 5174（后端已放行这两个来源的 CORS） |
| 数据文件 | `backend/data/caresim.db`（演示库）、`backend/data/e2e.db`（自测库） |

## 5. 给 B 的检查入口

0. **先读 [docs/HANDOFF_TO_B.md](docs/HANDOFF_TO_B.md)**：交接范围、A 已验证/未验证清单、B-01~B-09 逐项落点、可直接复制的复现命令、缺陷定级与回交规则；
1. 先跑 `node tools/init.mjs --reset` 与 `node tools/smoke.mjs`，确认环境与预置数据；
2. 按 B-01~B-09 建立独立测试，**不要复用 A 的自测脚本作为验收证据**；
3. 重点关注（A 自测未覆盖的部分）：
   - 并发提交、重复事件、重复点击的运行与验收行为
   - 文件版本冲突 409、路径穿越、超大请求体、畸形 JSON
   - 隐藏用例是否可能通过任何学员接口泄露
   - 超时用例是否稳定终止、`infra_error` 与学员错误是否正确区分
   - Agent 工具越权、提示注入、隐藏测试访问权限
4. 缺陷按 P0~P3 定级；P0/P1 回交 A（缺模块/改架构/前端问题分别回 A/C）。

## 6. 给 C 的接入说明

1. **合同已冻结**：以 `contracts/API_CONTRACT.md` 与 `contracts/openapi.json` 为准，`/api/v1` 前缀；
2. **认证**：`POST /auth/login` 取 `access_token`，之后 `Authorization: Bearer <token>`；退出会立即失效；
3. **异步**：运行公开测试、提交、求助均返回 `202 { job_id }`，轮询 `GET /jobs/{id}` 直到 `succeeded/failed`；
4. **工作区**：`GET /sessions/{id}/files` 拿版本号，`PUT /files/{fileId}` 必须带 `base_version`，冲突返回 409 且 `data.details.current_content` 是最新内容；
5. **隐藏用例**：学员侧 `GET /test-runs/{id}` 已脱敏（`hidden_case_#n`、空 message），前端不得展示隐藏用例细节，也不要试图绕过；
6. **空数据**：驾驶舱、能力画像、Agent 状态在无数据时返回 `null`/空数组，请展示空状态，不要画假曲线；
7. **禁止**：前端自造业务状态、Mock 后端数据、把规则模式说成模型运行（`/meta/config` 与 `/sessions/{id}/agents` 已返回 `model_mode`）。

## 7. 当前限制与风险

| 编号 | 限制 | 影响 | 处置 |
| --- | --- | --- | --- |
| L-1 | 未配置模型，Agent 以 `rule` 模式运行 | 不能宣称"真实模型验收通过" | 配置 `LLM_*` 后由 B 复验；界面与日志已标注 |
| L-2 | 未使用 Docker，采用 Node 权限模型隔离 | 不限制网络系统调用 | 当前场景无网络；引入网络场景需升级（A-ISS-003） |
| L-3 | 无正式前端 | 双端演示无法独立完成 | 由 C 按合同实现（C-01~C-08） |
| L-4 | 评分权重为原型建议 | 不能当作正式评价标准 | 报告已声明；B 不得据此判定教学效果 |
| L-5 | 测试执行串行、单机单进程事件队列 | 高并发场景未验证 | P1 增强项，需负责人决定是否投入 |

## 8. 下一阶段建议

1. 负责人确认技术栈偏差与场景形态（D-01、D-03）；
2. B 开始独立检查（B-01 环境与依赖、B-02 认证与权限优先）；
3. C 按 `contracts/openapi.json` 起两个独立 Vue 应用，先跑通登录/工作区/公开测试；
4. 三方在 H2（认证、会话、工单可用）会合后，再进入 H3（模型、工具、测试、事件闭环）。
