# 职境智训 · 双端前端

使用 Vue 3、Vite、Vue Router、Pinia 和 Axios。学生端与经理端分别拥有 HTML 入口、页面配置、部署地址和构建产物。共用品牌样式、认证表单、请求封装和访问守卫。

## 安装、启动与构建

在 `frontend` 目录运行。当前开发环境使用 Node.js 22.11.0 和 npm 10.9.0。

```powershell
npm ci
npm run dev:student
# 在另一个终端
npm run dev:manager
# 构建两端
npm run build
```

学生端默认访问 `http://localhost:5173`，经理端默认访问 `http://localhost:5174`。生产产物分别位于 `student/dist` 与 `manager/dist`。部署到两个站点根目录，并配置 HTML history fallback。生产环境使用 HTTPS，两端分别配置站点地址，服务端 CORS 放行实际来源。

双端共用 `.env` 中的 `VITE_API_BASE_URL`、`VITE_STUDENT_ORIGIN` 和 `VITE_MANAGER_ORIGIN`。端口分别由 `.env.student`、`.env.manager` 中的 `APP_PORT` 指定，可用同名的 `.local` 配置覆盖。Vite 会将 `VITE_*` 写入客户端产物，变量只存公开地址。

## 当前行为

登录用后端返回的身份判定工作端，刷新时通过 `/auth/me` 重新确认，退出时请求服务器撤销。访问另一端时会在目标端重新登录。前端不将访问令牌附在跨站地址上。未通过认证的访问进入登录页。业务路由已设置入口，当前显示等候联调状态。双端构建均无 Mock 或自动回退数据。

视觉使用统一深蓝、蓝灰底色及可读的状态组件。学生端导航围绕工单和工作区，经理端围绕学员和证据。登录页底部业务流程是静态流程说明。真实运行状态由后续接入的服务端日志提供。

交接与接口状态见 `demo/C-00-阅读与职责回执.md` 和 `demo/C-05-接口状态与移交.md`。

## 本轮自测

- Windows、Node.js 22.11.0、npm 10.9.0。运行 npm install 与 npm run build，学生端和经理端各自生成独立生产产物。
- Chrome 通过 Vite preview 打开两个产物。验证未认证访问受保护路由会跳到登录页、账号和密码必填、双端切换链接正确、认证请求发往统一服务、连接失败显示错误并留在登录页。
- 在 375、768、1024、1440 和 1920 像素宽度下确认布局切换、登录卡片完整显示、无横向溢出。抽查 15 组实际文本和控件色对，全部达到对应的 WCAG AA 对比度阈值。
- 实际登录页截图见 [学生端](../demo/screenshots/student-login.png) 和 [经理端](../demo/screenshots/manager-login.png)。当前检查为 C 前端自测。真实账号登入后的页面交互、数据一致性和完整演示待 A 联调及 B 验收。
