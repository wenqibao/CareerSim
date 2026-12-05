# 职境智训 CareerSim Agents

基于多 Agent 协同的虚拟企业岗位实训与能力评价平台（V1.1，严格职责边界修订版）。

> 本仓库按《CareerSim Agents V1.1 项目总体设计与三角色协同开发计划书》组织。
> 本分支包含统一 API、独立学生端和独立经理端。当前集成验证和发布条件见 [发布审查](docs/RELEASE_AUDIT.md)。

## 0. 启动本机后端

```powershell
git clone <本仓库地址> CareerSim
cd CareerSim
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

脚本检查 Node 版本、准备本机配置并启动后端。首次运行会初始化数据，以后启动只补充缺少的项目与模板。

- 后端地址：`http://127.0.0.1:8000/api/v1`（健康检查 `/health`）
- 演示账号：`student01 / Student@123`、`manager01 / Manager@123`
- 前端：启动方式见第 2 节
- 重置演示数据：`powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Reset`
- 本机教学预览可使用权限模式。正式部署需要 Docker 容器隔离。

## 1. 现在能跑什么

```powershell
cd backend
node tools/init.mjs              # 建库并补充缺少的目录数据
node tools/gen-contracts.mjs    # 生成 contracts/openapi.json 与合同文档
node tools/e2e.mjs               # 在独立测试库运行天气项目端到端回归
node src/server.mjs             # 启动后端 http://127.0.0.1:8000/api/v1
```

- 运行环境：Node.js ≥ 22.5（本机验证版本 24.21.0），**零第三方依赖**（`node:http` + `node:sqlite` + `node:test`）
- 项目目录包括企业天气查询系统维护、仓储库存台账维护和客户服务工单中心维护。各项目独立使用自己的代码、工单、知识资料和测试用例。
- 无网络依赖、无需 npm install；执行 `node tools/smoke.mjs` 可做 10 秒冒烟
- 详细说明见 [docs/A_TECH_DECISION.md](docs/A_TECH_DECISION.md)、[docs/SELFTEST_A.md](docs/SELFTEST_A.md)

## 2. 启动 PC 网页端

在 `frontend/` 执行 `npm ci`。分别在两个终端运行 `npm run dev:student` 和 `npm run dev:manager`。本机默认入口为学生端 `http://localhost:5173`、经理端 `http://localhost:5174`。`npm run build` 分别输出到 `frontend/student/dist` 和 `frontend/manager/dist`。环境变量见 [前端说明](frontend/README.md)。

### 本机预置账号

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| student01 / student02 / student03 | `Student@123` | 实训学员 |
| manager01 | `Manager@123` | 实训经理 |

密码以 PBKDF2-SHA256（12 万次迭代 + 随机盐）存储；登录返回不透明令牌，服务端可撤销。

### 绑定真实模型

本机展示使用 `5181`、`5182` 服务时，在名为 `CareerSim-release` 的展示检出下运行：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\configure-model.ps1 -RestartPreview
```

脚本默认以 DeepSeek 的 `deepseek-flash` 为例，在终端隐藏录入 API Key，保存到该检出的 `backend/.env`。如使用其他兼容服务，使用 `-BaseUrl` 与 `-Model` 指定服务商提供的基础地址及支持函数调用的模型 ID。普通后端部署可直接由环境配置注入 `LLM_BASE_URL`、`LLM_MODEL` 与 `LLM_API_KEY`，然后通过对应部署方式重启。环境变量覆盖文件配置。

经理登录后，在「报告与设置 → Agent 模型连接」点击「验证模型连接」，服务器会检查服务商能否返回函数调用。连接后通过启动新实训或在现有实训发起一次导师求助，查看新一轮「大模型模式」轨迹。历史规则运行继续显示当时的模式。服务商接口信息见 [DeepSeek 首次调用文档](https://api-docs.deepseek.com/quick_start/agent_integrations/)。

### 正式环境

使用独立持久化 `DATA_DIR`。通过环境变量管理器注入 `CAREERSIM_ACCOUNT_PASSWORD`，在 `backend/` 执行 `npm run create-user -- manager <账号> <姓名>` 创建首个经理账号。创建学员时使用 `student` 角色和独立密码。账号创建完成后清理当前进程的密码环境变量。

设定 `NODE_ENV=production`、`ISOLATION_MODE=container` 和实际两端的 `CORS_ORIGINS`，验证 Docker 守护进程和执行镜像。前端构建时配置实际 HTTPS 地址，两个站点的静态托管均需将页面路由回退到 `index.html`。正式环境使用新数据目录，并完成数据库及运行资料备份恢复核验。

## 3. 目录与归属（计划书第十四章）

```
backend/src                    A  业务接口、Agent、工具、调度、评价、测试执行器
backend/scenarios              A  场景工程、公开自测与项目知识资料
backend/hidden                 A  隐藏验收套件与阶段性参考实现（任何学员接口不可达）
backend/tests                  A  开发自测（见 docs/SELFTEST_A.md）
contracts                      A  API_CONTRACT.md / EVENT_CONTRACT.md / openapi.json
frontend/student               C  学员端应用
frontend/manager               C  经理端应用
tests/independent              B  独立验收测试（待 B 建立）
docs/evidence                  B  质量证据（当前存放 A 自测证据，B 可覆盖/追加）
```

## 4. 系统能力（A 已交付）

- **认证与权限**：账号密码、可撤销令牌、服务端角色与归属校验，客户端无法自报角色
- **会话与工作区**：项目/会话/工单/文件版本（乐观并发）、不可变提交快照、代码差异
- **真实测试执行**：隔离目录 + Node 权限模型 + 超时/输出限额，TAP 解析出逐用例结果
- **五类 Agent**：客户、项目经理、技术导师、测试工程师、能力评估，各自目标、上下文、工具白名单
- **事件驱动**：11 类事件、幂等去重、重试上限、因果关联，Agent 由事件触发而非人工点击
- **工单闭环**：待领取 → 进行中 → 待验收 → 验收中 → 待返工 → 已完成 → 归档
- **能力评价**：6 维度规则引擎，缺证据标记「未评估」，报告可追溯到测试运行与提交
- **经理端接口**：驾驶舱、学员、工单调度、运行监管、质量验收、报告，人工干预全程留痕且不能跳过验收

## 5. 关键约束（与计划书一致）

- A 不开发正式前端、不代 B 出质量结论、不代 C 制作演示视频
- 隐藏测试不出工作区：学员侧 `GET /test-runs/{id}` 返回脱敏用例名与空消息
- 经理不得直接改工单状态或代写学员代码（接口层面拒绝）
- 未配置模型时 Agent 以 `rule` 模式运行，并在运行记录与消息元数据中如实标注，**不得计为真实模型验收通过**

## 6. 当前证据

- `docs/evidence/e2e-run.json`：A 角色历史回归证据。当前分支的重新验证结果见 [发布审查](docs/RELEASE_AUDIT.md)。
- `docs/E2E_REPORT.md`：自测流程与关键数据摘要

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

