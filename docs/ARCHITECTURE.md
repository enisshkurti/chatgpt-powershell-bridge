# Architecture

## Goals

Local-first, small, auditable, and secure by default. No backend, no database server, no cloud dependency, no telemetry. Every component must be testable without a browser.

## Components

```
ChatGPT Web (https://chatgpt.com)
  │  DOM: assistant messages, code blocks, composer
  ▼
Content script            extension/content.js
  │  chrome.runtime.sendMessage
  ▼
Service worker            extension/background.js
  │  chrome.runtime.connectNative (stdio)
  ▼
Native Messaging host     bridge/native_host.py  (or CPB-NativeHost.exe)
  │  policy, approvals, executor
  ▼
PowerShell process        powershell.exe / pwsh.exe
```

### Extension

- **`protocol.js`** — shared, dependency-free helpers: command normalisation, PowerShell detection heuristics, conversation URL parsing, result formatting. Unit-tested in Node.
- **`content.js`** — the ChatGPT adapter. Detects candidate code blocks, injects a shadow-DOM *Run with Bridge* button, and inserts approved results into the composer. It is deliberately the *only* place that knows about ChatGPT's markup, so a site redesign has a single maintenance point.
- **`background.js`** — owns the native port, request correlation, approval queue, execution mapping, history and persistence in `chrome.storage.local`. Survives service-worker suspension by rehydrating state and reconnecting lazily.
- **`ui/popup.html|css|js`** — the trusted control surface. This is the only place a command can be approved.

### Native host

- **`native_host.py`** — entry point. Validates the caller origin passed by the browser, redirects stray stdout to stderr so logging cannot corrupt the protocol, and runs the loop.
- **`host.py`** — dispatcher for `PING`, `HELLO`, `GET_STATE`, `PREPARE`, `EXECUTE`, `CANCEL`, `STOP_ALL`, `CLEAR_HISTORY`, `SET_CONFIG`. Owns dedupe, simulation/locked/real mode, and event emission.
- **`protocol.py`** — Native Messaging framing (4-byte little-endian length + UTF-8 JSON), strict envelope validation and response/event constructors.
- **`executor.py`** — process lifecycle: `-EncodedCommand` construction, capture with caps, timeout, cancellation, child-tree termination, redaction, result assembly.
- **`approvals.py`** — single-use tokens and the command/cwd/runtime binding hash.
- **`history.py`**, **`config.py`**, **`runtimes.py`**, **`diagnostics.py`**, **`logging_setup.py`**.

### Security package

- **`policy.py`** — origin parsing and allow-listing.
- **`risk.py`** — advisory classification rules.
- **`paths.py`** — directory resolution and approved-root checks.
- **`redact.py`** — pattern-based secret redaction and sensitivity detection.

## Execution lifecycle

```
content: CANDIDATE {command, sourceKey, conversation}
   background: queue → PREPARE {command, cwd, runtime}
host: resolve cwd → select runtime → classify risk → issue token (bound hash, 5 min TTL)
   popup: shows exact command, cwd, runtime, risk
user: presses Run  → EXECUTE {approval_id, token, command_hash, confirm:true}
host: redeem token (single use) → real mode? spawn : return SIMULATED
host: event EXEC_FINISHED {execution}
background: history → map to tab/conversation → optional auto-insert (never for sensitive)
   popup: Insert → content: insertion into composer of the same conversation
```

`EXECUTE` answers immediately with `STARTED`; the result arrives as an event so that `CANCEL` can be processed while a command runs. Framing is written under a lock because events are emitted from the executor thread.

## Security boundaries

| Boundary | Control |
| --- | --- |
| Web page → extension | Content script messages are validated by sender id, frame and URL. Page UI can only *queue*; it cannot approve. |
| Extension → host | Native Messaging origin argument must match an allow-listed extension id. |
| Host → shell | Only a redeemed, hash-bound approval starts a process. Simulation and locked modes return without spawning. |
| Shell → conversation | Output is data: redacted, size-capped, tagged untrusted, never parsed as a command. |
| Result → conversation | Insertion is addressed to the originating tab *and* conversation; a mismatch is refused. |

## Persistence

| Data | Location | Notes |
| --- | --- | --- |
| Config | `%LOCALAPPDATA%\ChatGptPowerShellBridge\config.json` | Secure defaults; atomic writes. |
| History | `…\history.jsonl` | Redacted, capped, clearable from the popup. |
| Logs | `…\logs\host.log` | Rotated, never on stdout. |
| Queue/history mirror | `chrome.storage.local` | Survives service-worker suspension. |
| Tokens | host memory only | Die with the process; a reconnect invalidates approvals. |

## Design decisions

- **No persistent shell (1.0.0).** Shared state between commands would make blast radius and cleanup harder to reason about. Isolated processes are the safe default; persistence is a roadmap item with an explicit opt-in.
- **Approval in the extension, not the page.** Page UI can be manipulated by page scripts. A chrome-extension page is not.
- **Hash-bound two-step approval.** Prevents time-of-check/time-of-use: the executed string is provably the previewed string.
- **Standalone executable.** PyInstaller packaging removes the Python prerequisite for ordinary users while keeping the source path fully supported.
- **Fixed extension id via a committed public key.** Native Messaging requires an allow-listed origin; a stable id lets one installer work everywhere without deriving ids from install paths.

## Maintenance risks

ChatGPT's DOM is not a stable API. Selectors are centralised in `content.js` and degrade to "no button shown" rather than wrong behaviour. When detection breaks, the bridge still works from the popup for commands the user pastes. Native Messaging, the host and the security model are independent of the website.
