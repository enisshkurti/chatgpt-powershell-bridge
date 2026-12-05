# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-12-05

Security and correctness release after an independent audit of 1.0.0. The extension's
approval queue could never reach the native host, so 1.0.0's queue path was unusable;
several isolation and replay details are fixed as well. No feature scope was added.

### Fixed

- `PREPARE` was sent without the command text (the queue passed `undefined`), so every
  queued command failed with `COMMAND_REQUIRED`. This made the end-to-end flow
  impossible in 1.0.0. Covered by new service-worker regression tests.
- Approving an edited command executed the **previously** prepared command text while
  the popup showed the new one. An edited command now resets the approval, is
  re-previewed, and needs a second explicit confirmation.
- Result insertion could fall back to an arbitrary ChatGPT tab, or to the last result
  when the requested execution was unknown. Insertion now requires the exact result,
  tab and conversation that produced it.
- The content script accepted an insertion into a different conversation when the
  originating conversation could no longer be determined.
- The popup reported failure for actions that succeeded (`Insert`/`Insert & send`
  returned `INSERTED` instead of `OK`), and a command edit was reported as a raw
  `PREVIEW_UPDATED` status.
- The approval popup was rejected as an untrusted sender when opened in a tab instead
  of the toolbar popup.
- A 30-second duplicate window blocked deliberately re-running the same code block;
  duplicate protection now covers only the queue and a 1.5 s double-click guard.
- Approval tokens and binding hashes were written to `chrome.storage.local`; they are
  no longer persisted, and a restored item is re-prepared before it can run.

### Added

- Windows Job Object containment per execution (`security/jobobject.py`): the whole
  process tree is assigned to a job with `KILL_ON_JOB_CLOSE`, so cancellation and host
  exit terminate grandchildren as well. Verified with a real grandchild process.
- Browser acceptance harness (`tests/browser/`) driving an unmodified extension in a
  real Brave/Edge process over the DevTools protocol, plus a live-origin smoke check.
- Service-worker regression suite (`tests/background.test.js`, 13 tests) with a Chrome
  and Native Messaging stub.
- `tests/test_jobobject.py` (3 containment tests).
- `Brave with Bridge.cmd`: the installer writes a launcher that starts Brave with the
  extension loaded, so no manual *Load unpacked* step is needed each time.
- `tests/browser/live-e2e.cjs`: a live validation harness that opens a new ChatGPT chat,
  queues the assistant's PowerShell block, approves it and checks the real output — it
  reports PENDING instead of guessing when the profile is signed out.

### Fixed during live validation

The browser gate was finally exercised against a **signed-in** session on the real
`chatgpt.com`. That run exposed UI changes the replica page could not show:

- ChatGPT no longer renders `[data-message-author-role]` or
  `article[data-testid^="conversation-turn"]`. Assistant turns now carry
  `data-dil-response`, and code blocks carry `data-code-block` and
  `data-client-defined-widget="code_block"`. The content script gained those
  fallbacks; without them no *Run with Bridge* button appeared on the live site.
- The live composer is a ProseMirror `div[contenteditable][role="textbox"]` without
  `#prompt-textarea`, and the page also contains a hidden 0×0 editor. Composer
  selection now requires a rendered box of non-zero size, so the hidden editor can no
  longer be chosen and insertions land in the visible composer.
- The send control is labelled `Send` and has no `data-testid="send-button"`; the
  optional auto-submit matcher accepts both forms.
- The installer removed the whole application directory and then failed when a running
  native host held `CPB-NativeHost.exe`, leaving a half-installed tree. It now stops
  stale hosts, removes only when possible, updates files in place and verifies the
  installed extension.

The live result is recorded in `docs/BROWSER_ACCEPTANCE.md` and
`docs/evidence/live-chatgpt-brave-profile.json`.

### Changed

- Release archives include the documentation set (`docs/`, policy and status files).
- `scripts/build_release.py` refuses a tag/version mismatch and verifies the bundled
  executable's reported version before packaging.
- Archive text is stored with LF endings, so the extension archive is byte-identical
  regardless of the checkout's line-ending settings. The PyInstaller executable embeds
  build output and is therefore not bit-reproducible; its version is verified instead.

### Documentation

- `docs/AUDIT_1.0.1.md` records the audit findings and their resolution.
- `docs/TEST_REPORT.md` reconciles the previously reported test totals.
- `docs/BROWSER_ACCEPTANCE.md` documents the acceptance run and the remaining manual
  step on a signed-in ChatGPT session.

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
