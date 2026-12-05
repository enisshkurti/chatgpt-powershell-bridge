# Handoff — continuing this project

**Version:** 1.0.1 (release candidate `v1.0.1-rc.1`)
**State:** audit fixes complete, browser acceptance automated for Brave and Edge, live
signed-in verification pending the owner.

## What exists

- `bridge/` and `security/`: native host, protocol, approvals, execution engine (with job
  object containment), risk classifier, path validation, redaction, history, diagnostics.
- `extension/`: Manifest V3 extension with the ChatGPT adapter, service worker, popup UI
  and icons.
- `install/`: per-user install, uninstall, repair, diagnostics scripts.
- `packaging/host_entry.py`: PyInstaller entry point for the standalone host.
- `scripts/`: icon generator, deterministic release builder, `verify_installer.sh`.
- `tests/`: pytest suites (unit, integration, containment), Node suites (protocol,
  service worker), and `tests/browser/` (CDP acceptance harness + live-origin smoke).
- `docs/`: architecture, installation, user guide, development, troubleshooting, threat
  model, test plan, test report, audit, browser acceptance, compatibility, dependencies,
  release process, release checklist, this handoff.
- `.github/`: CI (Python, Node, packaging, secret scan), release workflow, templates,
  Dependabot.

## Verified state at handoff

- `pytest --junitxml`: 88 collected, 87 passed, 1 skipped (symlink creation without
  elevation), 0 failed.
- `node --test tests/protocol.test.js tests/background.test.js`: 21 passed.
- `ruff`: clean; `node --check` on 7 files: clean.
- Browser acceptance: Brave 18/18, Edge 18/18 (`docs/evidence/browser-*.json`).
- Live origin (signed out): 5/5 (`docs/evidence/live-chatgpt-brave.json`).
- Installer from the built archive: fresh install without Python, upgrade from v1.0.0
  with settings preserved, `-Purge` — 7/7 (`scripts/verify_installer.sh`).
- Job object containment: grandchild process dies on cancellation.

## Deliberately unfinished

1. **Live signed-in browser verification.** Requires the owner. Steps are in
   `docs/BROWSER_ACCEPTANCE.md`; that is the only thing keeping 1.0.1 a pre-release.
2. **Chrome automation.** Chrome 158 disables `--load-extension` and blocks extension
   pages under automation, so Chrome is NOT TESTED automatically.
3. **Windows 10.** Same code paths, not exercised on a Windows 10 host.

## How to work on it

```bash
python -m pytest -q
node --test tests/protocol.test.js tests/background.test.js
node tests/browser/e2e.cjs --browser brave     # needs the host installed
python scripts/build_release.py --expect-tag v1.0.1-rc.1
```

The one invariant to preserve: nothing executes without a fresh, single-use approval
bound to the exact command, directory and runtime that the user was shown.
