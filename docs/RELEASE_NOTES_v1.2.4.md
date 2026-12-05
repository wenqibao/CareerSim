# CareerSim Agents v1.2.4

本版本是 **v1.2.0 之后的缺陷修复版本**，不改变接口合同的主干语义，只补两个真实业务链问题。

## 修复

### 1. 模型模式下变更链缺客户 Agent（ISS-B-025，P0）

真实模型模式下，项目经理 Agent 可能在验收时抢先创建变更工单；原实现随后以"是否已有变更工单"判断是否发出需求变更事件，导致客户 Agent 永远不会被触发，变更工单也没有关联需求与来源事件。

修复后：

- 需求变更事件在项目经理 Agent 运行**之前**登记；
- 判据改为"客户是否已登记变更需求"，不再看"是否已有变更工单"；
- 变更类工单必须关联本会话已登记的客户需求，缺失时返回显式跳过而非越权建单；
- 已存在但未关联的变更工单会补写 `requirement_id` 与来源事件。

验收证据：

| 验证 | 结果 |
| --- | --- |
| 规则模式回归（构造 PM 抢建场景） | 8/8 |
| 真实模型链路（DeepSeek，PM 与客户均走模型） | 9/9 |
| 五类 Agent 真模型回归 | 5/5 检查通过 |

### 2. 学员看不到知识命中的资料名与摘录（ISS-B-026，P1）

同一场导师运行，经理端能看到命中的知识资料与摘录，学员端只显示"匹配资料 N 项"，无法核对。

修复后，学员视角的 `GET /agent-runs/{id}` 中，`search_knowledge` 成功调用会返回：

```json
{ "result": { "matches": [{ "file": "async-race-condition.md", "snippet": "…" }], "total": 2 } }
```

- 文件名去路径、摘录截断 400 字、最多 5 条；
- 过滤隐藏路径，保留命中顺序与真实计数（`total`）；
- 失败调用不暴露任何数据；经理视角保持完整原始结果。

## 验证汇总

| 项目 | 结果 |
| --- | --- |
| 单元测试 | 14/14 |
| 端到端自测 | 98/98 |
| 规则模式回归（ISS-B-025） | 8/8 |
| 真实模型链路（ISS-B-025） | 9/9 |

## 运行要求

- Node.js ≥ 22.5，零第三方依赖
- 不需要 Docker、数据库服务或云服务器
- 未配置模型密钥时自动使用规则模式

```powershell
git clone https://github.com/wenqibao/CareerSim.git
cd CareerSim
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

## 已知限制（与 v1.2.0 一致）

1. 容器级测试隔离仍未完成独立验收：默认 `ISOLATION_MODE=permission`，状态记为 `BLOCKED_PENDING_ENV`，不声明该项已通过。
2. 前端位于 `frontend/`，需 `npm ci` 后分别启动学生端与经理端。
3. 隐藏验收用例随仓库提供，仅供教学演示使用。

## 变更记录

详见 [CHANGELOG.md](CHANGELOG.md)。


