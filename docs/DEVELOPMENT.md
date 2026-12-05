# Development

## Layout

```
bridge/      native host: protocol, config, executor, approvals, history, diagnostics
security/    origin policy, risk classifier, path validation, redaction
extension/   manifest, service worker, content script, popup UI, icons
install/     PowerShell install / uninstall / repair / diagnose
packaging/   standalone executable entry point
scripts/     icon generator, release builder
tests/       pytest suites and Node tests
docs/        architecture, guides, threat model, reports
```

## Setup

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install --upgrade pip pytest ruff pyinstaller
```

The shipping code has **no third-party runtime dependencies** — standard library only.

## Running tests

```powershell
.\.venv\Scripts\python -m pytest -q
.\.venv\Scripts\python -m pytest tests/test_integration.py -q   # real PowerShell
node --test tests/protocol.test.js
.\.venv\Scripts\python -m ruff check bridge security tests scripts
```

Integration tests spawn the real host and real PowerShell. They are skipped automatically when no PowerShell runtime is present, so the suite still runs on Linux CI.

## Manual extension workflow

1. Load the folder `extension/` as an unpacked extension.
2. After editing `background.js`, press **Reload** on `chrome://extensions`.
3. After editing `content.js` or `protocol.js`, also reload the ChatGPT tab.
4. Open the service worker console from the extensions page for background logs; page console for content logs.
5. Use the popup's refresh button after a host restart.

The extension id is fixed by the `key` field in `manifest.json`, which must stay in sync with `allowed_extension_ids` in `bridge/config.py` and the installer's `$ExtensionId`.

## Host development

Run the host directly:

```powershell
$env:CPB_DATA_DIR = "$PWD\.buildtmp\dev-data"
.\.venv\Scripts\python -u bridge\native_host.py "chrome-extension://diijmkpljheligcamccifepinpejmngb/"
```

It speaks length-prefixed JSON on stdin/stdout. Use `tests/test_integration.py` as a harness, or write a small framed client. Logs go to `$CPB_DATA_DIR\logs\host.log`.

Diagnostics:

```powershell
.\.venv\Scripts\python -m bridge.diagnostics
```

## Standalone executable

```powershell
.\.venv\Scripts\python -m PyInstaller --noconfirm --onefile --name CPB-NativeHost `
  --distpath dist --workpath .buildtmp\pyinstaller --specpath .buildtmp `
  --paths . --hidden-import bridge.native_host packaging\host_entry.py
```

## Release build

```powershell
.\.venv\Scripts\python scripts\build_release.py
```

Verifies version consistency (manifest, package metadata, changelog), writes three archives plus `SHA256SUMS.txt` into `dist/`, and bundles the executable if it exists.

## Adding a protocol action

1. Add it to `ACTIONS` in `bridge/protocol.py`.
2. Implement `_handle_<action>` in `bridge/host.py` and register it in the dispatch map.
3. Decide whether it needs the handshake gate, dedupe and `confirm: true`.
4. Expose it from `extension/background.js` with a narrow popup action allow-list entry.
5. Add unit tests (validation and rejection paths) and, if it touches execution, an integration test.
6. Document the action in `docs/ARCHITECTURE.md`.

## Style

- Python: ruff defaults in `pyproject.toml` (`E`, `F`, `I`, `B`, `UP`), 100 columns.
- JavaScript: ES2022, no framework, no build step; `"use strict"`; common helpers in `protocol.js` must stay loadable by both `importScripts` and Node's `require`.
- UI text: short, specific, no marketing tone.
- Never log command output to the protocol stream; stdout is reserved for frames.

## Debugging tips

- `0`-length or garbage frames usually mean something printed to stdout — check for a stray `print()`.
- `ORIGIN_NOT_ALLOWED` means the extension id and the host allow-list disagree.
- `SESSION_NOT_ESTABLISHED` means `HELLO` was not sent before the action.
- A stale popup state after changing settings is usually a service worker restart: press refresh.
