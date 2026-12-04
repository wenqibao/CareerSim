# 职境智训 · 双端前端

学生端和经理端使用 Vue 3、Vite、Vue Router、Pinia 和 Axios，各有独立入口、路由、站点和构建产物。两端共用品牌样式、角色守卫和请求封装。学生工作区使用按需加载的 Monaco。

## 安装、启动与构建

在 `frontend` 目录运行。前端开发环境使用 Node.js 22.11.0 和 npm 10.9.0。

```powershell
npm ci
npm run build
# 独立终端执行以下两项
npm run dev:student
npm run dev:manager
```

学生端默认 `http://localhost:5173`，经理端默认 `http://localhost:5174`。生产产物分别位于 `student/dist` 与 `manager/dist`。部署到两个站点根目录，并配置 HTML history fallback。生产环境使用 HTTPS，A 的服务配置放行实际前端来源。

`.env` 配置 `VITE_API_BASE_URL`、`VITE_STUDENT_ORIGIN` 和 `VITE_MANAGER_ORIGIN`，`.env.student` 和 `.env.manager` 分别配置 `APP_PORT`，可用同名的 `.local` 文件覆盖。客户端变量只存公开地址。

## 联调基线

A 的接口以 `e941496d4155d938588544afa4d715876c478252` 的 `contracts/` 为准，实时业务前缀为 `/api/v1`。后端启动和本地演示账号见该提交的根 README。使用专用测试数据库，端口 8000，健康检查 `/api/v1/health`。学生端和经理端必须访问同一服务和数据库，才能按同一会话核对业务记录。

- 学生端已接入账号登录、实训项目与会话、工单详情及领取、代码编辑及版本保存、差异、事件时间线、公开测试及会话评价。
- 经理端已接入账号登录、真实驾驶舱、学员列表与会话详情、项目分配、会话工单、事件监管、质量及评价。
- 工作区保存收到版本冲突时并排显示草稿和服务端版本。保留草稿后需再次保存，放弃草稿可直接采用服务端版本。公开测试发起后暂时禁用重复运行。
- 当前测试、Agent 和评价的 UI 状态来自后端。异步测试执行结束时仍需核对实际测试结果，规则模式在界面如实标注。
- 导师消息与求助、提交验收操作、详细工具轨迹、人工工单干预、雷达图及群体分析仍待接入。正式视频使用负责人冻结和 B 验收的版本。

旧回执和演示脚本保存在 `demo/`。最新验证、接口矩阵和跨角色移交以 `docs/coordination/outbox/C/` 的本轮交互包为准。
