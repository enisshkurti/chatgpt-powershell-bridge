# Privacy

ChatGPT PowerShell Bridge is local-first. It has no accounts, no telemetry, no analytics, no advertising and no remote service of its own.

## What stays on your machine

- Commands you approve and the output they produce.
- The working directory, runtime choice and timings.
- Configuration in `%LOCALAPPDATA%\ChatGptPowerShellBridge\config.json`.
- Execution history in `%LOCALAPPDATA%\ChatGptPowerShellBridge\history.jsonl` (redacted, capped at 200 entries, clearable).
- Diagnostic logs in `%LOCALAPPDATA%\ChatGptPowerShellBridge\logs\host.log` (rotated, 1 MiB × 3).

## What leaves your machine

Nothing, by this project. The extension sends messages only to the local native host on the same computer.

Two things are outside this project's control:

- **Your conversation with ChatGPT** is governed by OpenAI's terms and privacy policy. When you insert a result into the composer, that text becomes part of your conversation.
- **Browser and Windows telemetry** are governed by your own settings.

## Data handling inside the bridge

- Output is passed through best-effort redaction (private keys, cloud tokens, JWTs, bearer tokens, connection-string passwords, credential assignments) before it is shown, stored or inserted.
- Output flagged as sensitive is never submitted automatically.
- Automatic insertion and automatic submission are separate opt-ins and are off by default.
- History and logs are plain local files; anyone with access to your Windows account can read them.
- Uninstalling removes the program. Configuration, logs and history are kept until you run the uninstaller with `-Purge`.

## Permissions the extension requests

| Permission | Why |
| --- | --- |
| `nativeMessaging` | Talk to the local host process. |
| `storage` | Remember the approval queue, history and settings across popup and service-worker restarts. |
| `https://chatgpt.com/*` (host permission) | Detect PowerShell code blocks and insert results in the conversation you are using. No other site is accessible. |

No permission is requested for other websites, clipboard, downloads, tabs or bookmarks. Clipboard access uses the standard `navigator.clipboard` API only when you press Copy.

## Removing your data

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File install\uninstall.ps1 -Purge
```

Or delete `%LOCALAPPDATA%\ChatGptPowerShellBridge` after uninstalling.
