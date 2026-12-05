# ChatGPT PowerShell Bridge - diagnostics.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File install\diagnose.ps1 [-Json]

[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "ChatGptPowerShellBridge"),
    [switch]$Json
)

$ErrorActionPreference = "Stop"
$AppDir = Join-Path $InstallDir "app"
$standalone = Join-Path $AppDir "CPB-NativeHost.exe"

if (-not (Test-Path $AppDir)) {
    Write-Host "The bridge is not installed at $InstallDir." -ForegroundColor Yellow
    Write-Host "Run install\install.ps1 first."
    exit 1
}

if (Test-Path $standalone) {
    if ($Json) { & $standalone --diagnose --json } else { & $standalone --diagnose }
    exit $LASTEXITCODE
}

$python = Get-Command "python.exe" -ErrorAction SilentlyContinue
if ($python) {
    if ($Json) { & $python.Source -I (Join-Path $AppDir "bridge\diagnostics.py") --json }
    else { & $python.Source -I (Join-Path $AppDir "bridge\diagnostics.py") }
    exit $LASTEXITCODE
}

$py = Get-Command "py.exe" -ErrorAction SilentlyContinue
if ($py) {
    if ($Json) { & $py.Source -3 -I (Join-Path $AppDir "bridge\diagnostics.py") --json }
    else { & $py.Source -3 -I (Join-Path $AppDir "bridge\diagnostics.py") }
    exit $LASTEXITCODE
}

Write-Host "Python was not found; install Python 3.9+ or use the standalone release." -ForegroundColor Red
exit 1
