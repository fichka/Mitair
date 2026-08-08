$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $projectRoot ".env.local"
$exampleValue = "http://10.0.2.2:8001/api/v1"

if (-not (Test-Path $envFile)) {
  throw "mobile/.env.local is missing. Copy .env.local.example and set EXPO_PUBLIC_API_BASE_URL before building."
}

$apiLine = Get-Content $envFile | Where-Object { $_ -match "^EXPO_PUBLIC_API_BASE_URL=" } | Select-Object -First 1
if (-not $apiLine) {
  throw "EXPO_PUBLIC_API_BASE_URL is missing in mobile/.env.local."
}

$apiUrl = $apiLine -replace "^EXPO_PUBLIC_API_BASE_URL=", ""
if ([string]::IsNullOrWhiteSpace($apiUrl)) {
  throw "EXPO_PUBLIC_API_BASE_URL is empty in mobile/.env.local."
}

if ($apiUrl -eq $exampleValue) {
  Write-Host "Mitair API URL targets Android emulator backend: $apiUrl"
} elseif ($apiUrl -match "^https?://") {
  Write-Host "Mitair API URL configured: $apiUrl"
} else {
  throw "EXPO_PUBLIC_API_BASE_URL must be an http(s) URL including /api/v1. Current value: $apiUrl"
}

if ($apiUrl -notmatch "/api/v1/?$") {
  throw "EXPO_PUBLIC_API_BASE_URL must include the /api/v1 prefix. Current value: $apiUrl"
}
