# 测试执行隔离（G22）

## 1. 现状（2026-12-04）

| 项 | 状态 |
| --- | --- |
| 隐藏用例源码不可读 | 已实现，B 独立 VERIFIED |
| 容器后端代码 | 已实现（`backend/src/testing/isolation.mjs`） |
| 容器实机运行 | **BLOCKED**：本机未安装 Docker / WSL 发行版，非管理员，无法拉取镜像 |
| fail-closed（隔离不可用即拒绝执行） | 已实现并验证：`ISOLATION_MODE=container` 时抛 `ISOLATION_UNAVAILABLE` |

因此 **G22 仍未通过**。评审材料必须如实写"测试子进程未做网络隔离，风险已由负责人接受、仅限本机演示"。

## 2. 两种模式

| 模式 | 配置 | 行为 |
| --- | --- | --- |
| `permission`（默认） | `ISOLATION_MODE=permission` | Node 权限模型 + 环境白名单 + 超时/输出限额 + 隐藏用例源码不可读；**不禁止网络** |
| `container` | `ISOLATION_MODE=container` | 一切测试子进程在 Docker 容器内执行；Docker 不可用时 **拒绝执行**（不降级） |

## 3. 容器参数

```
docker run --rm \
  --network none \            # 禁网
  --read-only \               # 只读根文件系统
  --user 65534:65534 \        # 非 root
  --memory 256m --memory-swap 256m \
  --cpus 1 --pids-limit 64 \
  --cap-drop ALL --security-opt no-new-privileges \
  -v <runDir>:/run:ro -v <tmpDir>:/tmp:rw \
  -w /tmp \
  node:24-alpine node --test --test-reporter=tap --input-type=module -
```

源码经 stdin 送入，不落容器内文件；运行目录只读挂载，仅 `/tmp` 可写。

## 4. 启用步骤（负责人，需管理员权限与网络）

1. 安装 Docker Desktop（WSL2 后端）并启动；
2. `docker pull node:24-alpine`；
3. 在 `backend/.env` 添加 `ISOLATION_MODE=container`；
4. 运行验收探针：
   ```
   cd backend
   node tools/check-container-isolation.mjs
   ```
   期望 4 项全部 PASS：禁网、只读根、`/tmp` 可写、内存超限被终止；
5. 跑回归：`node tools/e2e.mjs`（82/82）与 `node tools/verify-model.mjs`；
6. 把 `docs/evidence/container-isolation.txt/json` 交 B 复测 G22。

## 5. 当前证据

- `docs/evidence/container-isolation.txt`：BLOCKED 记录（含 fail-closed 说明与解除步骤）
- `docs/evidence/container-isolation.json`：结构化状态
- `docs/evidence/isolation-check.txt`：permission 模式 10/10（不覆盖 G22）

## 6. 回退

若容器不可用且必须演示：将 `ISOLATION_MODE` 置回 `permission`，并在演示与提交材料中标注"G22 未通过，网络未隔离，风险由负责人承担（见 `docs/RISK_ACCEPTANCE.md`）"。
