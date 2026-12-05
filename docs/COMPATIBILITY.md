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

| Browser | Version | Native host registration | Automated end-to-end |
| --- | --- | --- | --- |
| Brave | 158.1.100.62 | Verified | **18/18 checks PASS** |
| Microsoft Edge | 158.0.4370.61 | Verified | **18/18 checks PASS** |
| Google Chrome | 158.0.8127.108 | Verified | **BLOCKED** — Chrome ignores `--load-extension` since 137 and blocks `chrome-extension://` pages under automation (`ERR_BLOCKED_BY_CLIENT`) |
| Chromium (other) | — | Registration key not written by the installer | NOT TESTED |

The extension requires Manifest V3 and Chrome 114+ (the manifest declares
`minimum_chrome_version`). The automated runs load the unmodified extension into a real
browser, serve a replica of the ChatGPT markup on the real origin, and drive the queue,
approval, real execution and insertion through the actual UI
(`tests/browser/e2e.cjs`). A signed-in ChatGPT session was also covered by the automated
live run (13/13) described in `docs/BROWSER_ACCEPTANCE.md`.

The project is in maintenance mode: this scope is final for the 1.0.x line, and Chrome,
Windows 10 and non-English locales remain untested rather than supported claims.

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
