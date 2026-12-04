# 问题跟踪（A 角色发现的已知问题）

> 本表只登记 A 在开发自测中发现、尚未关闭的问题，**不代替 B 的独立缺陷清单**。
> 字段按计划书 2.3 定义；状态机：OPEN → ASSIGNED → FIXED → VERIFIED → CLOSED。

| 编号 | 发现角色 | 责任角色 | 版本 | 环境 | 复现步骤 | 预期 | 实际 | 证据 | 严重度 | 修复建议 | 状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A-ISS-001 | A | A / 负责人 | 1.1.0 | 本机 | 启动后端后查看 `GET /api/v1/meta/config` | Agent 调用真实模型 | `model_mode=rule`，未配置 `LLM_*` | `/meta/config`、`agent_runs.mode` | P1 | 配置模型网关与密钥后由 B 复验模型路径；未复验前演示口径必须说明"规则模式" | OPEN |
| A-ISS-002 | A | A | 1.1.0 | 本机 | 学员登录后调用 `GET /test-runs/{id}` | 隐藏用例名与消息不可见 | 已脱敏为 `hidden_case_#n` 且 message 为空 | e2e 断言"隐藏用例对学员脱敏" | P2 | 后续若新增文件/导出接口，需纳入同一脱敏规则并由 B 复核 | OPEN |
| A-ISS-003 | A | A / 负责人 | 1.1.0 | 本机 | 审视 `src/testing/executor.mjs` 执行方式 | 容器级隔离或等效受限沙箱 | 使用 Node 权限模型与注入式隐藏用例；仍未限制网络系统调用 | `docs/A_TECH_DECISION.md` D-02 | P1 | 需负责人决定是否引入容器（部署机无 Docker）；当前场景无网络调用 | OPEN |
| A-ISS-004 | A | A | 1.1.0 | 本机 | 进程崩溃时存在 `processing` 事件 | 重启后事件可恢复 | 已实现启动时将 `processing` 回置 `pending` 并重新调度 | `events.mjs startDispatcher` | P2 | 需 B 通过人为 kill 进程验证恢复行为 | OPEN |
| A-ISS-005 | A | A | 1.1.0 | 本机 | 学员未领单直接 `POST /sessions/{id}/submissions` | 提交被拒绝并给出状态说明 | 返回 409 `TICKET_STATE_INVALID` | 接口实现 | P3 | 属设计约束；前端应在未领单时禁用提交按钮 | OPEN |
| A-ISS-006 | A / B（独立复现） | A | 1.1.0 | 本机 | 经理 `PATCH /manager/tickets/{id}` 传入其他学员 `assignee_id` | 应校验该学员属于会话 | 已修复：非本会话学员返回 422 `ASSIGNEE_NOT_IN_SESSION`，合法指派仍 200，原学员主流程不被阻断；B 在 `5e49ff3` 复现为 P1（跨会话改派后原学员提交 403），修复提交 `ab0b239` | `docs/evidence/repro-a-iss-006.txt`（8/8）、e2e 断言 | **P1**（B 复核提升） | 已修复，待 B 独立复测 | FIXED |
| A-ISS-007 | A | B | 1.1.0 | 本机 | 以不同自测次数复算 `test_validation` 维度 | 评分规则需评审确认合理性 | 规则按文档执行，但权重与公式未经职业专家验证 | `docs/EVALUATION_RULES.md` | P2 | 由 B/负责人评审公式；如调整需升 `rules` 版本并同步合同 | OPEN |
| A-ISS-008 | A | C | 1.1.0 | 本机 | 前端读取 `GET /sessions/{id}/events` | 事件按发生顺序展示 | 后端按 `created_at` 升序返回 | 契约 | P3 | C 端需同时展示事件状态与失败原因，不得只画成功态 | OPEN |
| A-ISS-009 | A / B 静态确认 | A | 1.1.0 | 本机 | 审视隔离运行目录结构 | 学员代码不可读取隐藏用例文件 | 已修复：隐藏用例不再落盘，改写为绝对 file URL 后以 `-e` 注入并先清空 `process.argv`；运行目录只含学员工作区 | `backend/src/testing/executor.mjs`；e2e 运行目录实测无 `__hidden__/` | P2 | 残留风险：同一进程内存理论上可探测（非文件读取）；网络仍不受限（见 A-ISS-003） | FIXED |
| A-ISS-011 | A | 负责人 / B | 1.1.0 | 本机 | 新建会话后（未做任何提交）调用 `GET /sessions/{id}/evaluation` | 无证据维度应为「未评估」 | 「需求理解」按公式返回 `0`（`evaluated: true`，证据为未完成的工单编号） | `docs/evidence/api-samples.json` 的 `evaluation` 样本 | P3 | 建议加"无任何工单关闭且无提交 → null"的判定，但属评分规则口径变更，需负责人批准并升 `rules` 版本；本轮不改，交 B 评审 | OPEN |
| A-ISS-012 | A | A | 1.1.0 | 本机 | 学员提交后轮询 `GET /jobs/{id}` | `data.job.result` 应含 `run_id` 与统计（与 `docs/FRONTEND_INTEGRATION_NOTES.md` 一致） | 修复前 `result` 为 `{}`，前端拿不到本次测试运行 ID | `docs/evidence/repro-a-iss-006.txt` 步骤 3 的 job 输出、e2e 断言"提交任务的 job.result 含 run_id 与统计" | P3 | 已在 `CODE_SUBMITTED` 处理器回写 `submission_id/run_id/status/total/passed/failed`；无接口字段变更 | FIXED |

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
