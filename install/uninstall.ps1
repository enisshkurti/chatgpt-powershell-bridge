# ChatGPT PowerShell Bridge - uninstaller (per-user, no administrator rights).
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File install\uninstall.ps1 [-Purge]
#
# -Purge also removes configuration, logs and execution history.

[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "ChatGptPowerShellBridge"),
    [switch]$Purge
)

$ErrorActionPreference = "Stop"
$HostName = "com.chatgpt.powershell_bridge"

Write-Host ""
Write-Host "ChatGPT PowerShell Bridge - uninstaller" -ForegroundColor Cyan
Write-Host ""

$browsers = @(
    "Software\Google\Chrome\NativeMessagingHosts",
    "Software\Microsoft\Edge\NativeMessagingHosts",
    "Software\BraveSoftware\Brave-Browser\NativeMessagingHosts"
)

foreach ($browser in $browsers) {
    $keyPath = "HKCU:\$browser\$HostName"
    if (Test-Path $keyPath) {
        Remove-Item -Path $keyPath -Recurse -Force
        Write-Host "  Removed registration: $browser"
    }
}

$appDirs = @(
    (Join-Path $InstallDir "app"),
    (Join-Path $InstallDir "extension"),
    (Join-Path $InstallDir "native")
)
# Older layouts kept the extension beside app/; remove leftovers if present.
foreach ($dir in $appDirs) {
    if (Test-Path $dir) {
        Remove-Item -Path $dir -Recurse -Force
        Write-Host "  Removed $dir"
    }
}

$launcher = Join-Path $InstallDir "native-host.cmd"
if (Test-Path $launcher) {
    Remove-Item -Path $launcher -Force
    Write-Host "  Removed $launcher"
}

$braveLauncher = Join-Path $InstallDir "Brave with Bridge.cmd"
if (Test-Path $braveLauncher) {
    Remove-Item -Path $braveLauncher -Force
    Write-Host "  Removed $braveLauncher"
}

if ($Purge) {
    if (Test-Path $InstallDir) {
        Remove-Item -Path $InstallDir -Recurse -Force
        Write-Host "  Removed $InstallDir (configuration and history purged)"
    }
} else {
    Write-Host ""
    Write-Host "Configuration, logs and history were kept in:"
    Write-Host "  $InstallDir"
    Write-Host "Re-run with -Purge to remove them."
}

Write-Host ""
Write-Host "Uninstallation complete." -ForegroundColor Green
Write-Host "Remove the extension from your browser's extensions page if it is still listed."
Write-Host ""
