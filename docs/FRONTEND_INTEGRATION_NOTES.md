# A → C 前端接入说明（API v1 / V1.1 合同）

> 面向 C 的双端联调说明，由 A 维护。合同正文以 [contracts/API_CONTRACT.md](../contracts/API_CONTRACT.md) 与
> [contracts/openapi.json](../contracts/openapi.json) 为准；本文件只补充 C 联调时最容易卡住的响应语义。
> 所有示例取自真实运行样本：[docs/evidence/api-samples.json](evidence/api-samples.json)（33 个请求/响应）。

## 1. 服务与联调前置

| 项 | 值 |
| --- | --- |
| 后端地址 | `http://127.0.0.1:8000/api/v1` |
| 启动 | `cd backend && node tools/init.mjs --reset && node src/server.mjs` |
| 运行时 | Node.js ≥ 22.5，无第三方依赖 |
| CORS 放行来源 | `http://localhost:5173`、`http://localhost:5174`（含 `127.0.0.1` 同端口）；可用 `CORS_ORIGINS` 覆盖 |
| 账号 | `student01/02/03` 密码 `Student@123`；`manager01` 密码 `Manager@123` |
| 健康检查 | `GET /health`（无鉴权），返回 `data.model_mode`（当前 `rule`） |

已验证：带 `Origin: http://localhost:5173` 的登录请求返回
`access-control-allow-origin: http://localhost:5173`；`5174` 同样放行。

## 2. 统一响应与错误码

成功：`{ code: 0, message: "ok", data: {...}, request_id }`
失败：`{ code: "<错误码>", message, data: null, details, request_id }`

| HTTP | code | 触发场景 | 前端处理 |
| --- | --- | --- | --- |
| 401 | `AUTH_REQUIRED` | 未带令牌/令牌失效（退出后立即失效） | 清理本地会话，跳登录 |
| 401 | `AUTH_INVALID_CREDENTIALS` | 账号或密码错误 | 表单提示，不清空账号 |
| 403 | `AUTH_FORBIDDEN` | 角色不符或访问他人会话 | 提示无权限，不重试 |
| 404 | `RESOURCE_NOT_FOUND` | 资源不存在 | 展示空状态/返回列表 |
| 409 | `FILE_VERSION_CONFLICT` | 保存时版本过期（`details.current_content` 是最新内容） | 弹冲突对比，由用户选择覆盖或放弃 |
| 409 | `TICKET_STATE_INVALID` | 未领单提交、重复领单等 | 刷新工单后重试 |
| 409 | `TEST_RUN_THROTTLED` | 公开测试 1.5 秒内重复触发 | 按钮冷却，勿自动重试 |
| 409 | `HELP_THROTTLED` | 10 分钟内求助超过 10 次 | 提示先按已有指导自查 |
| 403 | `MANAGER_STATUS_FORBIDDEN` | 经理尝试直接改工单状态 | 经理端不得提供"标记完成"入口 |
| 422 | `VALIDATION_FAILED` | 参数缺失/格式错误 | 定位到字段提示 |
| 422 | `ASSIGNEE_NOT_IN_SESSION` | 经理把工单指派给会话外学员 | 只允许选该会话的学员 |

## 3. 异步任务（测试、提交、求助）

三个接口返回 `202`，前端必须轮询：

```json
{ "code": 0, "message": "accepted",
  "data": { "job_id": "job_xxx", "status": "queued", "poll": "/api/v1/jobs/job_xxx" } }
```

`GET /jobs/{job_id}` 的 `data.job.status`：`queued → running → succeeded | failed`，
成功时 `data.job.result` 含资源 ID（如 `run_id`）。失败时 `data.job.error` 是真实错误，不要显示为成功。

建议轮询间隔 300–500ms，最多 60 秒；超时提示"处理中，请稍后在记录中查看"，不要伪造结果。

## 4. 关键接口的真实字段（摘自样本）

| 接口 | 关键字段 |
| --- | --- |
| `POST /auth/login` | `data.access_token`、`data.token_type`、`data.expires_in`、`data.user{id,username,display_name,role}` |
| `GET /sessions/{id}/files` | `data.workspace_version`、`data.files[]{id,path,language,version,size,changed}` |
| `GET /sessions/{id}/files/{fileId}` | `data.file.content`、`original_content`、`read_only`（`tests/` 为 true） |
| `PUT /sessions/{id}/files/{fileId}` | 必须带 `base_version`；成功返回 `data.file` 与新的 `workspace_version` |
| `GET /sessions/{id}/diff` | `data.files[]{path,added,removed,patch}`（`patch` 为行级 `-/+` 文本） |
| `GET /test-runs/{id}` | `data.run.status/total/passed/failed/results[]`；学员侧隐藏用例名被脱敏 |
| `GET /sessions/{id}/agents` | `data.agents[]{key,name,tools,status,last_run,total_runs}`、`data.model_mode` |
| `GET /sessions/{id}/events` | `data.events[]{type,status,payload,parent_event_id}`、`data.actions[]` |
| `GET /sessions/{id}/evaluation` | `data.evaluation.dimensions[]{key,name,weight,score,evaluated}`、`data.coverage`、`data.report` |
| `GET /manager/dashboard` | `data.metrics{...}`、`data.empty_state`（无测试数据时为 true） |

## 5. 必须遵守的展示语义

1. **未评估**：`evaluated: false` 且 `score: null` 的维度显示"未评估"，不要画 0 分或补点。
2. **空数据**：驾驶舱 `empty_state: true`、画像 `null`、工单列表为空时展示空状态，不得用示例数据填充。
3. **隐藏用例**：`case_name` 形如 `hidden_case_#1`、`message` 为空、`output_excerpt` 为空——这是服务端脱敏结果，前端不要尝试还原或提示"内容缺失"。
4. **Agent 模式**：`model_mode: "rule"` 表示规则决策模式，界面必须如实标注，不得写成"AI 模型实时决策"。
5. **状态只由后端流转**：前端不得提供"直接完成工单/验收通过/改评分"的入口。

## 6. C 常见卡点

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 提交返回 409 | 工单未领取（需 `pending/rework → in_progress`） | 先 `POST /tickets/{id}/claim` |
| 保存返回 409 且带整份内容 | 版本冲突 | 用 `details.current_content` 做对比，提示用户合并 |
| 运行测试返回 409 | 1.5 秒冷却 | 前端按钮禁用 2 秒，不自动重试 |
| 运行测试 403 | 传了 `suite: "race"` 等隐藏套件 | 学员只允许 `suite: "public"` |
| 经理端 403 | 用了学员令牌，或调用学员专属接口 | 双端各自独立登录、独立存储令牌 |
| 退出后仍能请求 | 本地只清了 UI 没清 token | 调 `POST /auth/logout`，服务端立即撤销 |

## 7. 仍未提供/受限的接口

- 无 WebSocket/SSE：P0 未强制，全部用轮询（`/jobs/{id}`、`/sessions/{id}/events`）。
- 无分页参数的部分列表接口（工单、事件）返回上限 200 条；演示数据规模内够用。
- 无文件上传/新建文件接口（`PUT` 仅改已有文件），如需新建属合同变更，需负责人批准。
