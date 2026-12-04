<#
CareerSim 一键启动（评委 / 本地演示）
用法（在仓库根目录）：
  powershell -ExecutionPolicy Bypass -File scripts\start.ps1

行为：
  1) 检查 Node 版本（需 >= 22.5）
  2) 若无 backend/.env，则从 backend/.env.example 复制一份
  3) 若数据库不存在，自动执行 node tools/init.mjs
  4) 启动后端并打印访问地址与演示账号
参数：
  -Reset   启动前重置数据库（会清空演示数据）
  -Port    后端端口，默认 8000
#>
param(
  [switch]$Reset,
  [int]$Port = 8000
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'

$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) {
  Write-Host '未找到 node，请先安装 Node.js >= 22.5：https://nodejs.org/' -ForegroundColor Red
  exit 1
}
$ver = (& $nodeExe --version).TrimStart('v')
$major = [int]($ver.Split('.')[0]); $minor = [int]($ver.Split('.')[1])
if ($major -lt 22 -or ($major -eq 22 -and $minor -lt 5)) {
  Write-Host "Node 版本过低：$ver，需要 >= 22.5" -ForegroundColor Red
  exit 1
}
Write-Host "Node $ver OK"

$envFile = Join-Path $backend '.env'
$example = Join-Path $backend '.env.example'
if (-not (Test-Path $envFile)) {
  if (Test-Path $example) {
    Copy-Item -LiteralPath $example -Destination $envFile
    Write-Host '已从 .env.example 生成 backend/.env（默认规则模式、不依赖 Docker）'
  } else {
    Write-Host '缺少 backend/.env.example，无法生成配置' -ForegroundColor Red
    exit 1
  }
}

# 端口通过进程环境变量传递，避免改写 .env 引入编码问题
$env:PORT = "$Port"

$db = Join-Path $backend 'data\caresim.db'
if ($Reset -or -not (Test-Path $db)) {
  Write-Host '初始化数据库...'
  & $nodeExe (Join-Path $backend 'tools\init.mjs') --reset
  if ($LASTEXITCODE -ne 0) { Write-Host '数据库初始化失败' -ForegroundColor Red; exit 1 }
}

Write-Host ''
Write-Host '正在启动后端...' -ForegroundColor Green
Write-Host "  API 地址 : http://127.0.0.1:$Port/api/v1"
Write-Host "  健康检查 : http://127.0.0.1:$Port/api/v1/health"
Write-Host '  演示账号 : student01 / Student@123 ；manager01 / Manager@123'
Write-Host '  前端     : 由 C 角色构建，见 README 第 2 节；CORS 已允许 localhost:5173/5174'
Write-Host '  关闭窗口即停止服务'
Write-Host ''
& $nodeExe (Join-Path $backend 'src\server.mjs')

