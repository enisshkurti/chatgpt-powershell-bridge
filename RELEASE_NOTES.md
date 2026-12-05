# CHATGPT-POWERSHELL-BRIDGE v1.0.1 — Audit, browser-verified release

This is the **stable 1.0.1 release**. It fixes defects found in an independent audit of
1.0.0, adds the missing browser verification harness, hardens process containment, and
adapts the extension to the current ChatGPT user interface. It does not add features.

The browser gate is met: an automated run drove an unmodified installed extension in a
real Brave process against a **signed-in** ChatGPT session, executed a harmless PowerShell
command for real and inserted the output back into the same conversation (13/13 checks,
`docs/evidence/live-chatgpt-brave-profile.json`).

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

### Fixed during live validation

Found on the real, signed-in site; the replica page could not show them:

- **Assistant turns moved.** ChatGPT no longer renders `[data-message-author-role]` or
  `article[data-testid^="conversation-turn"]`; assistant turns carry `data-dil-response`
  and code blocks `data-code-block` / `data-client-defined-widget="code_block"`. Without
  the new fallbacks no *Run with Bridge* button appeared on the live page.
- **Hidden composer.** The live editor is a ProseMirror `div[contenteditable][role="textbox"]`
  without `#prompt-textarea`, and a hidden 0×0 editor exists next to it. Selection now
  requires a rendered, non-zero box, so results land in the visible composer.
- **Send control.** It is labelled `Send` (no `data-testid="send-button"`); the optional
  auto-submit matcher accepts both.
- **Installer could half-uninstall.** Removing the application directory and then failing
  on a locked `CPB-NativeHost.exe` left a partial installation. It now stops stale hosts,
  removes when possible, updates in place, and verifies the installed extension.

## Added in 1.0.1

- **Windows Job Object containment.** Every execution is assigned to a job with
  `KILL_ON_JOB_CLOSE`; cancellation and host exit now terminate grandchildren. Verified
  with a real `Start-Process` grandchild.
- **Browser acceptance harness** (`tests/browser/`): drives the unmodified extension in a
  real Brave/Edge process, executes real PowerShell, and verifies insertion routing.
- **Live validation harness** (`tests/browser/live-e2e.cjs`): runs the same arc against
  `chatgpt.com` in an isolated profile and reports PENDING when signed out.
- **Service-worker test suite** (13 tests) and **containment tests** (3 tests).
- **`Brave with Bridge.cmd`**, written by the installer, so Brave can start with the
  extension loaded without a debugging port.

## Verification

| Suite | Result |
| --- | --- |
| Python | 88 collected, 87 passed, 1 skipped |
| Node | 21 passed |
| Ruff | 0 findings |
| Browser — Brave 158 | 18/18 checks |
| Browser — Edge 158 | 18/18 checks |
| Browser — Chrome 158 | blocked by the browser under automation |
| Live origin smoke (signed out) | 5/5 |
| **Live ChatGPT round trip (signed in)** | **13/13 — real output `BRIDGE_LIVE_OK`, Completed, inserted** |
| Installer (fresh, upgrade, purge) | 7/7 |

Full detail and evidence files: `docs/TEST_REPORT.md`, `docs/BROWSER_ACCEPTANCE.md`,
`docs/evidence/`. Audit findings: `docs/AUDIT_1.0.1.md`.

## Known limitations

- Chrome cannot be scripted with an unpacked extension (Chrome 158 disables
  `--load-extension` and blocks `chrome-extension://` pages under automation). Brave and
  Edge are verified; Chrome is documented as manual-install only.
- The risk classifier is advisory; approval is the control.
- Job objects contain the process tree but are not a sandbox.
- Not tested on Windows 10 or non-English Windows locales.

## Install

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\install.ps1
```

Load `%LOCALAPPDATA%\ChatGptPowerShellBridge\app\extension` as an unpacked extension in
Brave, Edge or Chrome — or run `Brave with Bridge.cmd` from the same folder to start Brave
with it already loaded. Enable real execution in the popup settings; simulation mode is on
by default. Verify the download against `SHA256SUMS.txt`.

## Upgrading from 1.0.0

Run the 1.0.1 installer over the existing installation. Configuration, logs and history
are preserved (verified: a custom `timeout_seconds` survived the upgrade), and the native
host is replaced in place.
