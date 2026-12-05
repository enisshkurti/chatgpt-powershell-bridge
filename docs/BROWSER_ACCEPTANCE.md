# Browser acceptance

This document records how the extension is verified in a real browser, what that
proof covers. The live signed-in step was completed for `v1.0.1`; the project is now in
maintenance mode, so this document is the procedure to reuse if ChatGPT changes its UI.

## How the automated run works

`tests/browser/e2e.cjs` starts a real browser with a fresh, isolated profile and the
**unmodified** `extension/` directory, then drives it over the DevTools protocol:

- the real native messaging registration and the installed host executable,
- real PowerShell processes and real captured output,
- `https://chatgpt.com` mapped to a local TLS server (`--host-resolver-rules`,
  `--ignore-certificate-errors`) that serves a replica of the ChatGPT markup,
- the approval UI opened as the actual `chrome-extension://<id>/ui/popup.html` page.

Nothing in the shipped extension is patched or special-cased for the test. The page,
and only the page, is a replica: selectors are `[data-message-author-role]`, `pre > code`,
`#prompt-textarea` and `[data-testid="send-button"]`, which are the anchors the content
script uses.

```bash
node tests/browser/e2e.cjs --browser brave
node tests/browser/e2e.cjs --browser edge
```

Results are written to `docs/evidence/browser-<name>.json`.

## Results, 2026-12-05

| Check | Brave 158.1.100.62 | Edge 158.0.4370.61 |
| --- | --- | --- |
| Extension installed and active | PASS | PASS |
| Native host connection (HELLO) | PASS | PASS |
| PowerShell detection | PASS (5.1 / 7.7.0) | PASS |
| Simulation mode reset | PASS | PASS |
| Code-block detection adds *Run with Bridge* | PASS | PASS |
| Clicking the button queues the command | PASS | PASS |
| Preview shows command, directory, runtime, risk | PASS | PASS |
| Nothing executes before approval | PASS | PASS |
| Simulation does not execute | PASS | PASS |
| Enabling real execution in settings | PASS | PASS |
| Real execution of a harmless command | PASS (`Completed`, exit 0) | PASS (`Completed`, exit 0) |
| Structured output capture | PASS (stdout, exit, duration) | PASS |
| Result inserted into the originating conversation | PASS | PASS |
| No insertion into another conversation | PASS (blocked) | PASS (blocked) |
| Duplicate execution prevention | PASS | PASS |
| Emergency stop cancels a running command | PASS (`Cancelled`) | PASS (`Cancelled`) |
| Reload keeps detection and connection | PASS | PASS |
| Edited command needs a fresh preview | PASS | PASS |
| **Total** | **18/18 PASS** | **18/18 PASS** |

### Chrome

Chrome 158 ignores `--load-extension` (the switch was disabled in Chrome 137) and
blocks automation navigation to `chrome-extension://` pages
(`ERR_BLOCKED_BY_CLIENT`). Loading the unpacked extension over CDP
(`Extensions.loadUnpacked`) returns the expected id but the extension's pages stay
blocked in the automation profile, so no checks could run.

**Chrome: NOT TESTED** — recorded in `docs/evidence/browser-chrome.json`. The manual
procedure below applies.

## Live origin

`tests/browser/live-smoke.cjs` loads the real `https://chatgpt.com` (signed out, no
cookies read, no message sent) with the unmodified extension:

| Check | Result |
| --- | --- |
| Real origin page loads | PASS |
| Content script mounts its UI host on chatgpt.com | PASS |
| Extension popup loads (v1.0.1) | PASS |
| Native host connects from the real origin | PASS |
| No extension console errors | PASS |

Evidence: `docs/evidence/live-chatgpt-brave.json`.

This proves installation, injection and the native connection on the real origin. It
does **not** prove detection of a real assistant message, because that needs a signed-in
conversation.

## Automated live harness

`tests/browser/live-e2e.cjs` runs the same code path against the real site:

```bash
node tests/browser/live-e2e.cjs                 # reports PENDING when signed out
node tests/browser/live-e2e.cjs --signed-in     # sends exactly one prompt in a NEW chat
```

It opens a fresh chat, asks for one PowerShell line, waits for the assistant block,
clicks *Run with Bridge*, approves in the popup, checks the captured output and inserts
it. It never opens an existing conversation and never reads cookies or storage. When the
profile is signed out it records PENDING rather than a pass.

## Starting Brave with the bridge

`--load-extension` is ignored by an already-running Brave, so the installer writes
`%LOCALAPPDATA%\ChatGptPowerShellBridge\Brave with Bridge.cmd`. Close Brave completely
and run it; Brave starts with the extension loaded alongside the owner's other
extensions, without any change to the profile or shortcuts.

## Live validation on a signed-in ChatGPT session

Run on 2026-12-05 with an unmodified installed extension, an isolated dedicated Brave
profile (`%LOCALAPPDATA%\ChatGptPowerShellBridge\brave-profile`), and a debugging port
bound to `127.0.0.1` only. The owner's Default profile was never opened, and no cookie,
credential or session was read out of the browser.

Command: `node tests/browser/live-e2e.cjs --attach --signed-in --port 9378`

Result: **13 passed, 0 failed, 0 pending** — evidence in
`docs/evidence/live-chatgpt-brave-profile.json`.

| Check | Result |
| --- | --- |
| chatgpt.com loads in the isolated profile | PASS |
| Signed-in session (composer present) | PASS |
| Extension loaded in Brave | PASS (v1.0.1) |
| Native host connected | PASS |
| One prompt sent in a new chat | PASS |
| Assistant PowerShell block detected on the live page | PASS (`Write-Output "BRIDGE_LIVE_OK"`) |
| *Run with Bridge* offered under the live block | PASS |
| Clicking it queues the block | PASS |
| Popup approval preview matches the live block | PASS |
| Simulation mode executes nothing | PASS (`Simulated (not executed)`) |
| Real execution returns the live output | PASS (`BRIDGE_LIVE_OK`) |
| Execution reported Completed | PASS |
| Result inserted into the same live conversation | PASS |

This run is what found and fixed the live-UI differences listed in `CHANGELOG.md`
(assistant-turn markup, hidden composer, send-button label).

## Manual replay checklist

1. Open Brave with the extension loaded (`brave://extensions` → Developer mode →
   *Load unpacked* → `%LOCALAPPDATA%\ChatGptPowerShellBridge\app\extension`).
2. Open a ChatGPT conversation you are signed in to and ask:
   *"Give me a PowerShell command that prints the current date."*
3. Confirm a **Run with Bridge** button appears under the code block.
4. Click it, open the extension popup, and confirm the preview matches the block.
5. With **Simulation mode** on, press *Run command* and confirm
   "Simulated (not executed)".
6. Open Settings, enable **Allow real execution**, save, queue the block again, press
   *Run command*, and confirm `Completed` with the date in the output.
7. Press *Insert into ChatGPT* and confirm the formatted result appears in the composer
   of that same conversation (not another tab).
8. Send a second command in a different conversation and confirm results never cross
   conversations; press **Stop all** while a `Start-Sleep 60` command runs and confirm
   `Cancelled`.

The automated live run above already performed the equivalent of steps 1–7 on a
signed-in session, so the browser gate is **met**. The checklist remains for manually
replaying it, for example after a ChatGPT UI change, and steps 4–6 of the cross-
conversation and emergency-stop behaviour are covered by the replica acceptance run
(18/18 in Brave and Edge).
