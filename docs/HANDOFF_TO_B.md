# CareerSim Agents V1.1 · A → B 交接说明

| 项 | 内容 |
| --- | --- |
| 交付方 | A（核心开发） |
| 接收方 | B（独立检查与纠错） |
| 版本 / 提交 | V1.1 / `b95dd98`（分支 `main`，仓库 `wenqibao/CareerSim`） |
| 日期 | 2026-12-04 |
| 接口合同版本 | API v1（45 个接口）、事件合同 V1.1（11 类事件）、评分规则 `rules-1.1.0` |
| 结论 | 后端核心闭环可运行、可复现；**A 的开发自测不构成质量结论，验收标准与结论以你为准** |

---

## 1. 交接记录（计划书 18.3 最低格式）

| 字段 | 内容 |
| --- | --- |
| 任务编号 | A-01 ~ A-08（全部完成） |
| 变更文件 | 75 个，11,665 行；完整清单 `git show --stat b95dd98` |
| 启动方式 | `cd backend && node tools/init.mjs --reset && node src/server.mjs` |
| 接口合同 | `contracts/API_CONTRACT.md`、`contracts/openapi.json`、`contracts/EVENT_CONTRACT.md` |
| 已验证功能 | 见第 5 节"已验证清单"（72 条端到端断言 + 11 条单元断言） |
| 未完成事项 | 前端双端（C）、独立验收（B）、真实模型接入（需负责人配置 `LLM_*`） |
| 阻塞 | 无。运行环境限制见第 4 节 L-1 ~ L-5 |
| 下一步责任人 | B（B-01 起）；C 并行做前端；A 待缺陷回交 |

---

## 2. 先明确边界（计划书 2.1 / 2.2 / 25）

1. 你的职责是**独立验证 + 缺陷定位 + 受限纠错**；不替我补未实现模块，不替 C 做前端。
2. **通过结论必须来自你自己的真实测试**。不要复用 `backend/tools/e2e.mjs` 的输出作为验收证据——它是 A 的开发自测，可能与被测实现共享同一假设。
3. 允许你写最小补丁的前提（需同时满足，见 2.2）：
   - 问题属于**已交付且可复现**的既有功能明确错误；
   - 修复不改变业务语义、API 合同、架构；
   - 不存在其他角色正在并行修改同一文件。
4. 以下情况一律回交 A，不要自行实现：新增模块、未实现接口、核心算法/评分规则改造、数据库结构变更、安全架构调整。
5. 前端问题回交 C；接口契约问题回交 A 并由负责人批准变更。
6. 若发现文档与实现不一致：**以代码和真实测试为准**，同时按"文档缺陷"记一条问题单。

---

## 3. 五分钟上手

```powershell
cd C:\Users\w1763\Desktop\race_2\backend

node tools/init.mjs --reset     # 建库 + 预置账号/项目/任务模板（会清空 data/）
node tests/unit.test.mjs        # 单元自测 11 项
node tools/e2e.mjs              # 端到端自测 72 项（使用独立库 data/e2e.db）
node tools/smoke.mjs            # 冒烟
node src/server.mjs             # 启动 http://127.0.0.1:8000/api/v1
```

| 项 | 值 |
| --- | --- |
| 运行时 | Node.js ≥ 22.5（本机 24.21.0），**零第三方依赖**，无需 npm install |
| 端口 | `PORT=8000`，`HOST=127.0.0.1` |
| 学员账号 | `student01` / `student02` / `student03`，密码 `Student@123` |
| 经理账号 | `manager01`，密码 `Manager@123` |
| 数据 | `backend/data/caresim.db`（演示库）、`e2e.db`（自测库）、`runs/`（测试执行目录） |
| 隔离检查 | 用独立库跑，避免污染演示数据：`$env:DB_PATH='data/b-check.db'; node src/server.mjs` |

> 注意：单测与自测都用**文件重定向**方式运行即可；本机沙箱禁止子进程管道，不要用 `node --test tests/` 目录发现模式。

---

## 4. 代码地图（你大概只需要看这几处）

| 路径 | 作用 | 为什么你要看 |
| --- | --- | --- |
| `backend/src/core/auth.mjs` | PBKDF2 密码、令牌签发/撤销、角色校验 | B-02 认证与越权的核心 |
| `backend/src/core/events.mjs` | 事件消费、去重、重试、崩溃恢复 | B-03 幂等/重复工单 |
| `backend/src/services/tickets.mjs` | 工单状态机（`TRANSITIONS` 常量） | B-03 状态跳转是否可绕过 |
| `backend/src/services/files.mjs` | 版本乐观锁、测试目录保护、快照 | B-04 提交与版本冲突 |
| `backend/src/testing/executor.mjs` | 隔离执行、超时、TAP 解析、隐藏用例注入 | B-07 安全隔离重点 |
| `backend/src/agents/runtime.mjs` | 工具白名单、步数/超时/重复调用终止 | B-05 Agent 真实性 |
| `backend/src/services/evaluation.mjs` | 6 维度评分与"未评估"语义 | B-06 评分证据 |
| `backend/src/routes/manager.mjs` | 经理权限边界与审计 | B-02 / B-09 |
| `backend/src/db/schema.sql` | 20 张表结构 | 全量核对数据落库 |
| `backend/hidden/weather-console/**` | 隐藏用例 + 三阶段参考实现 | 设计你的独立用例 |
| `backend/scenarios/weather-console/**` | 学员工作区初始代码、公开用例、知识库 | 场景真实性核对 |
| `contracts/**` | 冻结的 API/事件合同 | B-01 合同一致性 |

---

## 5. 已验证 / 未验证（关键分界）

### 5.1 A 已验证（可复现，但请你自己再跑一遍判断）

- 认证：登录、错误密码、未带令牌、退出后令牌立即失效、登录限流
- 权限：学员访问经理端 403、经理访问学员专属接口 403、跨会话访问 403
- 会话：创建、启动、工作区播种（6 个文件）、PM 自动派发 DEV-001
- 工作区：文件读取/保存、版本冲突 409、`tests/` 修改被拒 403、差异
- 测试：公开套件 3/3；提交触发隐藏套件；失败→缺陷→返工；7 次真实运行
- 状态机：待领取→进行中→待验收→验收中→待返工→已完成；缺陷工单闭环父工单
- Agent：五类均有真实运行记录、工具调用可回溯、`mode` 如实标注、有终止状态
- 事件：28 条事件全部 `done`，无失败，因果链 `parent_event_id` 完整
- 评价：6/6 维度有证据，总分 87.5，报告与画像落库
- 经理端：驾驶舱真实统计、工单两端一致、人工干预留痕、禁止改状态、报告可查
- 合同：45 个接口由路由定义生成 `openapi.json`

### 5.2 A **未**验证（你的主场）

- 并发：同一工单并发提交、双开领取、并发保存同一文件
- 重复与重放：重复事件、重复点击提交、重复领取、重复分配
- 异常注入：超大请求体、畸形 JSON、路径穿越、超长字段、非 UTF-8
- 资源限制：CPU/内存、超时用例是否稳定终止、`infra_error` 与学员错误是否区分
- 隐藏用例泄露：能否通过任何接口/客户端手段取得隐藏用例内容（A-ISS-002 / A-ISS-009）
- 事件崩溃恢复：kill 进程后 `processing` 事件是否恢复（A-ISS-004）
- 真实模型：未配置 `LLM_*`，全部为 `rule` 模式，**不能计为模型验收通过**
- 前端双端联调、演示视频、双端一致性 UI（C / B-08）
- 评分规则合理性（权重与公式是原型建议，未做专家验证 A-ISS-007）

---

## 6. B-01 ~ B-09 逐项落点

### B-01 工程、依赖、配置、初始化、启动、API 合同、密钥

- 跑 `node tools/init.mjs --reset`，确认 4 用户 / 1 项目 / 4 模板；重复执行应幂等
- 跑 `node tools/gen-contracts.mjs`，确认生成 45 个接口且与 `contracts/` 一致（无 diff）
- 检查 `.env.example` 无真实密钥；`git ls-files | findstr .env` 应只有 `.env.example`
- 检查 `backend/data/` 未入库（`.gitignore` 第 6 行）

### B-02 认证、角色、归属、退出、错误密码

```powershell
$base = 'http://127.0.0.1:8000/api/v1'
$json = 'application/json'

# 错误密码：期望 401 AUTH_INVALID_CREDENTIALS
Invoke-RestMethod -Method Post -Uri "$base/auth/login" `
  -ContentType $json -Body '{"username":"student01","password":"wrong"}' -SkipHttpErrorCheck
```
- 学员令牌访问 `/manager/dashboard` → 403；经理令牌访问 `/students/me/profile` → 403
- 学员 A 访问学员 B 的 `/sessions/{id}` → 403（用 student01/student02 两个会话交叉验证）
- 退出后旧令牌再请求 → 401（令牌是服务端存储哈希，不是 JWT 自校验）

### B-03 会话、工单、状态、并发与重复事件

- 未领取直接提交 → 409 `TICKET_STATE_INVALID`
- 重复 `POST /tickets/{id}/claim` → 第二次 409（状态机拦截，不是前端拦截）
- 重复点提交 → 第一次提交后工单进入 `in_review`，第二次提交 409；`dedupe_key` 防的是**同一提交**被重复消费，不要指望它拦重复提交
- 观察 `GET /sessions/{id}/events`：同一 `ticket_id` 不应出现两条同类型未去重事件
- 状态机常量在 `backend/src/services/tickets.mjs` 的 `TRANSITIONS`，可对照计划书 7.1 表格逐条核对

### B-04 真实代码验收的辨别能力

这是最值得投入的部分。A 已准备三阶段参考实现：

| 版本 | 文件 | 应通过 | 应失败 |
| --- | --- | --- | --- |
| 初始缺陷 | `scenarios/.../starter/src/weatherStore.js` | public | race / errors / change |
| 只修竞态 | `hidden/.../reference/stage1_race.js` | public、race | errors、change |
| 修竞态+错误 | `hidden/.../reference/stage2_errors.js` | race、errors | change |
| 完整实现 | `hidden/.../reference/weatherStore.js` | 全部 | — |

- 用 `PUT /sessions/{id}/files/{fileId}` 写入上述版本，再提交，核对运行结果是否与表格一致
- 反向验证：故意写「让测试变绿但不修复问题」的代码（如吞掉异常）→ 应被 race/errors 套件发现
- 核对 `test_results` 与 `output_excerpt`：必须来自真实执行，不能是固定文本

### B-05 多 Agent 真实性、权限及因果链

- `GET /sessions/{id}/agent-runs`：应有 pm / qa / customer / evaluator（mentor 需先求助）
- `GET /agent-runs/{id}`：`tool_calls` 必须非空，参数与结果可读
- 越权工具：修改 `registry.mjs` 临时去掉某工具白名单后运行，应终止且记 `工具越权调用被拒绝`
- 终止条件：把 `AGENT_MAX_STEPS` 调到 2，Agent 应 `terminated` 而不是无限循环
- 因果关系：`agent_runs.trigger_event_id` → `business_events.id` 可追溯

### B-06 能力评分证据与覆盖

- 少做一步（如不做自测直接提交）后重跑，观察「测试验证」维度下降而非编造
- 空会话（只 start 不提交）调用 `GET /sessions/{id}/evaluation`：无证据维度必须 `score: null, evaluated: false`
- 对照 `docs/EVALUATION_RULES.md` 公式手算一次，确认与接口返回一致
- 规则公式属原型，评审意见记 A-ISS-007（回 A，不要自己改）

### B-07 安全隔离和数据保护

- 学员能否读到隐藏用例：`GET /test-runs/{id}` 返回 `hidden_case_#n` 且 `message` 为空；`output_excerpt` 为空
- 学员能否写 `tests/`：403，且 `student_actions` 记 `FORBIDDEN_ATTEMPT`
- 子进程环境变量白名单：`backend/src/testing/executor.mjs` 的 `safeEnv()`，确认不含 `LLM_*`/密钥
- 路径穿越：`PUT` 不涉及路径；`GET /sessions/{id}/files/{fileId}` 用 fileId，若你新增按路径接口需复核
- **已知弱点**：隐藏用例与学员代码在同一运行目录，Node 权限模型按目录授权（A-ISS-009）。请设计逃逸尝试：学员代码在导入期读取 `__hidden__/` 并通过测试输出外泄，验证是否有返回值通道

### B-08 双端集成

- 待 C 交付后进行；A 已放行 5173/5174 CORS
- 后端侧可先验：同一 `session_id` 的工单数、测试记录、报告在学员/经理两个令牌下一致

### B-09 缺陷处理及最终验收

- 按第 8 节定级与回交
- 最终以 `RELEASE_CHECKLIST.md` 的 G01~G25 逐项勾选，出具发布建议

---

## 7. 八个建议重点攻击面（按优先级）

| 序号 | 攻击面 | 关注点 | 关联已知问题 |
| --- | --- | --- | --- |
| 1 | 隐藏用例泄露 | 任何能读到用例名/断言/期望值的通道 | A-ISS-002、A-ISS-009 |
| 2 | 状态机绕过 | 是否可能不经过 `accepting` 直接 `done`；经理 PATCH 是否真的拦住 | — |
| 3 | 越权与归属 | 跨会话、跨角色、经理代写代码 | — |
| 4 | 并发与重放 | 并发提交/保存/领取；重复事件 | A-ISS-004 |
| 5 | 执行隔离 | 逃逸、资源耗尽、超时终止、`infra_error` 区分 | A-ISS-003 |
| 6 | 认证与令牌 | 令牌固定、退出未撤销、限流绕过 | — |
| 7 | 评分可信度 | 未评估语义、无证据出分、规则与文档一致性 | A-ISS-007 |
| 8 | 文档与实现漂移 | 合同、状态表、字段名 | — |

---

## 8. 复现片段（PowerShell 7，`-SkipHttpErrorCheck` 可看 4xx 响应体）

```powershell
$base = 'http://127.0.0.1:8000/api/v1'
$json = 'application/json'

$login = Invoke-RestMethod -Method Post -Uri "$base/auth/login" `
  -ContentType $json -Body '{"username":"student01","password":"Student@123"}'
$h = @{ Authorization = "Bearer $($login.data.access_token)" }

$projects = Invoke-RestMethod -Uri "$base/projects" -Headers $h
$p0 = $projects.data.projects[0].id
$s = Invoke-RestMethod -Method Post -Uri "$base/sessions" -Headers $h `
  -ContentType $json -Body (@{ project_id = $p0; mode = 'training' } | ConvertTo-Json)
$sid = $s.data.session.id
Invoke-RestMethod -Method Post -Uri "$base/sessions/$sid/start" -Headers $h | Out-Null

# 工单与文件
$tickets = Invoke-RestMethod -Uri "$base/sessions/$sid/tickets" -Headers $h
$files = Invoke-RestMethod -Uri "$base/sessions/$sid/files" -Headers $h
$store = $files.data.files | Where-Object { $_.path -eq 'src/weatherStore.js' }

# 版本冲突：期望 409 + details.current_content
$bad = @{ content = '// x'; base_version = 999 } | ConvertTo-Json
Invoke-RestMethod -Method Put -Uri "$base/sessions/$sid/files/$($store.id)" `
  -Headers $h -ContentType $json -Body $bad -SkipHttpErrorCheck

# 修改受信任测试：期望 403
$test = $files.data.files | Where-Object { $_.path -eq 'tests/public/weatherStore.test.js' }
$hack = @{ content = '//hack'; base_version = $test.version } | ConvertTo-Json
Invoke-RestMethod -Method Put -Uri "$base/sessions/$sid/files/$($test.id)" `
  -Headers $h -ContentType $json -Body $hack -SkipHttpErrorCheck
```

```powershell
# 经理不能跳过验收：期望 403 MANAGER_STATUS_FORBIDDEN
$m = Invoke-RestMethod -Method Post -Uri "$base/auth/login" `
  -ContentType $json -Body '{"username":"manager01","password":"Manager@123"}'
$mh = @{ Authorization = "Bearer $($m.data.access_token)" }
$tid = $tickets.data.tickets[0].id
Invoke-RestMethod -Method Patch -Uri "$base/manager/tickets/$tid" -Headers $mh `
  -ContentType $json -Body '{"status":"done","reason":"skip"}' -SkipHttpErrorCheck

# 学员不可运行隐藏套件：期望 403
Invoke-RestMethod -Method Post -Uri "$base/sessions/$sid/test-runs" `
  -Headers $h -ContentType $json -Body '{"suite":"race"}' -SkipHttpErrorCheck
```

---

## 9. 缺陷定级与回交流程

| 等级 | 定义 | 处理 |
| --- | --- | --- |
| P0 | 核心流程阻断、重大安全、真实性缺陷 | 必修并复验，回 A |
| P1 | 重要功能错误或演示不稳定 | 影响正式演示时必须修，回 A |
| P2 | 非核心功能问题 | 责任人按时间决定 |
| P3 | 体验与视觉建议 | 可延后，回 C |

问题单最低字段（计划书 2.3）：问题编号、发现角色、责任角色、当前版本/提交号、环境、复现步骤、预期结果、实际结果、证据（日志/截图/接口返回）、严重度、修复建议、处理状态（OPEN → ASSIGNED → FIXED → VERIFIED → CLOSED）、复测结果。

请把问题记到 `ISSUE_TRACKER.md` 的独立段落（不要改 A 的段落），A 修复时保留原始复现条件与差异说明。

---

## 10. A 自陈的已知问题（等你复核，不是结论）

| 编号 | 问题 | 影响 | 状态 |
| --- | --- | --- | --- |
| A-ISS-001 | 未配置模型，Agent 全为 `rule` 模式 | 不能宣称"真实模型验收通过" | OPEN（需负责人配 `LLM_*`） |
| A-ISS-002 | 隐藏用例仅在 API 层脱敏 | 新增导出/文件接口时需复核 | OPEN |
| A-ISS-003 | 未用容器，采用 Node 权限模型 | 不限制网络系统调用 | OPEN |
| A-ISS-004 | 事件崩溃恢复（`processing` → `pending`）已实现未验证 | 需 kill 进程实测 | OPEN |
| A-ISS-005 | 未领单提交直接 409 | 属设计约束 | 设计如此 |
| A-ISS-006 | 经理 PATCH 未校验 `assignee_id` 属于该会话 | 可能指派到无关学员 | OPEN（待你定级） |
| A-ISS-007 | 评分权重与公式为原型建议 | 不能作正式评价 | OPEN |
| A-ISS-008 | 事件时间线按 `created_at` 升序 | 前端需展示状态与失败原因 | 交 C |
| A-ISS-009 | 隐藏用例与学员代码同目录授权 | 理论可读，无返回值通道 | OPEN（重点） |

补充说明：返工轮次目前**不设上限**（原 `AGENT_MAX_REWORK_ATTEMPTS` 配置未实现，已从配置中移除，避免出现"有配置无行为"）。如需限制属 P1 增强，回 A。

---

## 11. 建议排期（对应计划书第十九章）

| 日期 | 你的动作 | 会合点 |
| --- | --- | --- |
| 12-04 | B-01 环境与依赖、B-02 认证与权限；建立 `tests/independent` | H1 合同（已完成，合同冻结） |
| 12-05 | B-03 状态机与幂等、B-05 Agent 真实性与越权 | H2 基础（后端已可用） |
| 12-06 | B-04 真实验收辨别、B-06 评分证据、B-07 安全隔离 | H3 核心闭环 |
| 12-07 | 回归、B-08 双端（待 C）、B-09 出具验收建议 | H4 集成 / H5 发布 |

冻结前提醒：12-07 中午后只修主责关键问题；不要为了"更完整"扩范围。

---

## 12. 签收与回填（B 填写）

| 项 | 内容 |
| --- | --- |
| 接收时间 | |
| 复核的提交号 | |
| 环境（Node/OS/端口） | |
| 首轮检查结论（通过 / 有条件通过 / 不通过） | |
| P0 数量 / 编号 | |
| P1 数量 / 编号 | |
| 阻塞项与需要 A 配合的事项 | |
| 下一步 | |

> A 的立场：本文档只说明"我交付了什么、我验证了什么、我没验证什么"。
> 是否存在缺陷、能否通过、是否可发布，由你的独立证据决定。
