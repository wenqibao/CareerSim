param(
  [string]$BaseUrl = 'https://api.deepseek.com',
  [string]$Model = 'deepseek-flash',
  [switch]$RestartPreview,
  [string]$NodePath
)
$ErrorActionPreference = 'Stop'
$parsed = $null
if (![uri]::TryCreate($BaseUrl, [UriKind]::Absolute, [ref]$parsed) -or
    ($parsed.Scheme -ne 'https' -and !($parsed.Scheme -eq 'http' -and $parsed.IsLoopback)) -or
    $parsed.UserInfo -or $parsed.Query -or $parsed.Fragment -or
    $BaseUrl.TrimEnd('/') -match '/chat/completions$') { throw 'Enter the base URL without /chat/completions, query parameters or login information.' }
if ($Model -notmatch '^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,149}$') { throw 'Enter the model ID shown in your provider console.' }

$secureKey = Read-Host 'Enter the provider API Key (hidden input)' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
  $secret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer).Trim()
  if ($secret -notmatch '^[A-Za-z0-9._+:/=-]{8,512}$') { throw 'The API Key has an invalid format.' }
  $file = Join-Path (Split-Path -Parent $PSScriptRoot) 'backend\.env'
  $lines = if (Test-Path -LiteralPath $file) {
    Get-Content -LiteralPath $file -Encoding UTF8 | Where-Object { $_ -notmatch '^\s*LLM_(BASE_URL|API_KEY|MODEL)\s*=' }
  }
  $lines = @($lines) + @("LLM_BASE_URL=$($BaseUrl.TrimEnd('/'))", "LLM_MODEL=$Model", "LLM_API_KEY=$secret")
  [IO.File]::WriteAllLines($file, [string[]]$lines, [Text.UTF8Encoding]::new($false))
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $secureKey.Dispose()
  $secret = $null
  $lines = $null
}
Write-Output 'Backend model configuration saved.'
if ($RestartPreview) {
  & (Join-Path $PSScriptRoot 'start-preview-backend.ps1') -Restart -NodePath $NodePath
} else {
  Write-Output 'Restart the backend, then verify the connection in Manager > Reports and Settings.'
}
