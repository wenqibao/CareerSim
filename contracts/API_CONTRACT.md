# CareerSim Agents · API 接口合同（V1.1）

> 本文件由 `backend/tools/gen-contracts.mjs` 从路由定义自动生成，与实现同源。
> 修改接口必须先改路由定义并重新生成，禁止前端自行虚构字段。

## 1. 基础约定

- Base URL：`http://localhost:8000/api/v1`
- 认证：`Authorization: Bearer <access_token>`，登录返回不透明令牌，退出后立即失效
- 响应包：`{ code, message, data, request_id }`，`code = 0` 表示成功
- 状态码：401 未认证 / 403 无权限 / 404 不存在 / 409 状态或版本冲突 / 422 参数异常 / 500 服务异常
- 长任务（测试、提交、导师求助）返回 `202 { job_id }`，轮询 `GET /jobs/{id}`（queued/running/succeeded/failed）
- 隐藏验收用例：学员侧 `GET /test-runs/{id}` 返回脱敏用例名与空消息，不泄露实现

## 2. 接口清单

### 元信息

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/health` | 健康检查 | 公开 | 200 |
| GET | `/meta/agents` | 五类 Agent 目录与工具白名单 | 登录用户 | 200 |
| GET | `/meta/config` | 前端可见的运行配置 | 登录用户 | 200 |
| POST | `/meta/model-check` | 经理验证模型服务连通和工具调用能力 | manager | 200 |

### 认证

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| POST | `/auth/login` | 账号密码登录 | 公开 | 200 |
| GET | `/auth/me` | 当前用户与角色 | 登录用户 | 200 |
| POST | `/auth/logout` | 退出并撤销令牌 | 登录用户 | 200 |

### 项目

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/projects` | 可用项目列表 | 登录用户 | 200 |
| GET | `/projects/:id` | 项目详情与任务模板 | 登录用户 | 200 |

### 会话

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| POST | `/sessions` | 创建实训会话（经理可指定 student_id） | 登录用户 | 201 |
| GET | `/sessions` | 本人历史会话（经理可查全部） | 登录用户 | 200 |
| GET | `/sessions/:id` | 会话详情 | 登录用户 | 200 |
| DELETE | `/sessions/:id` | 删除本人自行创建的训练（考核与经理分配不可删除） | student | 200 |
| POST | `/sessions/:id/start` | 开始实训（播种工作区并触发 PM 派单） | 登录用户 | 200 |
| GET | `/sessions/:id/progress` | 实训进度 | 登录用户 | 200 |

### 工单

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/sessions/:id/tickets` | 会话工单列表 | 登录用户 | 200 |
| GET | `/tickets/:id` | 工单详情 | 登录用户 | 200 |
| POST | `/tickets/:id/claim` | 领取工单（待领取/待返工 → 进行中） | 登录用户 | 200 |

### 工作区

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/sessions/:id/files` | 工作区文件树 | 登录用户 | 200 |
| GET | `/sessions/:id/files/:fileId` | 读取授权文件内容 | 登录用户 | 200 |
| PUT | `/sessions/:id/files/:fileId` | 保存文件与版本检查（冲突返回 409） | 登录用户 | 200 |
| GET | `/sessions/:id/diff` | 代码差异（相对初始版本） | 登录用户 | 200 |

### 验证

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| POST | `/sessions/:id/test-runs` | 运行公开测试（202 + job_id） | 登录用户 | 202 |
| GET | `/sessions/:id/test-runs` | 会话测试记录 | 登录用户 | 200 |
| GET | `/test-runs/:id` | 测试详情（学员侧隐藏用例脱敏） | 登录用户 | 200 |
| POST | `/sessions/:id/submissions` | 提交代码快照并触发真实验收（202 + job_id） | 登录用户 | 202 |
| GET | `/sessions/:id/submissions` | 提交记录 | 登录用户 | 200 |
| GET | `/jobs/:id` | 异步任务状态 | 登录用户 | 200 |

### Agent

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/sessions/:id/agents` | 五类 Agent 状态与最近运行 | 登录用户 | 200 |
| GET | `/sessions/:id/agent-runs` | Agent 运行记录 | 登录用户 | 200 |
| GET | `/agent-runs/:id` | 单次运行详情（含工具调用） | 登录用户 | 200 |
| GET | `/sessions/:id/messages` | 会话消息（学员仅见共享消息） | 登录用户 | 200 |
| POST | `/sessions/:id/mentor/messages` | 请求技术导师帮助（202 + job_id） | 登录用户 | 202 |
| GET | `/sessions/:id/events` | 事件时间线 | 登录用户 | 200 |

学员视角补充（ISS-B-026）：`GET /agent-runs/:id` 对学员返回的工具调用只包含可共享字段；
其中 `tool_name=search_knowledge` 且执行成功时，`result.matches` 提供已审核资料的文件名与摘录，
并附 `result.total` 表示真实命中数（展示条目可能少于总数）。经理视角保留工具的完整原始结果。

### 评价

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/sessions/:id/evaluation` | 评价与证据覆盖 | 登录用户 | 200 |
| GET | `/students/me/profile` | 当前学员能力画像 | 登录用户 | 200 |

### 经理端

| 方法 | 相对路径 | 功能 | 权限 | 成功状态 |
| --- | --- | --- | --- | --- |
| GET | `/manager/dashboard` | 管理驾驶舱（真实统计） | manager | 200 |
| GET | `/manager/students` | 学员列表 | manager | 200 |
| GET | `/manager/students/:id` | 学员详情与证据 | manager | 200 |
| GET | `/manager/sessions` | 会话列表 | manager | 200 |
| POST | `/manager/sessions` | 为学员分配项目（创建会话） | manager | 201 |
| GET | `/manager/tickets` | 工单调度列表 | manager | 200 |
| PATCH | `/manager/tickets/:id` | 允许的人工干预（优先级/说明/负责人） | manager | 200 |
| GET | `/manager/agent-runs` | 监管运行记录 | manager | 200 |
| GET | `/manager/events` | 监管业务事件 | manager | 200 |
| GET | `/manager/test-runs` | 质量验收记录 | manager | 200 |
| GET | `/manager/reports` | 实训报告 | manager | 200 |

## 3. 关键字段

| 接口 | 字段约定 |
| --- | --- |
| POST /auth/login | username: string；password: string |
| POST /sessions | project_id: string；mode: training|assessment；student_id: string（经理必填） |
| PUT /sessions/:id/files/:fileId | content: string；base_version: number |
| POST /sessions/:id/test-runs | suite: public |
| POST /sessions/:id/submissions | ticket_id: string；summary: string |
| POST /sessions/:id/mentor/messages | message: string；ticket_id: string；level: L1|L2|L3|L4 |
| POST /manager/sessions | student_id: string；project_id: string；mode: training|assessment |
| PATCH /manager/tickets/:id | priority: P0|P1|P2|P3；note: string；assignee_id: string；reason: string |

## 4. 错误码

| code | 含义 |
| --- | --- |
| `AUTH_REQUIRED` | 未携带令牌或令牌无效 |
| `AUTH_INVALID_CREDENTIALS` | 账号或密码错误 |
| `AUTH_DISABLED` | 账号停用 |
| `AUTH_TOO_MANY_ATTEMPTS` | 登录尝试过于频繁 |
| `AUTH_FORBIDDEN` | 角色或资源归属不允许 |
| `RESOURCE_NOT_FOUND` | 资源不存在 |
| `TICKET_STATE_INVALID` | 工单状态不允许该操作 |
| `TICKET_CODE_DUPLICATE` | 工单编号重复 |
| `FILE_VERSION_CONFLICT` | 文件版本冲突（返回当前内容） |
| `VALIDATION_FAILED` | 参数校验失败 |
| `TEST_RUN_THROTTLED` | 测试运行过于频繁 |
| `REVIEW_BLOCKED_BY_TESTS` | 测试未通过不得提交验收通过 |
| `MANAGER_STATUS_FORBIDDEN` | 经理不得直接改工单状态 |
| `STATE_CONFLICT` | 通用状态冲突 |
| `INTERNAL_ERROR` | 服务内部错误 |

## 5. 双端一致性要求

- 学员端与经理端共用同一后端与同一会话数据；同一 `session_id` 的工单、测试、报告必须一致
- 前端不得本地伪造业务状态；测试、工单状态只能由后端流转
- 所有时间字段为 ISO8601（UTC）字符串

