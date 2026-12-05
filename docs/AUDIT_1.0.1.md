# Independent audit of 1.0.0 (basis for 1.0.1)

**Audited commit:** `75bab0a158ac2d7b98a76169d2724e20682e986c`
**Date:** 2026-12-05
**Method:** source review of every module plus executable tests, not a review of the
delivery report. Each finding below was reproduced before it was fixed, and each fix
has a regression test.

## Summary

| # | Severity | Area | Finding | State |
| --- | --- | --- | --- | --- |
| 1 | Critical | Approval queue / protocol | `PREPARE` was sent without `command`, so every queued command failed with `COMMAND_REQUIRED`. The extension could not work end to end. | Fixed + tested |
| 2 | High | Approval provenance | Approving an edited command executed the **stale** prepared command text while the UI showed the edited one. | Fixed + tested |
| 3 | High | Conversation isolation | Insertion fell back to "any ChatGPT tab" and to `lastResult` when the execution id was unknown. | Fixed + tested |
| 4 | Moderate | Conversation isolation | Content script accepted insertion when the originating conversation could no longer be determined. | Fixed + tested |
| 5 | Moderate | Trust boundary | The popup was trusted only when it had no `sender.tab`, so the same page opened in a tab was rejected as untrusted. | Fixed + tested |
| 6 | Moderate | Token lifecycle | Approval tokens and binding hashes were persisted in `chrome.storage.local`. | Fixed + tested |
| 7 | Moderate | Duplicate handling | A 30 s window blocked deliberately re-running the same code block, while the queue check already prevented duplicates. | Fixed + tested |
| 8 | Low | UI contract | `INSERT_RESULT` returned `INSERTED`, so the popup reported failure for successful insertions; edits surfaced a raw `PREVIEW_UPDATED`. | Fixed + tested |
| 9 | Low | Process containment | `taskkill /T` cannot contain processes that detach or break away; a grandchild could survive cancellation. | Fixed (Job Objects) + tested |
| 10 | Low | Packaging | Archives omitted `docs/`; nothing verified that the built executable or the git tag matched the packaged version. | Fixed |

## Audited and found sound

| Area | Evidence |
| --- | --- |
| Native Messaging framing | 4-byte length prefix, 4 MiB inbound cap, 900 KiB outbound cap, one frame per message, stdout redirected to stderr so stray prints cannot corrupt the stream. |
| Envelope validation | Unknown actions, extra fields, wrong protocol, bad request-id pattern and non-object payloads are rejected before dispatch. |
| Origin validation | `argv[1]` must match `^chrome-extension://([a-p]{32})/$` **and** be in `allowed_extension_ids`; a rejected launch exits 2 with empty stdout. |
| Approval token lifecycle | 32-byte URL-safe token, `hmac.compare_digest`, single-use (popped before validation so any mismatch burns it), 300 s TTL, bound to `sha256(command, cwd, runtime)`. |
| Replay protection | Request-id dedupe cache (600 s) returns the original response instead of re-executing. |
| Working-directory binding | Paths are expanded, existence-checked, `resolve(strict=True)`-canonicalised and optionally constrained to approved roots. |
| Emergency stop | `STOP_ALL` terminates the job/process tree and clears every pending approval; verified with a live `Start-Sleep` run. |
| Sensitive output | Pattern redaction for keys/tokens/JWT/connection strings; output flagged sensitive is never auto-inserted or auto-submitted. |
| Configuration | Atomic write via temp file + `os.replace`; `_coerce` whitelists types and ranges; unknown keys rejected; nothing executes by default. |
| Installation | Per-user HKCU registration only, no elevation, no machine-wide execution-policy change; manifest path and allowed origin are written explicitly. |
| Permissions | `nativeMessaging`, `storage`, `https://chatgpt.com/*` only; no `tabs`, no `<all_urls>`, no web-accessible resources. |
| Publication | MIT, no secrets, no owner paths in shipping code, gitleaks clean, `.gitleaks.toml` allowlists only the public extension key. |

## Finding detail

### 1. `PREPARE` never carried the command (critical)

```js
async function prepareItem(item, command, cwd) {
  const payload = await request("PREPARE", { command: command, ... });
```

Every caller used `prepareItem(item)`, so `command` was `undefined` and the host
answered `COMMAND_REQUIRED`. `tests/background.test.js` now asserts the command text
reaches the host, and the browser acceptance run exercises the whole path.

### 2. Edited command ran the old text (high)

`approve()` set `item.command` but kept `item.prepared`, so `EXECUTE` redeemed the
approval for the previous text. Now any edit resets the approval, re-prepares, returns
`PREVIEW_UPDATED`, and requires a second click after the user has seen the new command,
directory and risk level.

### 3. Insertion could target the wrong place (high)

`insertResult()` used `state.history.find(...) || state.lastResult` and
`findTabForConversation()` returned `tabs[0]` when the conversation was unknown. Both
fallbacks are removed: an unknown execution is an error, and only an exact conversation
match or the recorded originating tab is accepted.

### 9. Job Object containment (low)

Each execution now gets a job object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`; the
process is assigned immediately after spawn, cancellation calls `TerminateJobObject`,
and closing the handle kills anything left. `tests/test_jobobject.py` starts a real
grandchild through `Start-Process` and verifies it dies on cancellation.

Residual limitation (documented in `docs/THREAT_MODEL.md`): a process created with
`CREATE_BREAKAWAY_FROM_JOB` can still leave the job, and this is process containment,
not a filesystem sandbox.

## What the audit could not verify — and what the live run found

The audit could not verify the extension against **live, signed-in ChatGPT output**; the
browser acceptance run used a replica page served on the real origin. That gap was
closed afterwards with an automated run in an isolated Brave profile against a signed-in
`chatgpt.com` session (13/13 checks, `docs/evidence/live-chatgpt-brave-profile.json`),
and it surfaced four defects the replica could not:

1. **Detection (high).** Assistant turns no longer carry `data-message-author-role` or
   `article[data-testid^="conversation-turn"]`. They now use `data-dil-response`, with
   code blocks marked `data-code-block` / `data-client-defined-widget="code_block"`.
   Without fallbacks the *Run with Bridge* button never appeared on the live page.
2. **Composer selection (high).** `#prompt-textarea` is gone; the editor is a ProseMirror
   `div[contenteditable][role="textbox"]`, and the page also renders a hidden 0×0 editor
   that a plain selector matches first. Selection now requires a rendered non-zero box.
3. **Send control (low).** The button is labelled `Send` and has no data-testid; the
   auto-submit matcher accepts both forms.
4. **Installer (medium).** `Remove-Item -Recurse` on the application directory deleted the
   rest of the installation and then failed on a locked `CPB-NativeHost.exe`, leaving a
   broken tree. The installer now stops stale hosts, removes only when possible, updates
   files in place and verifies the installed extension.

All four are fixed and re-verified: the live run passes 13/13 and the replica acceptance
still passes 18/18 in Brave and Edge.
