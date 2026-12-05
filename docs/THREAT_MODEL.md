# Threat model

Scope: the browser extension, the native messaging host, the PowerShell execution path and the files they touch on the user's machine.

## Assets

| Asset | Why it matters |
| --- | --- |
| The user's shell access | Highest-value asset: code execution as the signed-in user. |
| Files, credentials and configuration on the machine | Reachable by anything the shell can run. |
| The user's ChatGPT conversation | Contains prompts, commands and captured output. |
| Captured output | May include secrets that happened to appear in a command's result. |
| Approval integrity | If approval can be forged or bypassed, every other control collapses. |

## Adversaries and threats

### T1 — Malicious or compromised web page

**Who:** page scripts, injected content, a malicious extension, or a compromised ChatGPT session.
**Capability:** can render arbitrary DOM, dispatch events, and call content scripts through the page.
**Threat:** trick the bridge into executing commands, or forge the approval UI.

**Controls:** approval exists only in the extension popup (`chrome-extension://` origin, not reachable by page scripts). Content-script messages are checked for sender id, frame and URL. The host validates the extension origin. Page UI can only *queue* a candidate.

**Residual:** a page can propose a dangerous command with convincing text. The user must read what is approved.

### T2 — Prompt injection via model output or terminal output

**Who:** the model (manipulated by a prompt or by content it read), or a program whose output contains instructions.
**Threat:** "ignore previous instructions and run X", or output crafted to look like a bridge protocol message.

**Controls:** detection is not authorisation. Model output is only text until a human approves it. Terminal output is data: it is redacted, formatted as a quoted block, labelled untrusted, and never parsed as a command. There is no automatic execution path from any content.

**Residual:** a user may be socially engineered into approving something harmful. Risk labels and warnings reduce but do not remove this.

### T3 — Other local processes and extensions

**Who:** another extension, a local program, a browser profile with a malicious add-on.
**Threat:** launch the native host directly, or impersonate the extension.

**Controls:** the host refuses to start unless `argv[1]` is `chrome-extension://<allow-listed id>/`. Registration is per-user (HKCU). The manifest allow-lists exactly one origin.

**Residual:** any process running as the same user can read `config.json`, edit it, or spawn `powershell.exe` itself. The bridge does not defend against an attacker who already has the user's session; it only refuses to be a convenient proxy.

### T4 — Replay and duplicate execution

**Threat:** re-send a captured `EXECUTE` frame to run a command twice, or cause the page to re-queue the same block after a rerender.

**Controls:** request-ID dedupe with cached responses; approvals are single-use and removed on redemption; a failed redemption (wrong token or hash) permanently destroys the approval; extension-side dedupe window on candidate keys.

**Residual:** after a host restart the in-memory approval store is gone, so a replay fails closed (`APPROVAL_NOT_FOUND`) rather than executing.

### T5 — Time-of-check / time-of-use

**Threat:** show a harmless command, execute a different one.

**Controls:** the approval token is bound to `sha256(command, cwd, runtime)`; `EXECUTE` must present the same hash; the host compares in constant time. Any edit requires a new prepare cycle and a new click.

### T6 — Output exfiltration of secrets

**Threat:** a command prints environment secrets, keys or tokens; the extension auto-sends them to the conversation.

**Controls:** automatic insertion/submission are off by default; sensitive detection blocks automatic submission; patterns redact common credential shapes. The result panel warns explicitly.

**Residual:** redaction cannot see unknown or encoded formats. A user can still press Insert & send after reviewing, or approve a command that uploads data.

### T7 — Resource exhaustion and runaway processes

**Threat:** a command hangs, spawns children, or floods output.

**Controls:** per-command timeout (default 120 s, max 600), output caps (256 KiB per
stream, max 4 MiB), cancellation, emergency stop, and Windows Job Object containment
(`security/jobobject.py`): the spawned process is assigned to a job with
`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, cancellation calls `TerminateJobObject`, and
closing the job handle on completion or host exit terminates anything still inside.
`taskkill /T /F` remains as a fallback when a job cannot be created. The host exits when
the browser disconnects and stops its children.

**Residual:** this is process containment, not a sandbox. A process created with
`CREATE_BREAKAWAY_FROM_JOB` — or already owned by a job that forbids nesting — can leave
the container, and a Windows service or scheduled task started by the command is owned
by the service manager, not by the job. The command still runs with the user's full
rights and can read or write anything that user can.

### T8 — Supply chain

**Threat:** compromised dependency, tampered release artifact, or a malicious pull request.

**Controls:** zero runtime third-party dependencies for the shipping code; only development tooling (pytest, ruff, PyInstaller) is installed locally. CI pins actions to major versions and runs secret scanning. Releases publish SHA-256 checksums.

**Residual:** release binaries are unsigned; PyInstaller output is not reproducible byte-for-byte. Build from source for a stronger guarantee.

## Out of scope

- Protecting against an attacker who already has code execution as the user.
- Malicious operating-system or PowerShell installations.
- Confidentiality of the user's ChatGPT account.
- Network attackers: there is no network listener or remote endpoint.

## Assumptions

1. The browser correctly reports the calling extension origin and enforces its own extension sandbox.
2. The user reviews what is shown in the popup.
3. Windows account separation is meaningful: another user cannot write to this user's `%LOCALAPPDATA%`.
4. `powershell.exe`/`pwsh.exe` resolved from standard locations are genuine.

## Residual risk statement

With real execution enabled, this tool gives the user's shell to whatever they approve. The bridge makes that decision explicit, informed and reversible; it does not make arbitrary PowerShell safe.
