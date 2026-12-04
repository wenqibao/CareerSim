# CareerSim Agents v1.1.0

**职境智训 CareerSim Agents** —— 基于多 Agent 协同的虚拟企业岗位实训与能力评价平台。

学员在虚拟企业「企业天气查询系统」中领取工单、修改代码、提交验收；五类 Agent（客户、项目经理、技术导师、测试工程师、能力评估）协同完成派单、辅导、真实测试执行与六维能力评价；经理端负责调度、干预与质量验收。

## 本版本包含

- **零依赖后端**：`node:http` + `node:sqlite` + `node:test`，无需 `npm install`
- **45 个 REST 接口**、**20 张数据表**、**11 类事件**、**5 类 Agent**、**32 个 Agent 工具**
- **真实测试执行器**：四套件（public 3 / race 6 / errors 6 / change 3），隔离目录 + Node 权限模型 + 环境变量白名单 + 超时与输出限额 + TAP 解析
- **工单状态机**：待领取 → 进行中 → 待验收 → 验收中 → 待返工 → 已完成 → 归档，后端唯一校验
- **事件驱动调度**：幂等去重、失败重试、因果关联、崩溃后恢复
- **能力评价**：六维规则引擎、未评估语义、证据覆盖、报告与画像版本化
- **接口合同**：`contracts/API_CONTRACT.md`、`contracts/EVENT_CONTRACT.md`、`contracts/openapi.json`
- **一键启动脚本**：`scripts/start.ps1`
- **MIT 许可**

## 快速开始

```powershell
git clone https://github.com/wenqibao/CareerSim.git
cd CareerSim
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

脚本会自动校验 Node 版本、生成 `backend/.env`、初始化数据库并启动后端：

- API：`http://127.0.0.1:8000/api/v1`
- 健康检查：`http://127.0.0.1:8000/api/v1/health`
- 重置演示数据：`scripts\start.ps1 -Reset`

### 演示账号（仅本地演示）

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| student01 / student02 / student03 | `Student@123` | 实训学员 |
| manager01 | `Manager@123` | 实训经理 |

## 运行要求

- **Node.js ≥ 22.5**（使用内置 `node:sqlite`；已在 24.21.0 验证）
- **不需要 Docker**、不需要数据库服务、不需要云服务器
- 未配置模型密钥时自动使用**规则决策模式**，全部业务流程可正常演示

## 已知限制（如实说明）

1. **前端不在本仓库**：学员端/经理端界面由 C 角色在独立分支交付，尚未合入 `main`。本版本仓库可直接运行后端 API 与完整业务链路。
2. **容器级测试隔离未完成独立验收**：默认 `ISOLATION_MODE=permission`，具备隐藏用例源码保护、环境变量白名单、超时与输出限额，但**未禁止测试子进程联网**。容器方案（禁网、只读根、非特权、CPU/内存/PID 限额、隔离不可用即拒绝执行）已实现并提供一键复验脚本 `scripts/g22-reverify.ps1`，状态记为 `BLOCKED_PENDING_ENV`（缺独立 Docker 环境），**不声明该项已通过**。
3. **真实模型需自备密钥**：在 `backend/.env` 配置 `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`（OpenAI 兼容接口）后启用；未配置时 Agent 以规则模式运行并在接口中如实标注 `model_mode=rule`。
4. **隐藏验收用例随仓库提供**：为保证克隆后可完整运行，`backend/hidden/` 包含验收套件与阶段性参考实现；本项目为教学演示用途，若用于真实教学需将其移出公开仓库。

## 验证情况

开发侧自测（`v1.1.0` 标签对应提交）：

| 项目 | 结果 |
| --- | --- |
| 端到端自测（真实 HTTP + 真实测试执行） | 82/82 |
| 单元测试 | 11/11 |
| 隐藏用例隔离自检（学员侧不可读） | 10/10 |
| 旧数据库敏感信息脱敏回归 | 25 次运行 / 0 命中 |
| 容器隔离探针（Docker 29.10.1） | 4/4（禁网、只读根、`/tmp` 可写、内存超限 `exit=137`） |

独立验收（B 角色，基于同一提交）记录：6 项 PASS、16 项 PASS_WITH_LIMITATIONS、3 项 BLOCKED（容器隔离独立验收、正式冻结、合并后测试）。**未声明合并或发布已获批准。**

## 目录结构

```
backend/     后端：45 接口、5 Agent、测试执行器、场景与隐藏用例
contracts/   接口与事件合同（openapi.json 由路由定义生成）
docs/        技术决策、自测说明、隔离方案、决策记录、交接文档
scripts/     start.ps1（一键启动）、g22-reverify.ps1（隔离复验）
docker/      可选的测试执行沙箱镜像定义
```

## 变更记录

详见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

[MIT License](LICENSE) © 2026 wenqibao
