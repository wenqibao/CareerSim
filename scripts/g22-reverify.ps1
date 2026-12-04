<#
G22 容器隔离：供 B / 负责人在任意具备 Docker 的机器上独立复验。
用法（在仓库根目录）：
  powershell -ExecutionPolicy Bypass -File scripts/g22-reverify.ps1

要求：Docker Desktop/Engine 已运行；Node.js >= 22.5。
行为：
  1) 归档上一轮证据到 dist/g22-reverify/<ts>/previous-evidence/（证明本轮重新生成）
  2) 容器模式跑探针（4 项）与 e2e
  3) 默认模式跑 e2e
  4) 刷新 docs/evidence/{e2e-container,e2e-permission}.json 并跑 g22-evidence 汇总
输出：dist/g22-reverify/<ts>/（各步骤 stdout/stderr、证据副本、report.json）
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$evidence = Join-Path $root 'docs\evidence'
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$outDir = Join-Path $root "dist\g22-reverify\$stamp"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$archive = Join-Path $outDir 'previous-evidence'
New-Item -ItemType Directory -Force -Path $archive | Out-Null

$nodeExe = (Get-Command node -ErrorAction Stop).Source

function Get-Sha256([string]$Path) {
  try {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLower()
  } catch {
    $line = (& certutil -hashfile $Path SHA256 | Select-Object -Index 1)
    return ($line -replace '\s', '').ToLower()
  }
}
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

# 归档上一轮证据
Get-ChildItem -LiteralPath $evidence -Filter '*.json' -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -in @('e2e-run.json', 'e2e-container.json', 'e2e-permission.json', 'container-isolation.json', 'g22.json') } |
  ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $archive $_.Name) -Force }

$commit = (git -C $root rev-parse HEAD).Trim()
$dockerVersion = 'UNAVAILABLE'
try { $dockerVersion = (docker version --format '{{.Server.Version}}') } catch { }
$imageId = ''
try { $imageId = (docker image inspect --format '{{.Id}}' node:24-alpine) } catch { }

$env:ISOLATION_MODE = 'container'
$probeExit = Invoke-Step -Name 'probe' -CommandArgs @('tools\check-container-isolation.mjs')
$e2eContainerExit = Invoke-Step -Name 'e2e-container' -CommandArgs @('tools\e2e.mjs')
if (Test-Path (Join-Path $evidence 'e2e-run.json')) {
  Copy-Item -LiteralPath (Join-Path $evidence 'e2e-run.json') -Destination (Join-Path $outDir 'e2e-container.json') -Force
  Copy-Item -LiteralPath (Join-Path $evidence 'e2e-run.json') -Destination (Join-Path $evidence 'e2e-container.json') -Force -ErrorAction SilentlyContinue
}

$env:ISOLATION_MODE = 'permission'
$e2eDefaultExit = Invoke-Step -Name 'e2e-default' -CommandArgs @('tools\e2e.mjs')
if (Test-Path (Join-Path $evidence 'e2e-run.json')) {
  Copy-Item -LiteralPath (Join-Path $evidence 'e2e-run.json') -Destination (Join-Path $outDir 'e2e-default.json') -Force
  Copy-Item -LiteralPath (Join-Path $evidence 'e2e-run.json') -Destination (Join-Path $evidence 'e2e-permission.json') -Force -ErrorAction SilentlyContinue
}
$env:ISOLATION_MODE = ''

$g22Exit = Invoke-Step -Name 'g22-evidence' -CommandArgs @('tools\g22-evidence.mjs')

# 把四类 JSON 全部复制进本轮输出目录（ISS-B-023）
foreach ($name in @('container-isolation.json', 'e2e-container.json', 'e2e-permission.json', 'g22.json')) {
  $src = Join-Path $evidence $name
  if (Test-Path $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $outDir $name) -Force }
}

$files = [ordered]@{}
foreach ($name in @('container-isolation.json', 'e2e-container.json', 'e2e-permission.json', 'g22.json')) {
  $path = Join-Path $outDir $name
  if (Test-Path $path) {
    $files[$name] = @{ relative_path = $name; sha256 = (Get-Sha256 $path); bytes = (Get-Item $path).Length }
  } else {
    $files[$name] = @{ relative_path = $name; missing = $true }
  }
}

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
  evidence_dir       = $evidence
  files              = $files
  pass_criteria      = 'probe_exit=0（4/4，内存项 exit=137+OOM）; e2e_container_exit=0（82/82，mode=container）; e2e_default_exit=0（82/82，mode=permission）; g22_evidence_exit=0'
}
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $outDir 'report.json') -Encoding UTF8

Write-Host ''
Write-Host "证据目录: $outDir"
Write-Host ($report | ConvertTo-Json -Depth 8)
if ($probeExit -ne 0 -or $e2eContainerExit -ne 0 -or $e2eDefaultExit -ne 0 -or $g22Exit -ne 0) { exit 1 }
exit 0


