# Roadmap

## 1.0.0 — released

Approval-based command execution, result return, hardened native host, per-user installation, diagnostics, documentation and CI.

## 1.1 — Reliability

- Validate and document Chrome, Edge and Brave end to end on clean Windows 10 and Windows 11 machines.
- Harden the ChatGPT DOM adapter against markup changes: multiple selector strategies, a fixture-based adapter test harness and a visible "detection may need updating" state.
- Reconnect automatically after browser restart and service-worker suspension, with a clear in-popup timeline.
- Add a one-click "open the ChatGPT tab that produced this result" action.

## 1.2 — Usability

- Keyboard-only approval flow and a command palette for queued commands.
- Per-directory defaults remembered per conversation.
- Result diffing for repeated commands.
- Optional structured JSON export of history.

## 1.3 — Security hardening

- Optional Windows Job Object containment per execution and verified cleanup of grandchildren.
- Signed release binaries (Authenticode) and documented verification steps.
- Pluggable redaction rule set with user-defined patterns.
- Independent security review of the approval handshake and origin checks.

## 2.0 — Investigate

- Persistent PowerShell sessions behind an explicit, documented opt-in with a session reset control.
- Additional shells (only if they can meet the same approval and isolation guarantees).
- Localization.

## Explicit non-goals

- Autonomous or unattended execution.
- Bypassing ChatGPT or browser security controls.
- Extracting cookies, session tokens or undocumented API access.
- Hosted backends, accounts, telemetry or paid tiers.
