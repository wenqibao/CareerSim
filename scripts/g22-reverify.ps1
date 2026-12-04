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

function Run-Step([string]$name, [string]$file, [string[]]$args) {
  Write-Host "== $name =="
  $p = Start-Process -FilePath $file -ArgumentList $args -WorkingDirectory $backend `
    -RedirectStandardOutput (Join-Path $outDir "$name.out.txt") `
    -RedirectStandardError (Join-Path $outDir "$name.err.txt") `
    -NoNewWindow -Wait -PassThru
  Write-Host "exit=$($p.ExitCode)"
  return $p.ExitCode
}

$commit = (git -C $root rev-parse HEAD).Trim()
$node = (Get-Command node).Source
$dockerVersion = (docker version --format '{{.Server.Version}}') 2>$null
$imageId = (docker image inspect --format '{{.Id}}' node:24-alpine)

$env:ISOLATION_MODE = 'container'
$probeExit = Run-Step 'probe' $node @('tools\check-container-isolation.mjs')
$e2eExit = Run-Step 'e2e-container' $node @('tools\e2e.mjs')
$e2eContainer = Join-Path $backend 'docs\evidence\e2e-run.json'
if (Test-Path $e2eContainer) { Copy-Item $e2eContainer (Join-Path $outDir 'e2e-container.json') -Force }

$env:ISOLATION_MODE = ''
$e2eDefaultExit = Run-Step 'e2e-default' $node @('tools\e2e.mjs')
$e2eDefault = Join-Path $backend 'docs\evidence\e2e-run.json'
if (Test-Path $e2eDefault) { Copy-Item $e2eDefault (Join-Path $outDir 'e2e-default.json') -Force }

$g22Exit = Run-Step 'g22-evidence' $node @('tools\g22-evidence.mjs')

$report = [ordered]@{
  commit           = $commit
  node             = (node --version)
  docker_version   = $dockerVersion
  image            = 'node:24-alpine'
  image_id         = $imageId
  probe_exit       = $probeExit
  e2e_container_exit = $e2eExit
  e2e_default_exit = $e2eDefaultExit
  g22_evidence_exit = $g22Exit
  generated_at     = (Get-Date).ToUniversalTime().ToString('o')
  note             = '判定标准：probe_exit=0（4/4，内存项 exit=137+OOM）、e2e_container_exit=0（82/82，isolation.mode=container）、e2e_default_exit=0（82/82，permission）、g22_evidence_exit=0'
}
$report | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $outDir 'report.json') -Encoding UTF8

Write-Host ''
Write-Host "证据目录: $outDir"
Write-Host ($report | ConvertTo-Json -Depth 6)
if ($probeExit -ne 0 -or $e2eExit -ne 0 -or $e2eDefaultExit -ne 0 -or $g22Exit -ne 0) { exit 1 }
exit 0
