# Handoff — continuing this project

**Version:** 1.0.0
**State:** first public release published.

## What exists

The repository is a complete, working V1.0.0:

- `bridge/` and `security/`: native host, protocol, approvals, execution engine, risk classifier, path validation, redaction, history, diagnostics.
- `extension/`: Manifest V3 extension with the ChatGPT adapter, service worker, popup UI and icons.
- `install/`: per-user install, uninstall, repair, diagnostics scripts.
- `packaging/host_entry.py`: PyInstaller entry point for the standalone host.
- `scripts/`: icon generator and deterministic release builder.
- `tests/`: pytest unit + integration suites and Node tests.
- `docs/`: architecture, installation, user guide, development, troubleshooting, threat model, test plan, test report, compatibility, dependencies, release process, this handoff.
- `.github/`: CI, release workflow, issue and PR templates, Dependabot.

## Verified state at handoff

- `pytest`: 83 passed, 1 skipped (the skip is symlink creation without elevation).
- `node --test`: 8 passed.
- `ruff`: clean.
- Installer cycle on Windows 11 26100: install → diagnostics 8/8 → repair → uninstall → reinstall.
- Standalone exe executed a real command through the full approval handshake without Python.

## Deliberately unfinished

1. **Browser acceptance.** No automated browser ran the extension against live ChatGPT. `docs/COMPATIBILITY.md` records Chrome, Edge and Brave as NOT TESTED for the UI. First task for a human: complete section B of `docs/RELEASE_CHECKLIST.md`.
2. **Windows 10.** Same code paths, but not exercised on Windows 10.
3. **Uninstaller `-Purge`.** Implemented and inspected; not executed to avoid deleting the retained test configuration.
4. **SBOM.** Not generated; dependency surface is documented manually.

## How to resume

```powershell
git clone <repository>
cd chatgpt-powershell-bridge
python -m venv .venv
.\.venv\Scripts\python -m pip install pytest ruff pyinstaller
.\.venv\Scripts\python -m pytest -q
node --test tests/protocol.test.js
```

Load `extension/` unpacked, run the installer, and follow `docs/RELEASE_CHECKLIST.md`.

## Traps to avoid

- `stdout` of the host is the protocol stream. Any stray print corrupts it; use the logger.
- The extension id is fixed by `manifest.json`'s `key`. Changing it requires updating `bridge/config.py`, the installer, the native manifest and this documentation.
- The approval token dies with the host process. Do not try to persist it.
- Do not weaken simulation defaults or the origin check to make a browser test pass.
- `legacy/` (if present locally) is the archived pre-1.0 simulation prototype and is git-ignored. It must never be published: it contains machine-specific sandbox evidence.
