# 职境智训 CareerSim Agents

基于多 Agent 协同的虚拟企业岗位实训与能力评价平台（V1.1，严格职责边界修订版）。

> 本仓库按《CareerSim Agents V1.1 项目总体设计与三角色协同开发计划书》组织。
> **当前进度：A 角色（核心开发）已完成 A-01 ~ A-08，后端可独立运行并通过端到端自测；B、C 角色工作区为空，等待各自开展。**

## 0. 评委快速开始（3 步）

```powershell
git clone <本仓库地址> CareerSim
cd CareerSim
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

脚本会自动：校验 Node 版本 → 生成 `backend/.env` → 初始化数据库 → 启动后端。

- 后端地址：`http://127.0.0.1:8000/api/v1`（健康检查 `/health`）
- 演示账号：`student01 / Student@123`、`manager01 / Manager@123`
- 前端：位于 `frontend/`（C 角色交付），启动方式见第 2 节
- 重置演示数据：`powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Reset`
- **不需要 Docker**；Docker 仅用于可选的容器级测试隔离

## 1. 现在能跑什么

```powershell
cd backend
node tools/init.mjs --reset     # 建库 + 预置账号/项目/任务模板
node tools/gen-contracts.mjs    # 生成 contracts/openapi.json 与合同文档
node tools/e2e.mjs              # 端到端自测（真实 HTTP + 真实测试执行），72 项断言
node src/server.mjs             # 启动后端 http://127.0.0.1:8000/api/v1
```

- 运行环境：Node.js ≥ 22.5（本机验证版本 24.21.0），**零第三方依赖**（`node:http` + `node:sqlite` + `node:test`）
- **Docker 为可选项**：仅当需要容器级测试隔离时使用。默认 `ISOLATION_MODE=permission`（Node 权限模型 + 环境白名单 + 超时/输出限额），普通用户无需安装 Docker
- 无网络依赖、无需 npm install；执行 `node tools/smoke.mjs` 可做 10 秒冒烟
- 详细说明见 [docs/A_TECH_DECISION.md](docs/A_TECH_DECISION.md)、[docs/SELFTEST_A.md](docs/SELFTEST_A.md)

## 2. 预置账号（仅本地演示）

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| student01 / student02 / student03 | `Student@123` | 实训学员 |
| manager01 | `Manager@123` | 实训经理 |

密码以 PBKDF2-SHA256（12 万次迭代 + 随机盐）存储；登录返回不透明令牌，服务端可撤销。

## 3. 目录与归属（计划书第十四章）

```
backend/src                    A  业务接口、Agent、工具、调度、评价、测试执行器
backend/scenarios              A  场景工程（企业天气查询系统，含初始缺陷）
backend/hidden                 A  隐藏验收套件与阶段性参考实现（任何学员接口不可达）
backend/tests                  A  开发自测（见 docs/SELFTEST_A.md）
contracts                      A  API_CONTRACT.md / EVENT_CONTRACT.md / openapi.json
frontend/student               C  学员端应用（待 C 建立）
frontend/manager               C  经理端应用（待 C 建立）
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

- `docs/evidence/e2e-run.json`：72/72 断言通过，覆盖登录 → 派单 → 公开测试 → 失败返工 → 部分修复 → 变更需求 → 交付评价 → 双端一致
- `docs/E2E_REPORT.md`：自测流程与关键数据摘要

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

