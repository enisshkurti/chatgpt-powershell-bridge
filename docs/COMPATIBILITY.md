# Compatibility

This table records what was actually verified, not what is expected to work.

## Operating systems

| OS | Version | Status | Notes |
| --- | --- | --- | --- |
| Windows 11 | 10.0.26100 | Tested | Installer, diagnostics, host, extension loading path |
| Windows 10 | 22H2 | NOT TESTED | Same Native Messaging and PowerShell API surface; no Windows 10 machine was available |
| Windows Server | — | NOT TESTED | Not a target |
| macOS / Linux | — | NOT SUPPORTED | Host execution path is Windows-specific |

## PowerShell

| Runtime | Version | Status |
| --- | --- | --- |
| Windows PowerShell | 5.1.26100.9818 | Tested (execution, errors, timeout, cancel, UTF-8) |
| PowerShell 7 | 7.7.0 | Detected, selectable, and exercised by the runtime smoke check |
| PowerShell 6 | — | Not tested; detection accepts `pwsh` generically |
| PowerShell < 5.1 | — | Not supported |

## Browsers

| Browser | Native host registration | Extension UI end to end |
| --- | --- | --- |
| Google Chrome | Verified (HKCU key + manifest) | NOT TESTED |
| Microsoft Edge | Verified | NOT TESTED |
| Brave | Verified | NOT TESTED |
| Chromium (other) | Registration key not written by the installer | NOT TESTED |

The extension requires Manifest V3 and Chrome 114+ (the manifest declares `minimum_chrome_version`). End-to-end UI verification needs a person to load the unpacked extension and use a signed-in ChatGPT session; it was not performed automatically in this release.

## Python (source installation)

| Version | Status |
| --- | --- |
| 3.13 | Tested |
| 3.12 | CI target |
| 3.9 – 3.11 | Supported by code (`requires-python >=3.9`), not individually tested locally |
| 3.8 and older | Not supported |

## ChatGPT

- Host permission: `https://chatgpt.com/*`.
- Conversation pages: `/c/<uuid>`; the new-chat page is also allowed for detection.
- **No compatibility certification.** ChatGPT's DOM is not a public API and can change at any time. Detection uses `[data-message-author-role="assistant"]` with an article fallback, and composer insertion uses `#prompt-textarea` with a contenteditable fallback.
- If detection stops working, execution itself is unaffected.

## Packaging

| Artifact | Verified |
| --- | --- |
| `CPB-NativeHost.exe` (PyInstaller one-file, x64) | Built and executed on Windows 11 |
| Python launcher (`native-host.cmd`) | Executed with framed protocol |
| Release zip + `SHA256SUMS.txt` | Built and checksum-verified |
