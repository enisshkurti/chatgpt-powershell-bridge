# CHATGPT-POWERSHELL-BRIDGE v1.0.0 — First Public Release

The first stable, working release. It turns the earlier simulation-only prototype into a real, approval-based bridge between ChatGPT Web and Windows PowerShell.

## What you can do now

- Ask ChatGPT for a PowerShell command, press **Run with Bridge** under the code block, review the exact command, directory, runtime and risk in the extension, then approve it.
- Get structured output back — stdout, stderr, exit code, duration, working directory — and insert it into the same conversation.
- Keep real execution off by default; simulation mode validates everything without running it.

## Highlights

- **Approval you can verify.** Every run needs a single-use token bound to the command, directory and runtime. Editing the command invalidates it.
- **PowerShell 5.1 and 7+.** Detected automatically, selectable per request.
- **Bounded execution.** Timeout, cancellation, emergency stop, child-process termination.
- **Honest security.** Advisory risk labels, best-effort secret redaction, sensitive output held from automatic submission, and a threat model that states the residual risks.
- **No Python required.** A standalone `CPB-NativeHost.exe` is included.
- **Per-user install.** No administrator rights, no execution-policy changes, clean uninstall.

## Install

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
```

Then load `%LOCALAPPDATA%\ChatGptPowerShellBridge\app\extension` as an unpacked extension in Chrome, Edge or Brave. Full steps: `docs/INSTALLATION.md`.

Verify the download against `SHA256SUMS.txt`.

## Verified

- 91 automated tests pass (83 Python, 8 Node), 1 skipped for environment reasons.
- 11 end-to-end tests execute real PowerShell through the full approval handshake.
- Installer cycle on Windows 11 26100: install, diagnostics 8/8, repair, uninstall, reinstall.
- Standalone executable executes commands with no Python installed.

## Not verified in this release

The extension UI was **not** exercised end to end in a live browser by the maintainer's automated run. Chrome, Edge and Brave are documented as *NOT TESTED* for the UI; native host registration for all three was verified. Windows 10 was not tested. Please open an issue with the diagnostic output if something does not work in your environment.

## Known limitations

- ChatGPT's DOM can change and break code-block detection; execution safety is unaffected.
- Risk classification is advisory; it is not a sandbox.
- Redaction cannot catch every secret format.
- No persistent shell session between approvals.
- Binaries are unsigned; check the checksums or build from source.

## Requirements

Windows 10/11 x64, a Chromium browser (Chrome 114+), and PowerShell 5.1 or 7+.

## License

MIT. This is an independent project, not affiliated with, endorsed by, or sponsored by OpenAI or Microsoft.
