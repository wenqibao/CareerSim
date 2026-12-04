# 交互包交付规则（负责人指令）

> 来源：项目负责人 2026-12-04 会话内明确指令，适用于此后的所有 A 角色交互包。
> 变更需负责人书面同意；A 不得自行放宽。

## 1. 包内允许的内容（白名单）

| 类别 | 具体文件 |
| --- | --- |
| 九份交互 MD | `00_RUN_REPORT.md`、`01_PROJECT_STATUS.md`、`02_HANDOFF.md`、`03_ISSUE_TRACKER.md`、`04_GIT_DELIVERY.md`、`05_EVIDENCE_INDEX.md`、`06_RECEIPTS.md`、`07_CONTRACT_AND_SCOPE.md`、`MANIFEST.md` |
| 合同 | `API_CONTRACT.md`、`EVENT_CONTRACT.md`、`openapi.json` |
| 证据 | `e2e-run.json`、`unit-tests.txt`、`repro-*.txt`、`isolation-check.txt`、`api-samples.json`、接入说明等纯文本/JSON 证据 |

## 2. 包内禁止的内容（黑名单）

- **任何脚本文件**：`.mjs`、`.js`、`.ps1`、`.bat`、`.cmd`、`.sh`、`.exe`
- **任何补丁文件**：`.diff`、`.patch`
- 源码压缩包、`backend/data/**`（数据库与运行目录）、`.env`、密钥、令牌、隐藏用例源码

## 3. 脚本与补丁的获取方式

| 需要的东西 | 获取方式（接收方自行从仓库取） |
| --- | --- |
| 隔离自检脚本 | 仓库 `backend/tools/check-isolation.mjs` |
| A-ISS-006 定向复现 | 仓库 `backend/tools/repro-a-iss-006.mjs` |
| 端到端自测 | 仓库 `backend/tools/e2e.mjs` |
| 接口样本采集 | 仓库 `backend/tools/api-samples.mjs` |
| 任意两次提交间的代码差异 | `git diff <base_sha> <target_sha> -- backend/src`（本地生成，不作为包附件） |

## 4. 原因

含脚本/补丁的压缩包经微信等通道传输时会被提示"存在安全风险"（通道按扩展名判断），杀软也会对含 `spawn`、`fs.rmSync` 的脚本文本做启发式告警。把包限制为纯文档 + 合同 + 证据，可以消除这类提示与误报，同时不影响交付完整性——脚本本来就在 Git 仓库里，哈希可核。

## 5. 打包自检清单（每轮出包前执行）

1. 包内文件扩展名 ⊆ `{.md, .json, .txt}`；
2. 无 `.mjs/.js/.ps1/.bat/.diff/.patch`；
3. `MANIFEST.md` 逐个列出文件大小与 SHA-256（不含自身）；
4. ZIP 根目录为 `<run_id>/`，可解压，哈希在包外报告；
5. `05_EVIDENCE_INDEX.md` 中若引用脚本/补丁，必须写明其在仓库中的路径与提交，而不是作为附件。

## 6. 转发规则：必须原样转发，禁止重打包

转发方（负责人/用户）必须把**收到的 ZIP 原样**交给接收角色：

- 禁止解压后重新压缩（会改变根目录、丢失附件、使 MANIFEST 失效）；
- 禁止改名成 `1(1).zip`、`新建压缩包.zip` 之类，或用“发送文件夹”方式重打；
- 禁止只挑部分文件转发；
- 接收方核对方法：算 ZIP 的 SHA-256 → 与发送方回执比对 → 解压确认根目录 = `<run_id>/` → 逐个核对 MANIFEST 的大小与哈希。

**已发生事故（2026-12-04）**：`1(1).zip`（SHA-256 `939757fc…`，根目录 `1/`，仅 9 个文件）由 `A-20261204T054025Z-lp3qgn.zip`（`3c70574c…`，20 条目 = 19 文件 + 清单）解压重压而来，**11 个 `attachments/` 全部丢失**，MANIFEST 失效，B 判 `RECEIVED_NOT_READY`。同轮 B 手上的原始包 19/19 文件哈希与大小全部吻合。A 已按 B 请求确认权威包，无需重做源码。

## 7. 已出包的历史说明

- `A-20261204T054025Z-lp3qgn.zip`（2026-12-04 13:50）包含 `check-isolation.mjs` 与 `A-fixes-since-5e49ff3.diff`，属本规则之前生成；若该包尚未发出，可按本规则重打包（仅移除这两项并在 `05` 注明仓库路径）。
- 自本规则起，A 的所有新包按第 1、2 节执行。
