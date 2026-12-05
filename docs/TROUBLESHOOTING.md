# Troubleshooting

Start here:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\diagnose.ps1
```

Each line reports `PASS`, `FAIL` or `SKIP` with a reason. `SKIP` for the extension check means the diagnostic ran from a folder without a sibling `extension` directory (for example a packaged host only).

## The popup says "Offline"

- Run diagnostics. If `native-messaging` fails, the host is not registered for your browser: re-run `install\install.ps1`.
- Press the refresh button in the popup to reconnect.
- Check the manifest path exists:

  ```powershell
  Get-Content "$env:LOCALAPPDATA\ChatGptPowerShellBridge\native\com.chatgpt.powershell_bridge.json"
  ```

  `path` must point to an existing file.
- Reload the extension in `chrome://extensions`. Native Messaging registration is read when the extension starts.

## "Native host has exited" or the port disconnects immediately

- Read `%LOCALAPPDATA%\ChatGptPowerShellBridge\logs\host.log`.
- If the log says `rejected launch`, the extension id does not match `allowed_extension_ids`. The release extension has the fixed id `diijmkpljheligcamccifepinpejmngb`; a modified manifest key or a different extension produces a different id.
- A Python launcher (`native-host.cmd`) that points to a moved or uninstalled Python will fail silently from the browser's perspective. Re-run the installer or use the standalone executable.

## No "Run with Bridge" button appears

- The block must look like PowerShell (cmdlet names, `$variables`, PowerShell pipelines) or carry a PowerShell language label. Plain shell or mixed code may be ignored.
- ChatGPT may have changed its markup. The adapter is the single maintenance point; detection failing never affects execution safety. Report the selector issue with the surrounding HTML.
- Reload the page after installing or reloading the extension.

## "No PowerShell runtime was found"

- Install PowerShell 7 (`winget install Microsoft.PowerShell`) or use Windows PowerShell 5.1, which ships with Windows.
- Run `install\diagnose.ps1`; the `powershell` check lists what was detected.
- If PowerShell is installed in a non-standard location, add it to `PATH`.

## "The working directory does not exist" / "outside your approved directories"

- The directory must exist and be a folder.
- If approved directories are configured, the resolved path (after symlinks/junctions) must be inside one of them. Remove the restriction in Settings if it is too narrow.

## Command does not run in real mode

- The mode badge must say **Real execution**. Simulation off alone shows **Execution locked**.
- Approvals expire after five minutes; press **Prepare & run** again.
- If the command was edited, the old approval is invalidated by design.

## Output is cut off

- Output is capped at 256 KiB per stream by default. Raise `max_output_bytes` in Settings (up to 4 MiB) or redirect to a file and read it in a second command.
- Very large results are also trimmed so the message stays under Chrome's 1 MB limit; the result is marked as truncated.

## Nothing is inserted into ChatGPT

- The tab that produced the command must still be open on the same conversation. A mismatch is refused to avoid posting into the wrong chat.
- Make sure you are on the conversation page (`/c/...`), not the new-chat landing page.
- ChatGPT's composer markup may have changed.

## Windows SmartScreen or antivirus warning

The binaries are unsigned. Verify the SHA-256 from `SHA256SUMS.txt`, then choose **More info → Run anyway**. Do not disable antivirus or SmartScreen. If policy blocks unsigned binaries, use the Python host from source.

## Installation fails with "Python was not found"

Use the release archive that contains `native-host\CPB-NativeHost.exe`, or install Python 3.9+ from python.org and re-run the installer.

## Uninstall left something behind

`uninstall.ps1` removes program files and registry entries but keeps configuration, logs and history unless you pass `-Purge`. Remove the extension from the browser's extensions page manually if it is still listed.

## Reset everything

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\uninstall.ps1 -Purge
powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
```

Then reload the extension.
