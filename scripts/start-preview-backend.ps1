param([switch]$Restart, [string]$NodePath)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$server = Join-Path $repo 'backend\src\server.mjs'
$data = Join-Path $repo 'backend\data\release-preview'
$pidFile = Join-Path $data 'backend.pid'
$health = 'http://127.0.0.1:8010/api/v1/health'

New-Item -ItemType Directory -Path $data -Force | Out-Null
$listeners = @(Get-NetTCPConnection -LocalPort 8010 -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count) {
  $previous = if (Test-Path -LiteralPath $pidFile) { Get-Content -LiteralPath $pidFile -TotalCount 1 }
  $owner = $listeners[0].OwningProcess
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$owner"
  if (!$Restart -or $previous -ne "$owner" -or !$process.CommandLine -or !$process.CommandLine.Contains($server)) {
    throw 'Port 8010 already in use. This script restarts only its own preview process.'
  }
  if (!$NodePath) { $NodePath = $process.ExecutablePath }
  Stop-Process -Id $owner
  Wait-Process -Id $owner -Timeout 5 -ErrorAction SilentlyContinue
}
if (!$NodePath) { $NodePath = (Get-Command node -ErrorAction Stop).Source }

$env:NODE_ENV = 'development'
$env:HOST = '127.0.0.1'
$env:PORT = '8010'
$env:DATA_DIR = $data
$env:DB_PATH = Join-Path $data 'caresim.db'
$env:ISOLATION_MODE = 'permission'
$env:CORS_ORIGINS = 'http://localhost:5181,http://localhost:5182,http://127.0.0.1:5181,http://127.0.0.1:5182'
$process = Start-Process -FilePath $NodePath -ArgumentList ('"{0}"' -f $server) -WorkingDirectory $repo `
  -RedirectStandardOutput (Join-Path $data 'backend.log') -RedirectStandardError (Join-Path $data 'backend-error.log') `
  -WindowStyle Hidden -PassThru
Set-Content -LiteralPath $pidFile -Value $process.Id
for ($attempt = 0; $attempt -lt 20; $attempt++) {
  if ($process.HasExited) { throw 'Preview backend did not start. See backend/data/release-preview/backend-error.log.' }
  try {
    $status = Invoke-RestMethod -Uri $health -TimeoutSec 2
    if ($status.data.status -eq 'ok') {
      Write-Output "Preview ready (Agent mode: $($status.data.model_mode)) at $health"
      return
    }
  } catch { Start-Sleep -Milliseconds 400 }
}
throw 'Preview backend did not report ready.'
