# A 角色技术决策记录（V1.1）

本文件记录 A 在实现核心后端时做出的、与计划书"推荐技术栈"不完全一致的选择与依据。
按计划书 2.1/25，A 只对自身职责范围内的实现方式负责；涉及范围变化的事项在"待负责人确认"中列明。

## D-01 后端运行时选用 Node.js 而非 Python/FastAPI

**计划书推荐**：Python、FastAPI、SQLite、SQLAlchemy 或轻量访问层。

**实际环境事实**（本机实测）：
- 宿主无法访问 PyPI（`https://pypi.org/simple/fastapi/` SSL 握手失败），`pip download fastapi` 无法完成；
- 随附 Python 运行时仅有标准库与 numpy/pandas/openpyxl 等，**没有** fastapi / uvicorn / pydantic / sqlalchemy / httpx；
- Node.js 24.21.0 可用，内置 `node:sqlite`、`node:http`、`node:test`、`fetch`。

**决策**：后端采用 Node.js 零依赖实现，`node:sqlite` 作为持久层。

**依据**：
1. 计划书 4.1 允许"A 优先实现可靠的轻量方案"，并允许"SQLAlchemy 或轻量访问层"；
2. 计划书要求"真实工具执行"与"真实测试执行"，Node 内置测试框架可直接在隔离目录执行学员 JS 代码，避免为同一场景维护两套运行时；
3. 零第三方依赖意味着 B/C 与本机部署不需要任何网络安装，降低演示风险（R-01 兜底）。

**代价与边界**：
- 不使用 OpenAPI 框架自动生成，改为"路由定义即合同"，由 `tools/gen-contracts.mjs` 生成 `openapi.json`（45 个接口），保证文档与实现同源；
- 接口语义、状态码、错误码与计划书 13.1/13.2 保持一致，前端可按合同接入；
- 若后续必须改为 FastAPI，合同与数据库结构可平移，影响面集中在 `backend/src/http` 与路由层。

## D-02 执行隔离使用 Node 权限模型而非 Docker

**决策**：测试执行在临时目录中进行，使用 `node --permission --allow-fs-read=<runDir> --allow-fs-write=<tmp>`，子进程环境变量白名单（不传递任何密钥/数据库路径），并施加 20s 超时与 16KB 输出上限。

**依据**：计划书 4.1 "Docker 或经验证的等效受限沙箱"。

**已知限制**：Node 权限模型不等同于容器级隔离（不限制网络系统调用）。当前场景为纯函数级状态层，无网络访问；若后续场景引入网络调用，需升级为容器或独立受限沙箱（见 ISSUE_TRACKER A-ISS-003）。

## D-03 工作区以 SQLite 为唯一事实源

**决策**：`project_files` 保存文件内容与版本号，磁盘目录按需物化（测试执行、排查），不做双向同步。

**理由**：提交快照要求"不可变、不可覆盖"，数据库行 + 版本号是最小可靠实现；避免磁盘与数据库双写不一致。

## D-04 公开测试使用受信任副本

**决策**：学员工作区包含 `tests/public/` 只读副本；执行时始终使用 `backend/scenarios/weather-console/tests/public/` 的原件覆盖。

**理由**：计划书 16.2 要求"测试绑定提交 ID 与套件版本"，学员修改测试不得改变验收结果；写入 `tests/` 会被后端拒绝（403）并记录 `FORBIDDEN_ATTEMPT`。

## D-05 事件与 Agent 的解耦

**决策**：所有 Agent 动作由 `business_events` 行触发（队列串行消费），事件处理器调用 Agent 运行时；Agent 运行失败会显式抛出，使事件进入重试/失败，**不会**静默标记成功。

**理由**：计划书 6.4 "关键 Agent 动作必须通过事件自动启动"；同时满足 23.3 "不得以规则文本冒充真实执行"。

## D-06 模型未配置时以规则模式运行并标注

**决策**：未配置 `LLM_BASE_URL/LLM_API_KEY/LLM_MODEL` 时，`agent_runs.mode = 'rule'`，消息 `meta.agent_mode = 'rule'`，`/sessions/{id}/agents` 返回 `model_mode: 'rule'` 与说明文案。

**理由**：计划书 23.3 允许"以明确标注的规则模式做基础机制验证"，但"不能将规则模式计为真实模型验收通过"。规则决策器依据真实数据库状态选择下一步动作（不是固定剧本），但仍需 B 在模型接入后复验。

## 待负责人确认（超出 A 权限）

1. 后端语言栈由 Python 改为 Node.js（D-01）是否接受；若不接受，A 需在可联网环境重做。
2. 前端目录 `frontend/` 由 C 建立，A 未创建任何前端文件；若 C 需要脚手架，需负责人明确授权 A 提供（当前未做）。
3. 场景从"Vue3 + Axios"转为"纯 JS 状态层 + 可注入客户端"，UI 视觉由 C 负责；若评审要求必须出现 Vue 组件，需要 C 在 `frontend/` 中实现查询界面。
