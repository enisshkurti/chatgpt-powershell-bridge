# ChatGPT PowerShell Bridge - repair.
#
# Re-copies the bridge, rewrites the native messaging manifest, re-registers
# with installed browsers and verifies the result. Configuration is preserved.
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File install\repair.ps1

[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "ChatGptPowerShellBridge")
)

$ErrorActionPreference = "Stop"
$installer = Join-Path $PSScriptRoot "install.ps1"

Write-Host ""
Write-Host "ChatGPT PowerShell Bridge - repair" -ForegroundColor Cyan
Write-Host ""

if (-not (Test-Path $installer)) {
    Write-Host "ERROR: install.ps1 is missing next to repair.ps1." -ForegroundColor Red
    exit 1
}

& $installer -InstallDir $InstallDir
exit $LASTEXITCODE
