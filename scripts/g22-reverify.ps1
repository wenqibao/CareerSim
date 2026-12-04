<#
G22 容器隔离：供 B / 负责人在任意具备 Docker 的机器上独立复验。
用法（在仓库根目录）：
  powershell -ExecutionPolicy Bypass -File scripts/g22-reverify.ps1

要求：Docker Desktop/Engine 已运行；Node.js >= 22.5。
输出：dist/g22-reverify/<时间戳>/ 下的探针与 e2e 证据 + report.json（含镜像 ID、commit、退出码）。
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$outDir = Join-Path $root "dist\g22-reverify\$stamp"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$nodeExe = (Get-Command node -ErrorAction Stop).Source

function Invoke-Step {
  param(
    [Parameter(Mandatory = $true)][string]$Name,
    [Parameter(Mandatory = $true)][string[]]$CommandArgs
  )
  Write-Host "== $Name =="
  $stdout = Join-Path $outDir "$Name.out.txt"
  $stderr = Join-Path $outDir "$Name.err.txt"
  $proc = Start-Process -FilePath $nodeExe -ArgumentList $CommandArgs -WorkingDirectory $backend `
    -RedirectStandardOutput $stdout -RedirectStandardError $stderr -NoNewWindow -Wait -PassThru
  Write-Host "exit=$($proc.ExitCode)"
  return [int]$proc.ExitCode
}

$commit = (git -C $root rev-parse HEAD).Trim()
$dockerVersion = ''
try { $dockerVersion = (docker version --format '{{.Server.Version}}') } catch { $dockerVersion = 'UNAVAILABLE' }
$imageId = ''
try { $imageId = (docker image inspect --format '{{.Id}}' node:24-alpine) } catch { $imageId = '' }

$env:ISOLATION_MODE = 'container'
$probeExit = Invoke-Step -Name 'probe' -CommandArgs @('tools\check-container-isolation.mjs')
$e2eContainerExit = Invoke-Step -Name 'e2e-container' -CommandArgs @('tools\e2e.mjs')
if (Test-Path (Join-Path $backend 'docs\evidence\e2e-run.json')) {
  Copy-Item (Join-Path $backend 'docs\evidence\e2e-run.json') (Join-Path $outDir 'e2e-container.json') -Force
}

$env:ISOLATION_MODE = 'permission'
$e2eDefaultExit = Invoke-Step -Name 'e2e-default' -CommandArgs @('tools\e2e.mjs')
if (Test-Path (Join-Path $backend 'docs\evidence\e2e-run.json')) {
  Copy-Item (Join-Path $backend 'docs\evidence\e2e-run.json') (Join-Path $outDir 'e2e-default.json') -Force
}
$env:ISOLATION_MODE = ''

$g22Exit = Invoke-Step -Name 'g22-evidence' -CommandArgs @('tools\g22-evidence.mjs')

$report = [ordered]@{
  commit             = $commit
  node               = (node --version)
  docker_version     = $dockerVersion
  image              = 'node:24-alpine'
  image_id           = $imageId
  probe_exit         = $probeExit
  e2e_container_exit = $e2eContainerExit
  e2e_default_exit   = $e2eDefaultExit
  g22_evidence_exit  = $g22Exit
  generated_at       = (Get-Date).ToUniversalTime().ToString('o')
  pass_criteria      = 'probe_exit=0（4/4，内存项 exit=137+OOM）; e2e_container_exit=0（82/82，mode=container）; e2e_default_exit=0（82/82，mode=permission）; g22_evidence_exit=0'
}
$report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $outDir 'report.json') -Encoding UTF8

Write-Host ''
Write-Host "证据目录: $outDir"
Write-Host ($report | ConvertTo-Json -Depth 6)
if ($probeExit -ne 0 -or $e2eContainerExit -ne 0 -or $e2eDefaultExit -ne 0 -or $g22Exit -ne 0) { exit 1 }
exit 0

