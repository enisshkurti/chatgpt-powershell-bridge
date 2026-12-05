# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-05

First public release. This replaces the earlier simulation-only prototype with a working, approval-based bridge.

### Added

- Real PowerShell execution through a Native Messaging host, supporting Windows PowerShell 5.1 and PowerShell 7+ with automatic runtime detection and user selection.
- Two-step approval handshake: `PREPARE` returns a preview, risk classification and a single-use token bound to the command, directory and runtime; `EXECUTE` redeems it.
- Simulation mode on by default, plus a separate opt-in for real execution.
- Advisory risk classifier covering deletion, recursion, registry, services, process termination, software installation, network operations, privilege elevation, credential access and disk operations.
- Working-directory validation with symlink/junction resolution and optional approved roots.
- Execution engine with timeout, cancellation, emergency stop, child-process cleanup, UTF-8 capture and output truncation.
- Best-effort secret redaction for private keys, cloud tokens, JWTs, connection strings and credential assignments; sensitive output is held from automatic submission.
- Manifest V3 extension: ChatGPT code-block detection, inline *Run with Bridge* button, trusted approval popup, command editing, queue, history, runtime selector, settings, connection diagnostics and emergency stop.
- Structured result return to the originating tab and conversation, with copy, insert, and opt-in submit.
- Per-user installer, uninstaller, repair and diagnostics for Chrome, Edge and Brave, with no administrator rights and no global execution-policy changes.
- Standalone `CPB-NativeHost.exe` so users without Python can run the host.
- Python and Node test suites, including end-to-end tests that spawn the real host and execute harmless PowerShell.
- Documentation set: architecture, installation, user guide, development, troubleshooting, threat model, test plan, test report, compatibility and release process.
- GitHub Actions CI for linting, tests, packaging, checksum verification and secret scanning.

### Changed

- Replaced the hardcoded single-conversation prototype with a tab- and conversation-aware extension.
- Native protocol moved to a validated request/response envelope with events, capability handshake and protocol version.
- Extension permissions reduced to `nativeMessaging`, `storage` and `https://chatgpt.com/*`.

### Security

- Native host validates the calling extension origin and rejects unknown extensions.
- Strict message schema validation, 4 MiB inbound limit, and outbound frames kept under Chrome's 1 MB limit.
- Replay protection by request ID plus single-use approvals.
- Commands passed as `-EncodedCommand`; no shell string interpolation.
- No automatic execution path, no autonomous mode.
- Owner-specific paths and identifiers removed from the shipping code.

### Removed

- The archived simulation prototype (kept outside the public repository), including its fixed conversation ID, Windows Sandbox supervisor scaffolding and backup files.

## [0.2.8] - 2026-11-24

Final prototype state, preserved for history. Simulation only: real command execution was denied by policy, results could not be submitted, and all approval states were display-only. Never released publicly.

[1.0.0]: https://github.com/enisshkurti/chatgpt-powershell-bridge/releases/tag/v1.0.0
[0.2.8]: https://github.com/enisshkurti/chatgpt-powershell-bridge
