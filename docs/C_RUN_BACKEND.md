# 给 C：本地起后端（跨网络，无需同一局域网）

C 与 A 不在同一网络，无法访问 A 的机器。C 需要在本机克隆仓库并自行启动后端。

## 1. 前置条件

| 项 | 要求 |
| --- | --- |
| 操作系统 | Windows 10/11（PowerShell 5.1 即可） |
| Node.js | **≥ 22.5**（下载 LTS：https://nodejs.org/ ） |
| Git | 任意版本 |
| Docker | **不需要** |

检查版本：

```powershell
node --version    # 需 ≥ v22.5.0
git --version
```

## 2. 克隆并启动

```powershell
git clone https://github.com/wenqibao/CareerSim.git
cd CareerSim
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

脚本会自动：

1. 校验 Node 版本
2. 从 `backend/.env.example` 生成 `backend/.env`（默认规则模式，不含密钥）
3. 初始化数据库（建账号、项目、任务模板）
4. 启动后端并打印地址

看到下面这行即成功：

```
CareerSim Agents backend listening on http://127.0.0.1:8000/api/v1
```

验证：

```powershell
curl http://127.0.0.1:8000/api/v1/health
```

期望返回 `"status":"ok"`、`"isolation_mode":"permission"`。

## 3. 登录账号

| 账号 | 密码 | 角色 |
| --- | --- | --- |
| `manager01` | `Manager@123` | 实训经理（管理端） |
| `student01` / `student02` / `student03` | `Student@123` | 实训学员 |

**没有"客户"登录账号**：客户是五类 Agent 之一，由学员会话触发，体现在会话消息与 Agent 运行记录中。

## 4. 前端对接

- API 基址：`http://127.0.0.1:8000/api/v1`
- CORS 已放行 `http://localhost:5173`、`http://localhost:5174` 及对应 `127.0.0.1` 地址
- 字段与错误码说明见 `docs/FRONTEND_INTEGRATION_NOTES.md`

## 5. 常用操作

| 目的 | 命令 |
| --- | --- |
| 重置演示数据 | `powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Reset` |
| 换端口（8000 被占用） | `powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Port 8010` |
| 停止服务 | 在该窗口按 `Ctrl+C`，或关闭窗口 |
| 查看数据库 | `backend/data/caresim.db`（SQLite 文件，可直接用 DB 工具打开） |

## 6. 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `Node 版本过低` | Node < 22.5 | 安装 Node 22 LTS 或更高 |
| `EADDRINUSE` | 8000 端口被占用 | 用 `-Port 8010`，同时把前端 API 基址改成新端口 |
| 登录返回 401 | 数据库未初始化或账号密码不符 | `scripts\start.ps1 -Reset` 重置；确认未改 `.env` 中的演示密码 |
| 页面请求 CORS 失败 | 前端地址不在放行列表 | 用 `localhost:5173/5174`，或在 `backend/.env` 增加放行来源后重启 |
| 想看真模型输出 | 默认规则模式 | 在 `backend/.env` 自行配置 `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`（OpenAI 兼容接口），重启后端 |
| `git clone` 要求认证 | 仓库为私有 | 联系仓库所有者加为协作者，或使用已授权 token |

## 7. 边界说明

- C 只改前端；后端问题按流程反馈给 A，不要在自己克隆中修改 `backend/` 后提交，避免版本分叉。
- 本机克隆不含 `frontend/`（该目录在 C 自己的分支），C 使用自己的前端源码，只需把 API 基址指向本地后端。
