# ChatGPT PowerShell Bridge - per-user installer (no administrator rights).
#
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
#
# Optional:
#   -InstallDir <path>   default: %LOCALAPPDATA%\ChatGptPowerShellBridge
#   -SkipExtensionCopy   do not copy the unpacked extension
#   -NoVerify            skip the post-install diagnostics

[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "ChatGptPowerShellBridge"),
    [switch]$SkipExtensionCopy,
    [switch]$NoVerify
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$HostName = "com.chatgpt.powershell_bridge"
$ExtensionId = "diijmkpljheligcamccifepinpejmngb"
$AppDir = Join-Path $InstallDir "app"
$NativeDir = Join-Path $InstallDir "native"
$ManifestPath = Join-Path $NativeDir "$HostName.json"
$LauncherPath = Join-Path $InstallDir "native-host.cmd"

function Step($message) { Write-Host "  $message" }
function Fail($message) { Write-Host "ERROR: $message" -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "ChatGPT PowerShell Bridge - installer" -ForegroundColor Cyan
Write-Host "Install location: $InstallDir"
Write-Host ""

# ---------------------------------------------------------------- prerequisites
if (-not (Test-Path (Join-Path $RepoRoot "bridge\native_host.py"))) {
    Fail "bridge\native_host.py not found. Run this script from the downloaded release folder."
}
if (-not (Test-Path (Join-Path $RepoRoot "extension\manifest.json"))) {
    Fail "extension\manifest.json not found. The release archive is incomplete."
}

$StandaloneExe = Join-Path $RepoRoot "native-host\CPB-NativeHost.exe"
foreach ($candidate in @(
    (Join-Path $RepoRoot "CPB-NativeHost.exe"),
    (Join-Path $RepoRoot "dist\CPB-NativeHost.exe")
)) {
    if (-not (Test-Path $StandaloneExe) -and (Test-Path $candidate)) {
        $StandaloneExe = $candidate
    }
}
$PythonPath = $null
$UsePyLauncher = $false

if (-not (Test-Path $StandaloneExe)) {
    $python = Get-Command "python.exe" -ErrorAction SilentlyContinue
    if ($python) {
        $PythonPath = $python.Source
    } else {
        $py = Get-Command "py.exe" -ErrorAction SilentlyContinue
        if ($py) {
            $PythonPath = $py.Source
            $UsePyLauncher = $true
        }
    }
    if (-not $PythonPath) {
        Fail "Python 3.9+ was not found and this package has no standalone host. Install Python from https://www.python.org/downloads/windows/ and re-run the installer."
    }
    $versionText = & $PythonPath -c "import sys; print('%d.%d' % sys.version_info[:2])"
    $parts = $versionText.Trim().Split(".")
    if ([int]$parts[0] -lt 3 -or ([int]$parts[0] -eq 3 -and [int]$parts[1] -lt 9)) {
        Fail "Python $versionText is too old. Python 3.9 or newer is required."
    }
    Step "Python: $PythonPath ($versionText)"
} else {
    Step "Standalone host: $StandaloneExe"
}

# ----------------------------------------------------------------- copy files
Step "Copying the bridge to $AppDir"
# A native host that is still running keeps CPB-NativeHost.exe locked. Removing
# the whole directory first used to wipe the installation and then fail, so the
# removal is best effort and the files are always written on top of what is left.
Get-Process -Name "CPB-NativeHost" -ErrorAction SilentlyContinue |
    Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300
if (Test-Path $AppDir) {
    try {
        Remove-Item -Path $AppDir -Recurse -Force -ErrorAction Stop
    } catch {
        Write-Warning "A bridge process still holds files in $AppDir; updating in place."
    }
}
New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
foreach ($folder in @("bridge", "security")) {
    $target = Join-Path $AppDir $folder
    New-Item -ItemType Directory -Path $target -Force | Out-Null
    Copy-Item -Path (Join-Path (Join-Path $RepoRoot $folder) "*") -Destination $target -Recurse -Force
}
Get-ChildItem -Path $AppDir -Recurse -Directory -Filter "__pycache__" |
    ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }

if (Test-Path $StandaloneExe) {
    Copy-Item -Path $StandaloneExe -Destination (Join-Path $AppDir "CPB-NativeHost.exe") -Force
}

if (-not $SkipExtensionCopy) {
    $extensionTarget = Join-Path $AppDir "extension"
    New-Item -ItemType Directory -Path $extensionTarget -Force | Out-Null
    Copy-Item -Path (Join-Path (Join-Path $RepoRoot "extension") "*") -Destination $extensionTarget -Recurse -Force
    if (-not (Test-Path (Join-Path $extensionTarget "manifest.json"))) {
        Fail "The extension files could not be installed into $extensionTarget."
    }
    Step "Extension copied to $extensionTarget"
}

New-Item -ItemType Directory -Path $NativeDir -Force | Out-Null
New-Item -ItemType Directory -Path (Join-Path $InstallDir "logs") -Force | Out-Null

# Tell the host where its configuration and history live. This keeps custom
# install locations self-contained instead of falling back to %LOCALAPPDATA%.
[IO.File]::WriteAllText(
    (Join-Path $AppDir "cpb-data-dir.txt"),
    $InstallDir,
    (New-Object Text.UTF8Encoding($false))
)

# ------------------------------------------------------------------- launcher
if (Test-Path $StandaloneExe) {
    $HostTarget = Join-Path $AppDir "CPB-NativeHost.exe"
} else {
    $HostTarget = $LauncherPath
    if ($UsePyLauncher) {
        $commandLine = "@echo off`r`nsetlocal`r`n`"$PythonPath`" -3 -I -u `"$AppDir\bridge\native_host.py`" %*`r`n"
    } else {
        $commandLine = "@echo off`r`nsetlocal`r`n`"$PythonPath`" -I -u `"$AppDir\bridge\native_host.py`" %*`r`n"
    }
    [IO.File]::WriteAllText($LauncherPath, $commandLine, (New-Object Text.UTF8Encoding($false)))
    Step "Launcher: $LauncherPath"
}

# ------------------------------------------- Brave launcher (convenience)
# Brave ignores --load-extension when an instance is already running, so this
# launcher gives the owner a supported, repeatable way to start Brave with the
# bridge enabled without touching their normal shortcuts.
$BraveExe = $null
foreach ($candidate in @(
    (Join-Path $env:ProgramFiles "BraveSoftware\Brave-Browser\Application\brave.exe"),
    (Join-Path ${env:ProgramFiles(x86)} "BraveSoftware\Brave-Browser\Application\brave.exe"),
    (Join-Path $env:LOCALAPPDATA "BraveSoftware\Brave-Browser\Application\brave.exe")
)) {
    if ($candidate -and (Test-Path $candidate)) { $BraveExe = $candidate; break }
}
if ($BraveExe -and -not $SkipExtensionCopy) {
    $template = Join-Path $PSScriptRoot "brave-with-bridge.cmd.template"
    if (Test-Path $template) {
        $content = (Get-Content -Raw -LiteralPath $template)
        $content = $content.Replace("__EXTENSION_DIR__", (Join-Path $AppDir "extension")).Replace("__BRAVE_EXE__", $BraveExe)
        $content = $content -replace "(?<!`r)`n", "`r`n"
        $braveLauncher = Join-Path $InstallDir "Brave with Bridge.cmd"
        [IO.File]::WriteAllText($braveLauncher, $content, (New-Object Text.UTF8Encoding($false)))
        Step "Brave launcher: $braveLauncher"
    }
}

# ------------------------------------------------------ native host manifest
$manifest = [ordered]@{
    name            = $HostName
    description     = "ChatGPT PowerShell Bridge native messaging host"
    path            = $HostTarget
    type            = "stdio"
    allowed_origins = @("chrome-extension://$ExtensionId/")
}
$json = $manifest | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText($ManifestPath, $json, (New-Object Text.UTF8Encoding($false)))
Step "Native host manifest: $ManifestPath"

# ---------------------------------------------------------------- registration
$browsers = [ordered]@{
    "Chrome" = "Software\Google\Chrome\NativeMessagingHosts"
    "Edge"   = "Software\Microsoft\Edge\NativeMessagingHosts"
    "Brave"  = "Software\BraveSoftware\Brave-Browser\NativeMessagingHosts"
}

$registered = @()
foreach ($browser in $browsers.Keys) {
    $keyPath = "HKCU:\$($browsers[$browser])\$HostName"
    try {
        New-Item -Path $keyPath -Force | Out-Null
        Set-Item -Path $keyPath -Value $ManifestPath
        $registered += $browser
        Step "Registered for $browser"
    } catch {
        Step "Could not register for $browser (skipped): $($_.Exception.Message)"
    }
}

if ($registered.Count -eq 0) {
    Fail "No browser registration could be written. Nothing was executed."
}

# ---------------------------------------------------------------- config file
$ConfigPath = Join-Path $InstallDir "config.json"
if (-not (Test-Path $ConfigPath)) {
    $env:CPB_DATA_DIR = $InstallDir
    if (Test-Path $StandaloneExe) {
        Step "Creating default configuration (host will do this on first run)"
    } else {
        & $PythonPath -I -c "import sys; sys.path.insert(0, r'$AppDir'); from bridge import config; config.save_config(config.load_config())"
        if ($LASTEXITCODE -ne 0) { Fail "Could not create the default configuration." }
    }
    Step "Configuration: $ConfigPath"
} else {
    Step "Existing configuration preserved: $ConfigPath"
}

# ------------------------------------------------------------------ verify
if (-not $NoVerify) {
    Write-Host ""
    Write-Host "Verifying installation" -ForegroundColor Cyan
    if (Test-Path $StandaloneExe) {
        & (Join-Path $AppDir "CPB-NativeHost.exe") --diagnose
    } elseif ($UsePyLauncher) {
        & $PythonPath -3 -I (Join-Path $AppDir "bridge\diagnostics.py")
    } else {
        & $PythonPath -I (Join-Path $AppDir "bridge\diagnostics.py")
    }
}

Write-Host ""
Write-Host "Installation complete." -ForegroundColor Green
Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Open chrome://extensions (or edge://extensions / brave://extensions)."
Write-Host "  2. Enable Developer mode."
Write-Host "  3. Choose 'Load unpacked' and select:"
Write-Host "     $(Join-Path $AppDir 'extension')"
Write-Host "  4. Open ChatGPT, ask for a PowerShell command, and use 'Run with Bridge'."
if ($BraveExe -and -not $SkipExtensionCopy) {
    Write-Host ""
    Write-Host "  Brave users can also start the browser with the bridge preloaded:"
    Write-Host "     $(Join-Path $InstallDir 'Brave with Bridge.cmd')"
    Write-Host "  (close Brave completely first; Brave ignores the flag otherwise)"
}
Write-Host ""
Write-Host "Real execution is disabled by default. Enable it in the extension settings."
Write-Host "Uninstall with: powershell -NoProfile -ExecutionPolicy Bypass -File install\uninstall.ps1"
Write-Host ""
