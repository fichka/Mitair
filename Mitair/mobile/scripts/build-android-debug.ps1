$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$androidDir = Join-Path $projectRoot "android"
$sdkPath = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$jdk17 = "C:\Program Files\Java\jdk-17"

if (-not (Test-Path $androidDir)) {
  throw "Android directory not found. Run 'npm run android:prebuild' first."
}

if (-not (Test-Path $jdk17)) {
  throw "JDK 17 not found at $jdk17"
}

if (-not (Test-Path $sdkPath)) {
  throw "Android SDK not found at $sdkPath"
}

$env:JAVA_HOME = $jdk17
$env:ANDROID_HOME = $sdkPath
$env:ANDROID_SDK_ROOT = $sdkPath
$env:NODE_ENV = "production"
$env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"

Push-Location $androidDir
try {
  .\gradlew.bat assembleDebug
}
finally {
  Pop-Location
}
