# Installation

## Requirements

- Windows 10 or 11 (x64) — Windows 11 build 26100 was used for testing.
- Google Chrome, Microsoft Edge or Brave (Manifest V3, Chrome 114+).
- No administrator rights.
- Either the bundled standalone host (`native-host\CPB-NativeHost.exe`) or Python 3.9+.

## Install (release archive)

1. Download `CHATGPT-POWERSHELL-BRIDGE-v1.0.0-windows-x64.zip` from the Releases page.
2. Verify the download:

   ```powershell
   Get-FileHash .\CHATGPT-POWERSHELL-BRIDGE-v1.0.0-windows-x64.zip -Algorithm SHA256
   ```

   Compare against the matching line in `SHA256SUMS.txt`.

3. Extract the archive (do not run from inside the zip).
4. In PowerShell, from the extracted folder:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
   ```

   The installer:
   - copies the bridge to `%LOCALAPPDATA%\ChatGptPowerShellBridge\app`,
   - installs the extension next to it,
   - writes the native messaging manifest,
   - registers it for Chrome, Edge and Brave under `HKEY_CURRENT_USER`,
   - writes `Brave with Bridge.cmd`, a launcher that starts Brave with the extension,
   - creates a default configuration (simulation mode on),
   - runs diagnostics.

   It does not need elevation, does not change execution policy, and does not touch other registry keys.

5. Load the extension:
   - `chrome://extensions` — or `edge://extensions`, `brave://extensions`
   - enable **Developer mode**
   - **Load unpacked** → `%LOCALAPPDATA%\ChatGptPowerShellBridge\app\extension`

   **Brave shortcut.** The installer also writes
   `%LOCALAPPDATA%\ChatGptPowerShellBridge\Brave with Bridge.cmd` when Brave is present.
   Close Brave completely (the flag is ignored by a running instance) and run it: Brave
   starts with the extension loaded, alongside your other extensions. This avoids the
   manual *Load unpacked* step every time. It does not modify your Brave profile or your
   normal shortcuts.

6. Open the extension popup. The status bar should show **Bridge: Connected** and a PowerShell version.

   If it shows *Offline*, the native host is not registered for that browser build. Run
   `install\diagnose.ps1` and check the `native-messaging` line.

## Install from source

```powershell
git clone https://github.com/enisshkurti/chatgpt-powershell-bridge.git
cd chatgpt-powershell-bridge
powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
```

Without `dist\CPB-NativeHost.exe`, the installer writes a launcher that runs the Python host with `-I -u`. Python 3.9+ must be on `PATH` or installed via `py.exe`.

## First-run setup

The bridge starts in **simulation mode**, which validates and classifies commands without executing them.

To enable real execution:

1. Popup → **Settings**.
2. Clear **Simulation mode**.
3. Enable **Allow real execution**.
4. Optionally add approved directories (one absolute path per line) and adjust the timeout.
5. **Save settings**.

The mode badge changes from *Simulation* to *Real execution*.

## Upgrading

1. Unzip the new release over a new folder.
2. Run `install\install.ps1` again. It replaces the program files and manifest but **preserves** `config.json`, logs and history.
3. In the browser extensions page, press **Reload** on the extension.

The extension id is fixed by the manifest key, so existing approvals and the native host registration keep working.

## Repair

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\repair.ps1
```

Re-copies files, rewrites the manifest, re-registers browsers and re-verifies. Configuration is untouched.

## Diagnostics

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\diagnose.ps1
# machine-readable
powershell -NoProfile -ExecutionPolicy Bypass -File install\diagnose.ps1 -Json
```

Checks: Python/standalone runtime, configuration, PowerShell runtimes, a harmless execution round trip, browser registration, extension integrity, protocol self-test and approval binding.

## Uninstall

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\uninstall.ps1
```

Removes the program, manifest and all three registry registrations, and keeps configuration/history. Add `-Purge` to remove those too. Remove the extension from the browser's extensions page if it is still listed.

## Unsigned binaries

The executable and scripts are not code-signed. Windows SmartScreen may show "Windows protected your PC" for the downloaded zip or exe. Use **More info → Run anyway** only after verifying the SHA-256 checksum. Do not disable antivirus or SmartScreen. If your organisation blocks unsigned binaries, run the Python host path instead, or build from source.

## Browser-specific notes

- **Chrome / Brave:** `chrome://extensions` / `brave://extensions`; Brave may require *Allow extensions in private windows* if you want the button there.
- **Edge:** `edge://extensions`; the same unpacked folder works.
- Native Messaging registration is per-user; a browser run as a different Windows user will not see it.

## Where things live

| Path | Contents |
| --- | --- |
| `%LOCALAPPDATA%\ChatGptPowerShellBridge\app` | Program and extension |
| `…\config.json` | Settings |
| `…\history.jsonl` | Redacted execution history |
| `…\logs\host.log` | Diagnostics log |
| `…\native\com.chatgpt.powershell_bridge.json` | Native messaging manifest |
| `HKCU\Software\…\NativeMessagingHosts\com.chatgpt.powershell_bridge` | Browser registration |
