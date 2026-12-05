#!/usr/bin/env bash
# Installer verification against the built release archives.
#
#   1. fresh install from the candidate archive with no Python on PATH
#   2. upgrade from the published v1.0.0 archive, keeping configuration
#   3. uninstall -Purge on disposable test data
#
# Run from the repository root: bash scripts/verify_installer.sh
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WT="C:/Users/PC/AppData/Local/Temp/cpb-verify"
PS="powershell.exe -NoProfile -ExecutionPolicy Bypass"
PY="$ROOT/.venv/Scripts/python.exe"
FAILED=0

step() { printf '\n=== %s ===\n' "$1"; }
check() { if [ "$2" = "$3" ]; then echo "PASS  $1 ($2)"; else echo "FAIL  $1 (got '$2', expected '$3')"; FAILED=$((FAILED+1)); fi }
checktrue() { if [ "$2" = "True" ] || [ "$2" = "true" ]; then echo "PASS  $1"; else echo "FAIL  $1 (got '$2')"; FAILED=$((FAILED+1)); fi }

rm -rf "$WT"
mkdir -p "$WT"

step "extract candidate archives"
"$PY" - "$ROOT" "$WT" <<'PY'
import sys, zipfile
root, work = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(f"{root}/dist/CHATGPT-POWERSHELL-BRIDGE-v1.0.1-windows-x64.zip") as archive:
    archive.extractall(f"{work}/candidate")
print("extracted candidate")
PY

step "1. fresh install without python on PATH"
PATH="/c/Windows/System32/WindowsPowerShell/v1.0:/c/Windows/System32:/c/Windows" $PS -File "$WT/candidate/CHATGPT-POWERSHELL-BRIDGE/install/install.ps1" \
    -InstallDir "C:\\Users\\PC\\AppData\\Local\\Temp\\cpb-verify\\install1" 2>&1 | grep -E "Standalone host|PASS|FAIL|ERROR" | head -12
VERSION="$("$WT/install1/app/CPB-NativeHost.exe" --version)"
check "installed host version" "$VERSION" "1.0.1"
if [ -f "$WT/install1/config.json" ]; then echo "PASS  configuration created"; else echo "NOTE  configuration created on first settings change only"; fi
if [ -f "$WT/install1/Brave with Bridge.cmd" ]; then
    grep -q 'BRIDGE_EXT=' "$WT/install1/Brave with Bridge.cmd" && echo "PASS  Brave launcher written with absolute paths" || { echo "FAIL  Brave launcher has no extension path"; FAILED=$((FAILED+1)); }
else
    echo "FAIL  Brave launcher missing"; FAILED=$((FAILED+1))
fi
REG="$(reg query 'HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.chatgpt.powershell_bridge' 2>/dev/null | grep -c 'cpb-verify.install1')"
check "registry points at the test installation" "$REG" "1"

step "2. upgrade from published v1.0.0"
gh release download v1.0.0 --pattern '*windows-x64.zip' --dir "$WT/v100" --clobber
"$PY" - "$WT" <<'PY'
import sys, zipfile, glob
work = sys.argv[1]
path = glob.glob(f"{work}/v100/*windows-x64.zip")[0]
with zipfile.ZipFile(path) as archive:
    archive.extractall(f"{work}/v100/extracted")
print("extracted 1.0.0")
PY
$PS -File "$WT/v100/extracted/CHATGPT-POWERSHELL-BRIDGE/install/install.ps1" \
    -InstallDir "C:\\Users\\PC\\AppData\\Local\\Temp\\cpb-verify\\install2" -NoVerify 2>&1 | grep -E "PASS|FAIL|ERROR|complete" | head -5
OLD="$("$WT/install2/app/CPB-NativeHost.exe" --version 2>/dev/null || "$WT/install2/native-host.cmd" --version 2>/dev/null)"
check "v1.0.0 host before upgrade" "$OLD" "1.0.0"
mkdir -p "$WT/install2/logs"
echo '{"schema_version":"1.0","timeout_seconds":300}' > "$WT/install2/config.json"
$PS -File "$WT/candidate/CHATGPT-POWERSHELL-BRIDGE/install/install.ps1" \
    -InstallDir "C:\\Users\\PC\\AppData\\Local\\Temp\\cpb-verify\\install2" -NoVerify 2>&1 | grep -E "ERROR|complete" | head -3
NEW="$("$WT/install2/app/CPB-NativeHost.exe" --version)"
check "host after upgrade" "$NEW" "1.0.1"
KEPT="$("$PY" -c "import json;print(json.load(open(r'$WT/install2/config.json'))['timeout_seconds'])")"
check "user settings preserved across upgrade" "$KEPT" "300"

step "3. uninstall -Purge on disposable data"
$PS -File "$WT/candidate/CHATGPT-POWERSHELL-BRIDGE/install/uninstall.ps1" \
    -InstallDir "C:\\Users\\PC\\AppData\\Local\\Temp\\cpb-verify\\install1" -Purge 2>&1 | grep -E "Removed|complete" | head -6
if [ -d "$WT/install1" ]; then echo "FAIL  purge left $WT/install1"; FAILED=$((FAILED+1)); else echo "PASS  purge removed the install directory"; fi
$PS -File "$WT/candidate/CHATGPT-POWERSHELL-BRIDGE/install/uninstall.ps1" \
    -InstallDir "C:\\Users\\PC\\AppData\\Local\\Temp\\cpb-verify\\install2" -Purge 2>&1 | grep -cE "Removed" >/dev/null
if [ -d "$WT/install2" ]; then echo "FAIL  purge left $WT/install2"; FAILED=$((FAILED+1)); else echo "PASS  second purge removed the install directory"; fi

step "restore the default installation"
$PS -File "$ROOT/install/install.ps1" 2>&1 | grep -E "PASS|FAIL|complete" | head -10

printf '\n%s\n' "$([ $FAILED -eq 0 ] && echo 'ALL INSTALLER CHECKS PASSED' || echo "$FAILED INSTALLER CHECK(S) FAILED")"
exit $FAILED
