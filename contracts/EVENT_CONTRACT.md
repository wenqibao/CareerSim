# CareerSim Agents · 事件合同（V1.1）

> 由 `backend/tools/gen-contracts.mjs` 生成；事件由后端业务动作触发，Agent 被动响应。

状态机：pending → processing → done | failed（最多重试 3 次，dedupe_key 幂等）

| 事件 | 触发条件 | 响应方 | 载荷要点 | 说明 |
| --- | --- | --- | --- | --- |
| `SESSION_STARTED` | 实训开始（POST /sessions/{id}/start） | 项目经理 Agent | `student_id`、`actor_id` | 派发首个开发工单并通知学员 |
| `TICKET_ASSIGNED` | 工单分配（创建时指派或 assign_ticket） | 通知模块 | `ticket_id`、`code`、`assignee_id` | 写入派发通知消息，不启动 Agent |
| `STUDENT_HELP_REQUESTED` | 学员请求技术指导（POST /sessions/{id}/mentor/messages） | 技术导师 Agent | `question`、`level`、`ticket_id`、`message_id` | 按 L1-L4 分级指导，考核模式限制 L2 |
| `CODE_SUBMITTED` | 学员提交代码快照（POST /sessions/{id}/submissions） | 测试工程师 Agent | `submission_id`、`ticket_id`、`attempt` | 启动验收测试；失败时追加 TEST_FAILED |
| `TEST_FAILED` | 真实测试失败（QA 执行提交快照测试后） | 测试工程师 Agent | `run_id`、`submission_id`、`ticket_id`、`failed`、`total` | 分析失败并创建缺陷工单 |
| `BUG_CREATED` | 缺陷工单创建 | 项目经理 Agent | `bug_ticket_id`、`code`、`parent_ticket_id`、`parent_code` | 安排返工、提升优先级并通知 |
| `TICKET_ACCEPTED` | 工单验收通过 | 项目经理 Agent | `ticket_id`、`code`、`run_id` | 推进下一工单；必要时生成交付记录 |
| `REQUIREMENT_CHANGE_READY` | 达到变更条件（基线开发工单通过） | 客户需求 Agent | `trigger_ticket`、`reason` | 客户在模板范围内发布新需求 |
| `REQUIREMENT_CHANGED` | 客户提出新需求 | 项目经理 Agent | `requirement_id`、`code`、`title` | 转为变更工单并排期 |
| `TRAINING_COMPLETED` | 达到结束条件（必需工单全部通过） | 岗位能力评估 Agent | `session_id` | 计算画像、生成报告并结束会话 |
| `PROFILE_UPDATED` | 能力画像更新 | 项目经理 Agent | `profile_id`、`version`、`total_score` | 推荐后续训练任务 |

## 约束

1. 事件具备唯一 ID、关联会话、载荷、处理状态、创建时间与因果关联（`parent_event_id`）
2. `dedupe_key` 唯一，重复触发不产生重复工单
3. 单事件最多处理 3 次；失败保留真实错误，不得标记成功
4. Agent 运行受最大步数与超时限制，超限记为 `terminated`，策略见 `agent_runs.status`
5. 模型调用失败必须显示真实失败状态，不得以规则文本冒充模型输出
