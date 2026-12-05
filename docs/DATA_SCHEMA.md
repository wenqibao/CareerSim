# 数据结构说明（V1.1）

> 由 `backend/src/db/schema.sql` 与生成脚本同步输出。允许合并表结构，但保留核心关联：
> 学员 → 会话 → 工单/文件/提交/测试/事件/运行/评价。

| 表 | 用途 |
| --- | --- |
| `users` | 账号、角色与密码哈希 |
| `auth_sessions` | 可撤销会话令牌（仅存哈希） |
| `projects` | 实训项目与场景绑定 |
| `task_templates` | 可验收任务模板（标准需求） |
| `requirements` | 需求池（客户提出、模板范围内） |
| `training_sessions` | 实训会话（一次实训） |
| `training_session_deletions` |  |
| `tickets` | 工单与状态机 |
| `project_files` | 工作区文件与版本（乐观并发） |
| `code_submissions` | 不可变提交快照 |
| `test_runs` | 测试运行（公开/提交/回归） |
| `test_results` | 逐用例结果（含隐藏用例） |
| `business_events` | 事件队列与因果关联 |
| `agent_runs` | Agent 运行记录（含 rule/model 模式） |
| `tool_calls` | 工具调用与结果 |
| `agent_messages` | Agent 与学员消息 |
| `student_actions` | 学员行为记录 |
| `skill_profiles` | 能力画像（版本化） |
| `evaluation_reports` | 评价报告与证据覆盖 |
| `jobs` | 异步任务状态 |
| `audit_logs` | 人工干预与关键变更审计 |

## 关键关系

- `tickets.session_id` → `training_sessions.id`；`tickets.parent_ticket_id` 记录返工父子关系
- `code_submissions.ticket_id` → `tickets.id`；`snapshot` 为不可变 JSON 快照
- `test_runs.submission_id` → `code_submissions.id`；`test_results.run_id` → `test_runs.id`
- `business_events.parent_event_id` 记录事件因果；`agent_runs.trigger_event_id` 反查触发事件
- `tool_calls.run_id` → `agent_runs.id`；`evaluation_reports.session_id` → `training_sessions.id`
