# CHATGPT-POWERSHELL-BRIDGE v1.0.1-rc.3 — Audit and browser-verification release candidate

This is a **release candidate**, not a stable release. It fixes defects found in an
independent audit of 1.0.0, adds the missing browser verification harness, and hardens
process containment. It does not add features.

Why a candidate: the last acceptance gate — observing the bridge in a **signed-in**
ChatGPT conversation in the owner's browser — requires a person. Until that is done the
gate is pending and the release stays explicitly labelled `rc`.

## Fixed in 1.0.1

- **The queue could never reach the host.** `PREPARE` was sent without the command text,
  so every queued block failed with `COMMAND_REQUIRED`. This made 1.0.0's end-to-end flow
  impossible; it is now covered by service-worker regression tests.
- **Edited commands ran the old text.** Editing a command in the popup and pressing
  *Run* executed the previously prepared text. An edit now resets the approval, is
  re-previewed, and needs a second confirmation.
- **Result insertion could land in the wrong conversation.** Two fallbacks were removed:
  "any ChatGPT tab" and "the last result". Insertion now requires the exact result, tab
  and conversation.
- **Approval tokens at rest.** Tokens and binding hashes were written to
  `chrome.storage.local`; they no longer are.
- **Popup rejected in a tab.** The approval page was only trusted as the toolbar popup.
- **30-second lockout.** Re-running the same code block was blocked; duplicate protection
  now covers only the queue plus a 1.5 s double-click guard.
- **UI reported false failures** for successful insertions and for command edits.

## Added in 1.0.1

- **Windows Job Object containment.** Every execution is assigned to a job with
  `KILL_ON_JOB_CLOSE`; cancellation and host exit now terminate grandchildren. Verified
  with a real `Start-Process` grandchild.
- **Browser acceptance harness** (`tests/browser/`): drives the unmodified extension in a
  real Brave/Edge process, executes real PowerShell, and verifies insertion routing.
- **Service-worker test suite** (13 tests) and **containment tests** (3 tests).

## Verification

| Suite | Result |
| --- | --- |
| Python | 88 collected, 87 passed, 1 skipped |
| Node | 21 passed |
| Browser — Brave 158 | 18/18 checks |
| Browser — Edge 158 | 18/18 checks |
| Browser — Chrome 158 | blocked by the browser under automation |
| Live origin smoke (signed out) | 5/5 |
| Installer (fresh, upgrade, purge) | 7/7 |

Full detail and evidence files: `docs/TEST_REPORT.md`, `docs/BROWSER_ACCEPTANCE.md`,
`docs/evidence/`. Audit findings: `docs/AUDIT_1.0.1.md`.

## Still pending

Detection and composer insertion on a **live signed-in** ChatGPT session. The steps are
in `docs/BROWSER_ACCEPTANCE.md`; once they pass, 1.0.1 can be promoted to stable without
further code changes.

## Install

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
```

Load `%LOCALAPPDATA%\ChatGptPowerShellBridge\app\extension` as an unpacked extension in
Brave, Edge or Chrome, then enable real execution in the popup settings. Simulation mode
is on by default. Verify the download against `SHA256SUMS.txt`.

## Upgrading from 1.0.0

Run the 1.0.1 installer over the existing installation. Configuration, logs and history
are preserved (verified: a custom `timeout_seconds` survived the upgrade), and the
native host is replaced in place.
