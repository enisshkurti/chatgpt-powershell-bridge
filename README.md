# ChatGPT PowerShell Bridge

A local-first browser extension that connects ChatGPT Web with Windows PowerShell through a secure, user-controlled Native Messaging bridge. Commands and results move between the conversation and your shell without copy-paste, and nothing executes without your explicit approval of the exact command and directory.

> **Independent project.** This is an independent open-source project and is not affiliated with, endorsed by, or sponsored by OpenAI or Microsoft. "ChatGPT" and "PowerShell" are used only to describe what the tool interoperates with.

![Extension popup showing a queued command awaiting approval](docs/images/popup.png)

*The approval popup, rendered with sample data. Commands are only ever approved here, never in page UI.*

## The problem

ChatGPT is good at writing PowerShell, but running it means copying the command into a terminal, then copying the output back into the conversation. That round trip is slow and error-prone, especially for multi-line scripts and long output.

Tools that offer "AI runs shell commands" usually do it by removing you from the loop. This project takes the opposite position: **the model proposes, you approve, your machine executes, and the result returns to the same conversation.**

## Features

- **Code-block detection** — PowerShell blocks in assistant replies get a *Run with Bridge* button. Detection is a suggestion, never authorisation.
- **Explicit approval** — every execution needs a click in the extension popup, on a command preview that shows the exact text, directory and runtime.
- **Single-use, bound approvals** — the native host issues a token bound to a hash of the command, working directory and runtime. Editing anything invalidates it.
- **Simulation mode by default** — commands are validated and classified but never executed until you turn simulation off *and* enable real execution.
- **Risk classification** — advisory labels (informational → critical) for deletion, recursion, registry, services, network, installation, credential access and similar operations.
- **Real execution** — Windows PowerShell 5.1 and PowerShell 7+, with timeout, cancellation, emergency stop, and child-process cleanup.
- **Structured results** — stdout, stderr, exit code, timings, working directory and truncation flags, with best-effort secret redaction.
- **Return to ChatGPT** — copy, insert into the composer, or (opt-in) submit, always back to the tab and conversation the command came from.
- **Local history** — redacted, capped, clearable.
- **Diagnostics** — one command checks registration, runtimes, extension integrity and protocol compatibility.

## Supported platforms and browsers

| Item | Status |
| --- | --- |
| Windows 11 (26100) | Tested |
| Windows 10 | Not tested (should work; same PowerShell and Native Messaging APIs) |
| Windows PowerShell 5.1 | Tested |
| PowerShell 7.7 | Tested |
| Google Chrome | Blocked under automation by Chrome 158 (extension loading); manual procedure provided |
| Microsoft Edge | 18/18 automated browser checks passed |
| Brave | 18/18 automated browser checks passed (primary target) |
| Signed-in ChatGPT conversation | Pending owner acceptance (see `docs/BROWSER_ACCEPTANCE.md`) |
| macOS / Linux | Not supported |

See [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) for exactly what was and was not verified, [docs/BROWSER_ACCEPTANCE.md](docs/BROWSER_ACCEPTANCE.md) for the
browser acceptance run and the remaining manual step, and [docs/TEST_REPORT.md](docs/TEST_REPORT.md) for evidence.

## Architecture

```
ChatGPT Web (chatgpt.com)
        ↕  content script + Manifest V3 service worker
Browser Extension
        ↕  chrome.runtime.connectNative (4-byte length framed JSON)
Native Messaging Host (Python, or a standalone .exe)
        ↕  isolated child process, approved command only
Windows PowerShell
```

No server, no account, no cloud service, no telemetry. The bridge runs entirely on your machine. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Installation

Prerequisites: Windows 10/11, a Chromium browser, and either the standalone release or Python 3.9+.

1. Download `CHATGPT-POWERSHELL-BRIDGE-v1.0.1-windows-x64.zip` from the [Releases](../../releases) page and verify it against `SHA256SUMS.txt`.
2. Extract it, then run:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
   ```

   This installs per user to `%LOCALAPPDATA%\ChatGptPowerShellBridge`, registers the native host for Chrome, Edge and Brave, and verifies the installation. **No administrator rights are required.**
3. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`), enable **Developer mode**, choose **Load unpacked**, and select:

   ```
   %LOCALAPPDATA%\ChatGptPowerShellBridge\app\extension
   ```
4. If the extension shows *Offline*, press the refresh button once.

**Brave users** can skip the manual load: the installer writes `Brave with Bridge.cmd` next to the installation. Close Brave completely and run that file — it starts Brave with the bridge already loaded, next to your other extensions, without touching your profile.

Full instructions, including upgrades and removal: [docs/INSTALLATION.md](docs/INSTALLATION.md).

### First run

The bridge starts in **simulation mode**. To execute for real:

1. Open the extension popup → **Settings**.
2. Clear **Simulation mode**, enable **Allow real execution**, and save.
3. Optionally set an approved directory and a timeout.

## Usage

1. Ask ChatGPT: *"Show me the PowerShell commands to list the 10 largest files in my Downloads folder."*
2. A **Run with Bridge** button appears under the PowerShell block.
3. Click it. The command is queued, validated and risk-classified.
4. Open the extension. Review the exact command, directory, runtime and risk.
5. Press **Run command** (or **Edit** first — editing resets the approval).
6. When it finishes, press **Insert into ChatGPT**; ChatGPT sees a structured result block and can analyse it.

Nothing in page content, AI output or terminal output can approve or start a command. The approval UI lives only in the extension.

## Security model

- Simulation mode is on by default; real execution requires two separate opt-ins.
- Every execution requires a fresh, single-use approval bound to the exact command, directory and runtime.
- The host validates the calling extension origin (`chrome-extension://<id>/`) and ignores anything else.
- Messages are strictly validated, size-limited, and replay/deduplication protected.
- PowerShell scripts are passed as a UTF-16LE `-EncodedCommand` argument, so quoting cannot inject or alter syntax.
- Child processes are terminated on timeout, cancellation, emergency stop or host shutdown.
- Output is redacted for common credential shapes before storage or display; anything flagged sensitive is never auto-submitted.
- Execution is isolated per command. There is no persistent shell session in this version.

Known limits are documented honestly: the risk classifier is advisory, redaction is best-effort, and working-directory rules are not a filesystem sandbox. Read [SECURITY.md](SECURITY.md) and [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) before enabling real execution.

## Privacy

No telemetry, analytics, accounts or remote services. Command text is sent only to your own local process. Output is stored in a local history file you can clear from the popup. See [PRIVACY.md](PRIVACY.md).

## Known limitations

- ChatGPT's page structure can change at any time and break code-block detection; the adapter is isolated for that reason, but it requires periodic maintenance.
- Only PowerShell runs; other shells are not supported.
- Output is truncated at 256 KiB per stream by default (configurable).
- The risk classifier is heuristic and must not be treated as a security boundary.
- Redaction cannot catch every possible secret format.
- No persistent session, so commands cannot share variables between approvals.
- Unsigned executable/installer warnings are expected; see the troubleshooting guide.

## Troubleshooting

Start with the built-in diagnostics:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\diagnose.ps1
```

Common cases and fixes: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md). Development setup and test commands are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Security reporting

Please do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md) for the private reporting route.

## License

MIT — see [LICENSE](LICENSE). Third-party components are listed in [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md).

## Disclaimer

This is an independent open-source project and is not affiliated with, endorsed by, or sponsored by OpenAI or Microsoft. Website integration may require maintenance when ChatGPT changes its interface. There is no official compatibility certification.
