param(
  [switch]$AllowLocalApiFallback,
  [switch]$Publish
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$repoRoot = Split-Path -Parent $projectRoot
$workspaceRoot = Split-Path -Parent $repoRoot
$toolRoot = Join-Path $workspaceRoot ".android-tools"
$portableJdk = Join-Path $toolRoot "jdk17"
$portableSdk = Join-Path $toolRoot "android-sdk"
$envFile = Join-Path $projectRoot ".env.local"
$androidDir = Join-Path $projectRoot "android"
$apkPath = Join-Path $androidDir "app\build\outputs\apk\release\app-release.apk"

if (-not $env:JAVA_HOME -and (Test-Path (Join-Path $portableJdk "bin\java.exe"))) {
  $env:JAVA_HOME = $portableJdk
}
if (-not $env:ANDROID_HOME -and (Test-Path (Join-Path $portableSdk "platforms\android-36"))) {
  $env:ANDROID_HOME = $portableSdk
}

if (-not $env:JAVA_HOME -or -not (Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  throw "JDK 17 was not found. Set JAVA_HOME or install the portable toolchain in $portableJdk."
}
if (-not $env:ANDROID_HOME -or -not (Test-Path (Join-Path $env:ANDROID_HOME "platforms\android-36"))) {
  throw "Android SDK Platform 36 was not found. Set ANDROID_HOME or install it in $portableSdk."
}

$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:NODE_ENV = "production"
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"

$apiUrl = ""
if (Test-Path $envFile) {
  $apiLine = Get-Content $envFile | Where-Object { $_ -match "^EXPO_PUBLIC_API_BASE_URL=" } | Select-Object -First 1
  if ($apiLine) {
    $apiUrl = ($apiLine -split "=", 2)[1].Trim()
  }
}
if ([string]::IsNullOrWhiteSpace($apiUrl)) {
  if (-not $AllowLocalApiFallback) {
    throw "EXPO_PUBLIC_API_BASE_URL is empty. Configure the hosted FastAPI URL or pass -AllowLocalApiFallback for an internal build."
  }
  Write-Warning "Building with the local Android API fallback. Hosted backend features will not work on a physical phone."
}

Push-Location $projectRoot
try {
  npm run typecheck
  Push-Location $androidDir
  try {
    .\gradlew.bat assembleRelease
  }
  finally {
    Pop-Location
  }

  if (-not (Test-Path $apkPath)) {
    throw "Gradle completed without producing $apkPath."
  }

  $bundleEntry = tar -tf $apkPath | Select-String -SimpleMatch "assets/index.android.bundle"
  if (-not $bundleEntry) {
    throw "Release APK is invalid: assets/index.android.bundle is missing. Do not publish this file."
  }

  $apkSigner = Join-Path $env:ANDROID_HOME "build-tools\36.0.0\apksigner.bat"
  & $apkSigner verify $apkPath
  if ($LASTEXITCODE -ne 0) {
    throw "APK signature verification failed."
  }

  if ($Publish) {
    $targets = @(
      (Join-Path $projectRoot "public\Mitair.apk"),
      (Join-Path $repoRoot "apk-landing\downloads\Mitair.apk"),
      (Join-Path $workspaceRoot "landing\Mitair.apk")
    )
    foreach ($target in $targets) {
      Copy-Item -LiteralPath $apkPath -Destination $target -Force
    }
  }

  Get-FileHash -Algorithm SHA256 -LiteralPath $apkPath
}
finally {
  Pop-Location
}
