# 问题跟踪（A 角色发现的已知问题）

> 本表只登记 A 在开发自测中发现、尚未关闭的问题，**不代替 B 的独立缺陷清单**。
> 字段按计划书 2.3 定义；状态机：OPEN → ASSIGNED → FIXED → VERIFIED → CLOSED。

| 编号 | 发现角色 | 责任角色 | 版本 | 环境 | 复现步骤 | 预期 | 实际 | 证据 | 严重度 | 修复建议 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-ISS-001 | A / B | A | 1.1.0 | 本机 | B 复验 `11e1109` 时：QA 重复 submit_review 冲突、PM 用不存在的 DEV-001、运行仍标 succeeded | 五类 Agent 真实事件驱动、工具调用零失败、运行摘要能表达部分失败 | 已修复：submit_review 幂等、工单支持编号解析、模型上下文注入真实 ID、assignee 校验（去外键崩溃）、运行暴露 tool_error_count/partial；`verify-model` 改为真实事件触发 Customer/Evaluator。复测：五类 `mode=model`、**0 次工具失败** | `docs/evidence/model-verification.json`（`1bd9f4b` 之后版本）；B 前轮 E-B-01 | P0 门禁 | 待 B 复验 | FIXED |
| A-ISS-002 | A | A | 1.1.0 | 本机 | 学员登录后调用 `GET /test-runs/{id}` | 隐藏用例名与消息不可见 | 已脱敏为 `hidden_case_#n` 且 message 为空 | e2e 断言"隐藏用例对学员脱敏" | P2 | 后续若新增文件/导出接口，需纳入同一脱敏规则并由 B 复核 | OPEN |
| A-ISS-003 | A / B | 负责人 / A | 1.1.0 | 本机 | 审视 `src/testing/executor.mjs` 执行方式 | 容器级隔离或等效受限沙箱 | 仍未禁网：自检 `net.connect(127.0.0.1:9) → ECONNREFUSED`；隐藏源码通道已修复并由 B VERIFIED。**负责人已书面选择"接受风险"**（`docs/RISK_ACCEPTANCE.md`），不实施容器/防火墙 | `docs/evidence/isolation-check.txt`、`docs/RISK_ACCEPTANCE.md` | P0 门禁 | 风险已接受，但 **G22 不判通过**；演示须如实说明 | OPEN（风险已接受） |
| A-ISS-004 | A | A | 1.1.0 | 本机 | 进程崩溃时存在 `processing` 事件 | 重启后事件可恢复 | 已实现启动时将 `processing` 回置 `pending` 并重新调度 | `events.mjs startDispatcher` | P2 | 需 B 通过人为 kill 进程验证恢复行为 | OPEN |
| A-ISS-005 | A | A | 1.1.0 | 本机 | 学员未领单直接 `POST /sessions/{id}/submissions` | 提交被拒绝并给出状态说明 | 返回 409 `TICKET_STATE_INVALID` | 接口实现 | P3 | 属设计约束；前端应在未领单时禁用提交按钮 | OPEN |
| A-ISS-006 | A / B 独立复现 | A | 1.1.0 | 本机 | 经理 `PATCH /manager/tickets/{id}` 传入其他学员 `assignee_id` | 应校验该学员属于会话 | 已修复：跨会话改派 422 `ASSIGNEE_NOT_IN_SESSION`，合法指派 200，原学员主流程不阻断 | B 在 `e941496` 独立复测 VERIFIED（`iss006-targeted.log`）；`docs/evidence/repro-a-iss-006.txt` | **P1** | 已修复并经 B 复核，关闭 | CLOSED |
| A-ISS-007 | A | B | 1.1.0 | 本机 | 以不同自测次数复算 `test_validation` 维度 | 评分规则需评审确认合理性 | 规则按文档执行，但权重与公式未经职业专家验证 | `docs/EVALUATION_RULES.md` | P2 | 由 B/负责人评审公式；如调整需升 `rules` 版本并同步合同 | OPEN |
| A-ISS-008 | A | C | 1.1.0 | 本机 | 前端读取 `GET /sessions/{id}/events` | 事件按发生顺序展示 | 后端按 `created_at` 升序返回 | 契约 | P3 | C 端需同时展示事件状态与失败原因，不得只画成功态 | OPEN |
| A-ISS-009 | A / B | A | 1.1.0 | 本机 | 学员代码读取隐藏用例源码 | 学员侧任何通道都不可读 | 已改为 stdin fd 注入 + 清空 argv/execArgv + 源码移出可读路径 + TAP 移出运行目录 | **B 在 `ee317c7` 独立 marker 探针 VERIFIED**（argv/execArgv/stdin/上级与隐藏目录均无 marker）；`docs/evidence/isolation-check.txt` | P1 | 已修复并经 B 复核，关闭（仅覆盖隐藏源码通道，不代表 G22 通过） | CLOSED |
| A-ISS-011 | A | 负责人 / B | 1.1.0 | 本机 | 新建会话后（未做任何提交）调用 `GET /sessions/{id}/evaluation` | 无证据维度应为「未评估」 | 「需求理解」按公式返回 `0`（`evaluated: true`，证据为未完成的工单编号） | `docs/evidence/api-samples.json` 的 `evaluation` 样本 | P3 | 建议加"无任何工单关闭且无提交 → null"的判定，但属评分规则口径变更，需负责人批准并升 `rules` 版本；本轮不改，交 B 评审 | OPEN |
| A-ISS-012 | A | A | 1.1.0 | 本机 | 学员提交后轮询 `GET /jobs/{id}` | `data.job.result` 含 `run_id` 与统计 | 已回写 `submission_id/run_id/status/total/passed/failed` | B 在 `e941496` 独立复测 VERIFIED（`api-summary.json` 一致） | P3 | 已修复并经 B 复核，关闭 | CLOSED |
| A-ISS-014 | B（ISS-B-B-20261204T064908Z-a7e163-01） | A | 1.1.0 | 本机 | 启动会话后查 PM 创建的 DEV-001 | `tickets.source_event_id` 应等于触发事件 ID | 修复前为 NULL（`create_ticket` 未传 `ctx.trigger.eventId`） | **B 在 `1a899fe` 独立 VERIFIED**（因果探针三true、e2e 75/75）；A 实现与 B 补丁语义等价 | P1 | 已修复并经 B 复核，关闭 | CLOSED |
| A-ISS-015 | C | A | 1.1.0 | 本机 | 变更需求落地后查 `tickets.requirement_id` | 应等于触发 `REQUIREMENT_CHANGED` 的需求 ID | 已修复：`create_ticket` 传并校验 `requirementId`（跨会话 404） | **B 在 `1bd9f4b` 独立 VERIFIED**（e2e 76/76、字段相等、跨会话 404） | P2 | 已修复并经 B 复核，关闭 | CLOSED |
| A-ISS-016 | B | A | 1.1.0 | 本机 | 查 `A-20261204T072954Z-sq6p8w` 的 `04_GIT_DELIVERY.md` | 文档 SHA 应与实际提交一致 | 该包 04 写了不存在的 `11e110976f3a…`，实际为 `11e11096330eb…` | 本轮 04 使用 `git rev-parse` 实值；B `E-B-03` | P2 | 已纠正；后续所有包的 commit 一律取实际 rev-parse 结果 | FIXED |
| A-ISS-017 | C | A | 1.1.0 | 本机 | 学员端查看 BUG-001 列表与详情 | 不得出现隐藏验收用例名称 | 修复前缺陷标题含隐藏用例名（`摘要（H1 …；H2 …）`） | 已修复：决策器只传失败原因，用例名进内部消息；工具侧再剥离长括号枚举；e2e 断言无 `[A-Z]\d ` 泄漏（77/77） | P1 | 待 B 独立复验 | FIXED |

## 跨角色（C → A）

| 编号 | 发现角色 | 责任角色 | 内容 | 本轮处置 | 状态 |
| --- | --- | --- | --- | --- | --- |
| C-DEP-001 | C | A | C 于基线 `01c50db` 看不到 A 合同、`localhost:8000` 不可达、缺 CORS 与账号交付方式（P0 联调阻断） | A 本轮提供冻结合同、启动说明、CORS 放行来源、账号与真实响应样本；见 `docs/FRONTEND_INTEGRATION_NOTES.md`、`docs/evidence/api-samples.json`、交互包 `02_HANDOFF.md` 的 `REQ-A-*-01` | ASSIGNED（待 C 复测后置 VERIFIED） |

## 已关闭

| 编号 | 问题 | 修复 | 验证 |
| --- | --- | --- | --- |
| A-ISS-000 | 测试结果未映射 `case_name` 导致 `test_runs` 写入失败 | 执行器改为显式映射字段 | e2e 全量通过 |
| A-ISS-00A | 隐藏套件目录调整后 `select_test_suite` 找不到 `race/errors` 套件 | 注册四个套件并重建目录 | e2e 三次失败-修复循环通过 |
| A-ISS-00B | 结项条件在"未来工单尚未创建"时误判，提前触发 TRAINING_COMPLETED | 改为模板全部创建且验收通过才结项，在 TICKET_ACCEPTED 后判定 | 事件序列中 TRAINING_COMPLETED 位于最后 |
| A-ISS-00C | Agent 工具连续重复调用导致 QA 在验收通过后被终止 | 决策器补 `submit_review` 已调用即结束 | 24 次运行全部 succeeded |
